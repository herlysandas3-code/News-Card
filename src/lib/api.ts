import type {
  AdminStats,
  AdminTenant,
  AuthContext,
  BillingData,
  ExportConfig,
  ExportFormat,
  ExportRow,
  Plan,
  Project,
  ProjectSettings,
  Quality,
  TeamMember,
  TimeInfo,
  UploadResult,
} from "../types";

const TOKEN_KEY = "newsforge_token";

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 500, code = "ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (token: string) => localStorage.setItem(TOKEN_KEY, token),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

interface RequestOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  auth?: boolean;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { body, auth = true, headers, ...rest } = options;
  const h: Record<string, string> = { ...(headers as Record<string, string>) };
  const token = tokenStore.get();
  if (auth && token) h.Authorization = `Bearer ${token}`;
  if (body !== undefined) h["Content-Type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { ...rest, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError("Cannot reach the server. Check your connection and try again.", 0, "NETWORK");
  }
  let data: any = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  if (!res.ok) {
    if (res.status === 401 && auth) {
      tokenStore.clear();
      window.dispatchEvent(new Event("nf:unauthorized"));
    }
    throw new ApiError(data.error || "Something went wrong. Try again.", res.status, data.code || "ERROR");
  }
  return data as T;
}

function localTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

function uploadFile(kind: string, file: File, onProgress?: (percent: number) => void): Promise<UploadResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/uploads?kind=${encodeURIComponent(kind)}`);
    const token = tokenStore.get();
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onerror = () => reject(new ApiError("Upload failed. Check your connection and try again.", 0, "NETWORK"));
    xhr.onload = () => {
      let data: any = {};
      try {
        data = JSON.parse(xhr.responseText || "{}");
      } catch {
        data = {};
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data as UploadResult);
      else {
        if (xhr.status === 401) {
          tokenStore.clear();
          window.dispatchEvent(new Event("nf:unauthorized"));
        }
        reject(new ApiError(data.error || "Upload failed.", xhr.status, data.code || "ERROR"));
      }
    };
    const form = new FormData();
    form.append("file", file);
    xhr.send(form);
  });
}

async function downloadExport(exp: ExportRow) {
  const token = tokenStore.get();
  const res = await fetch(`/api/exports/${exp.id}/download`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) {
    let msg = "Download failed.";
    try {
      const data = await res.json();
      msg = data.error || msg;
    } catch {}
    throw new ApiError(msg, res.status, "DOWNLOAD");
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const safe = exp.projectName.replace(/[^\w\s-]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60) || "newsforge-export";
  a.href = url;
  a.download = `${safe}.${exp.format}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

let clockSync = { offsetMs: 0, fetchedAt: 0 };

export const api = {
  login: (email: string, password: string) =>
    request<AuthContext & { token: string }>("/auth/login", { method: "POST", body: { email, password }, auth: false }),
  register: (payload: { name: string; email: string; password: string; workspace: string }) =>
    request<AuthContext & { token: string }>("/auth/register", { method: "POST", body: payload, auth: false }),
  me: () => request<AuthContext>("/auth/me"),
  publicPlans: () => request<{ plans: Plan[] }>("/public/plans", { auth: false }),
  time: async (): Promise<TimeInfo> => {
    const tz = localTimeZone();
    const data = await request<TimeInfo>("/time", { auth: false, headers: { "x-timezone": tz } });
    clockSync = { offsetMs: data.now - Date.now(), fetchedAt: Date.now() };
    return data;
  },
  serverNow: () => Date.now() + (clockSync.fetchedAt ? clockSync.offsetMs : 0),

  billing: () => request<BillingData>("/billing"),
  subscribe: (planId: string, cycle: "monthly" | "yearly") =>
    request<BillingData>("/billing/subscribe", { method: "POST", body: { planId, cycle } }),
  cancelPlan: () => request<BillingData>("/billing/cancel", { method: "POST" }),
  resumePlan: () => request<BillingData>("/billing/resume", { method: "POST" }),

  projects: () => request<{ projects: Project[]; limit: number }>("/projects"),
  createProject: (payload: { name: string; settings: ProjectSettings; duration: number }) =>
    request<{ project: Project }>("/projects", { method: "POST", body: payload }),
  updateProject: (id: string, payload: { name: string; settings: ProjectSettings; duration: number }) =>
    request<{ project: Project }>(`/projects/${id}`, { method: "PUT", body: payload }),
  deleteProject: (id: string) => request<{ ok: true }>(`/projects/${id}`, { method: "DELETE" }),
  duplicateProject: (id: string) => request<{ project: Project }>(`/projects/${id}/duplicate`, { method: "POST" }),

  upload: uploadFile,

  exports: () => request<{ exports: ExportRow[] }>("/exports"),
  createExport: (payload: { projectName: string; projectId: string | null; settings: ProjectSettings } & ExportConfig) =>
    request<{ export: ExportRow }>("/exports", { method: "POST", body: payload }),
  getExport: (id: string) => request<{ export: ExportRow }>(`/exports/${id}`),
  deleteExport: (id: string) => request<{ ok: true }>(`/exports/${id}`, { method: "DELETE" }),
  downloadExport,

  team: () => request<{ members: TeamMember[]; limit: number; planName: string; usage: { projects: number; exportsThisMonth: number; members: number } }>("/team"),
  addMember: (payload: { name: string; email: string; password: string; role: string }) =>
    request<{ members: TeamMember[]; limit: number; planName: string; member: TeamMember }>("/team", { method: "POST", body: payload }),
  updateMemberRole: (id: string, role: string) =>
    request<{ members: TeamMember[]; limit: number; planName: string }>(`/team/${id}`, { method: "PATCH", body: { role } }),
  removeMember: (id: string) =>
    request<{ members: TeamMember[]; limit: number; planName: string }>(`/team/${id}`, { method: "DELETE" }),

  adminStats: () => request<AdminStats>("/admin/stats"),
  adminTenants: (search = "") => request<{ tenants: AdminTenant[] }>(`/admin/tenants${search ? `?search=${encodeURIComponent(search)}` : ""}`),
  adminUpdateTenant: (id: string, payload: Record<string, unknown>) =>
    request<{ tenant: AdminTenant; message: string }>(`/admin/tenants/${id}`, { method: "PATCH", body: payload }),
  adminDeleteTenant: (id: string) => request<{ ok: true }>(`/admin/tenants/${id}`, { method: "DELETE" }),
  adminUpdatePlan: (id: string, payload: Record<string, unknown>) =>
    request<{ plan: Plan; message: string }>(`/admin/plans/${id}`, { method: "PATCH", body: payload }),
};
