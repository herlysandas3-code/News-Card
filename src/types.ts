export type LogoEffect = "cube" | "rounded" | "glow" | "pulse" | "orbit" | "none";
export type Corner = "top-left" | "top-right" | "bottom-left" | "bottom-right";
export type ExportFormat = "mp4" | "mkv" | "avi" | "mov" | "webm" | "gif";
export type Quality = "draft" | "standard" | "high";

export interface ProjectSettings {
  version: number;
  video: {
    url: string | null;
    name: string;
    duration: number;
    trimStart: number;
    trimEnd: number;
    volume: number;
    fit: "cover" | "contain";
  };
  channel: {
    name: string;
    logoUrl: string | null;
    effect: LogoEffect;
    position: Corner;
    size: number;
    accent: string;
    bg: string;
    showName: boolean;
  };
  ticker: {
    enabled: boolean;
    text: string;
    label: string;
    showLabel: boolean;
    speed: number;
    direction: "left" | "right";
    position: "top" | "bottom";
    bgColor: string;
    textColor: string;
    accent: string;
    fontSize: number;
    showClock: boolean;
    clockSide: "left" | "right";
  };
  ticker2: {
    enabled: boolean;
    text: string;
    label: string;
    showLabel: boolean;
    speed: number;
    direction: "left" | "right";
    position: "top" | "bottom";
    bgColor: string;
    textColor: string;
    accent: string;
    fontSize: number;
  };
  lowerThird: {
    enabled: boolean;
    title: string;
    subtitle: string;
    bgColor: string;
    accentColor: string;
    textColor: string;
    position: "left" | "right";
    start: number;
    duration: number;
  };
  intro: {
    enabled: boolean;
    url: string | null;
    name: string;
    duration: number;
    trimStart: number;
    trimEnd: number;
    volume: number;
    fit: "cover" | "contain";
  };
  outro: {
    enabled: boolean;
    url: string | null;
    name: string;
    duration: number;
    trimStart: number;
    trimEnd: number;
    volume: number;
    fit: "cover" | "contain";
  };
  adGif: {
    enabled: boolean;
    url: string | null;
    name: string;
    position: "top-right" | "top-left" | "bottom-right" | "bottom-left" | "center";
    width: number;
    start: number;
    duration: number;
    opacity: number;
  };
  clock: {
    enabled: boolean;
    format: "12h" | "24h";
    showDate: boolean;
    showSeconds: boolean;
    position: Corner;
    textColor: string;
    bgColor: string;
    useIpTime: boolean;
    timezone: string;
  };
}

export interface Plan {
  id: string;
  name: string;
  tagline: string;
  priceMonthly: number;
  priceYearly: number;
  maxProjects: number;
  maxExports: number;
  maxResolution: number;
  maxRenderSeconds: number;
  maxMembers: number;
  watermark: boolean;
  features: string[];
  highlight: boolean;
  sort: number;
}

export interface Usage {
  projects: number;
  exportsThisMonth: number;
  members: number;
}

export interface Tenant {
  id: string;
  name: string;
  slug: string;
  planId: string;
  subscriptionStatus: string;
  billingCycle: string;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  suspended: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface User {
  id: string;
  tenantId: string | null;
  name: string;
  email: string;
  role: string;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface AuthContext {
  user: User;
  tenant: Tenant | null;
  plan: Plan | null;
  usage: Usage | null;
  status: string;
  isSuperAdmin: boolean;
}

export interface Project {
  id: string | null;
  name: string;
  duration: number;
  settings: ProjectSettings;
  createdAt?: string;
  updatedAt?: string;
  author?: string;
}

export interface ExportRow {
  id: string;
  projectId: string | null;
  projectName: string;
  format: ExportFormat;
  width: number;
  height: number;
  fps: number;
  quality: Quality;
  status: "queued" | "rendering" | "completed" | "failed";
  progress: number;
  message: string;
  fileName: string | null;
  fileSize: number;
  duration: number;
  error: string | null;
  downloadUrl: string | null;
  createdBy?: string;
  createdAt: string;
  completedAt: string | null;
}

export interface ExportConfig {
  format: ExportFormat;
  width: number;
  height: number;
  fps: number;
  quality: Quality;
}

export interface TimeInfo {
  now: number;
  timezone: string;
  source: "ip" | "device" | "server" | string;
  network: string;
  ip: string;
}

export interface UploadResult {
  url: string;
  name: string;
  kind: string;
  size: number;
  duration?: number;
  width?: number;
  height?: number;
  hasAudio?: boolean;
}

export interface Invoice {
  id: string;
  number: string;
  planId: string;
  description: string;
  amount: number;
  status: string;
  cycle: string;
  createdAt: string;
  tenantName?: string;
}

export interface BillingData {
  tenant: Tenant;
  plan: Plan;
  status: string;
  subscription: {
    id: string | null;
    planId: string;
    status: string;
    billingCycle: string;
    startedAt: string;
    renewsAt: string | null;
    cancelAt: boolean;
    amount: number;
    createdAt: string;
  } | null;
  plans: Plan[];
  invoices: Invoice[];
  usage: Usage;
  message?: string;
}

export interface TeamMember extends User {}

export interface AdminTenant extends Tenant {
  status: string;
  planName: string;
  monthlyValue: number;
  ownerName: string;
  ownerEmail: string;
  usage: Usage;
  members: { name: string; email: string; role: string }[];
}

export interface AdminStats {
  totals: {
    tenants: number;
    activeTenants: number;
    trialing: number;
    suspended: number;
    totalUsers: number;
    totalProjects: number;
    totalExports: number;
    exportsThisMonth: number;
    mrr: number;
    totalRevenue: number;
  };
  plans: (Plan & { tenants: number; mrr: number })[];
  months: { label: string; count: number }[];
  activity: { label: string; count: number }[];
  formatUsage: { format: string; count: number }[];
  recentInvoices: (Invoice & { tenantName: string })[];
  recentTenants: AdminTenant[];
}

export type Notify = (message: string, type?: "success" | "error" | "info") => void;
