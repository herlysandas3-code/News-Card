import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Clapperboard,
  CreditCard,
  FolderKanban,
  LogOut,
  Moon,
  Sun,
  Languages,
  Users,
  ChevronRight,
  AlertTriangle,
} from "lucide-react";
import type { AuthContext, Notify, Project, ProjectSettings, TimeInfo } from "./types";
import { ApiError, api, tokenStore } from "./lib/api";
import { createBlankSettings, tenantStatusLabel } from "./lib/format";
import AdminPage from "./components/AdminPage";
import AuthPage from "./components/AuthPage";
import BillingPage from "./components/BillingPage";
import ProjectsPage from "./components/ProjectsPage";
import Studio from "./components/Studio";
import TeamPage from "./components/TeamPage";
import { BrandMark, Spinner, ToastHost, useToasts } from "./components/ui";
import { UiPrefsProvider, useUiPrefs } from "./lib/uiPrefs";

type View = "studio" | "projects" | "billing" | "team";

const RAIL: { id: View; label: string; icon: React.ComponentType<{ size?: number | string }> }[] = [
  { id: "studio", label: "Studio", icon: Clapperboard },
  { id: "projects", label: "Projects", icon: FolderKanban },
  { id: "team", label: "Team", icon: Users },
  { id: "billing", label: "Billing", icon: CreditCard },
];

function Splash({ label = "Opening your newsroom…" }: { label?: string }) {
  return (
    <div className="splash">
      <BrandMark size={52} />
      <b>NewsForge <em>Studio</em></b>
      <Spinner size={18} label={label} />
    </div>
  );
}

function WorkspaceApp({
  ctx,
  setCtx,
  notify,
  onSignOut,
}: {
  ctx: AuthContext;
  setCtx: (ctx: AuthContext) => void;
  notify: Notify;
  onSignOut: () => void;
}) {
  const [view, setView] = useState<View>("studio");
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectLimit, setProjectLimit] = useState<number>(ctx.plan?.maxProjects ?? 3);
  const [activeProject, setActiveProject] = useState<Project | null>(null);
  const [studioKey, setStudioKey] = useState(0);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [projectsError, setProjectsError] = useState("");
  const [timeInfo, setTimeInfo] = useState<TimeInfo | null>(null);
  const [initialCycle, setInitialCycle] = useState<"monthly" | "yearly">("monthly");
  const { theme, setTheme, lang, setLang, t } = useUiPrefs();
  const draftCounter = useRef(0);

  const makeDraft = useCallback((): Project => {
    draftCounter.current += 1;
    return {
      id: null,
      name: "Untitled bulletin",
      settings: createBlankSettings(ctx.tenant?.name || "News Channel"),
      duration: 12,
    };
  }, [ctx.tenant?.name]);

  const refreshSession = useCallback(async () => {
    try {
      const fresh = await api.me();
      setCtx(fresh);
    } catch {
      /* keep existing session data */
    }
  }, [setCtx]);

  const loadTimeInfo = useCallback(async () => {
    try {
      const info = await api.time();
      setTimeInfo(info);
    } catch {
      /* the editor falls back to the device timezone */
    }
  }, []);

  const loadProjects = useCallback(async (initial: boolean) => {
    if (initial) setLoadingProjects(true);
    setProjectsError("");
    try {
      const res = await api.projects();
      setProjects(res.projects);
      setProjectLimit(res.limit);
      if (initial) {
        if (res.projects.length > 0) {
          setActiveProject(res.projects[0]);
        } else {
          setActiveProject(makeDraft());
        }
        setStudioKey((k) => k + 1);
      }
    } catch (err) {
      setProjectsError(err instanceof ApiError ? err.message : "Could not load your projects.");
      if (initial) {
        setActiveProject(makeDraft());
        setStudioKey((k) => k + 1);
      }
    } finally {
      if (initial) setLoadingProjects(false);
    }
  }, [makeDraft]);

  useEffect(() => {
    void loadProjects(true);
    void loadTimeInfo();
  }, [loadProjects, loadTimeInfo]);

  const refreshProjects = async () => {
    try {
      const res = await api.projects();
      setProjects(res.projects);
      setProjectLimit(res.limit);
    } catch {}
  };

  const openProject = (p: Project) => {
    setActiveProject(p);
    setStudioKey((k) => k + 1);
    setView("studio");
  };

  const newProject = () => {
    setActiveProject(makeDraft());
    setStudioKey((k) => k + 1);
    setView("studio");
  };

  const handleSave = async (payload: { name: string; settings: ProjectSettings; duration: number }): Promise<Project> => {
    if (activeProject?.id) {
      const res = await api.updateProject(activeProject.id, payload);
      setActiveProject(res.project);
      setProjects((prev) => [res.project, ...prev.filter((p) => p.id !== res.project.id)]);
      return res.project;
    }
    const res = await api.createProject(payload);
    setActiveProject(res.project);
    setProjects((prev) => [res.project, ...prev.filter((p) => p.id !== res.project.id)]);
    await refreshSession();
    return res.project;
  };

  const handleDuplicate = async (p: Project) => {
    if (!p.id) return;
    try {
      const res = await api.duplicateProject(p.id);
      setProjects((prev) => [res.project, ...prev]);
      setProjectLimit((lim) => lim);
      await refreshSession();
      notify(`“${res.project.name}” created.`, "success");
    } catch (err) {
      if (err instanceof ApiError && err.code === "PLAN_LIMIT") {
        notify(err.message, "error");
      } else {
        notify(err instanceof ApiError ? err.message : "Could not duplicate the project.", "error");
      }
    }
  };

  const handleDelete = async (p: Project) => {
    if (!p.id) return;
    try {
      await api.deleteProject(p.id);
      setProjects((prev) => prev.filter((x) => x.id !== p.id));
      if (activeProject?.id === p.id) {
        setActiveProject(null);
      }
      await refreshSession();
      notify(`“${p.name}” deleted.`, "info");
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Could not delete the project.", "error");
    }
  };

  const goRail = (next: View) => {
    if (next === "studio" && !activeProject) {
      const first = projects[0];
      setActiveProject(first || makeDraft());
      setStudioKey((k) => k + 1);
    }
    setView(next);
  };

  const openBilling = (cycle?: "monthly" | "yearly") => {
    if (cycle) setInitialCycle(cycle);
    setView("billing");
  };

  const plan = ctx.plan;
  const statusLabel = tenantStatusLabel({ status: ctx.status });
  const projectForStudio = activeProject;

  return (
    <div className="workspace">
      <header className="app-topbar">
        <div className="topbar-brand">
          <BrandMark size={34} />
          <div className="topbar-brand-text">
            <b>NewsForge</b><span>Studio</span>
          </div>
          <ChevronRight size={15} className="topbar-sep" />
          <div className="workspace-name" title={ctx.tenant?.name || "Workspace"}>
            <span>{ctx.tenant?.name || "Workspace"}</span>
            <small>{ctx.tenant?.slug || ""}</small>
          </div>
        </div>
        <div className="topbar-right">
          <button className="icon-btn" onClick={() => setLang(lang === "en" ? "bn" : "en")} title="Switch language" aria-label="Switch language">
            <Languages size={17} />
            <span style={{ fontSize: 11, marginLeft: 2 }}>{lang.toUpperCase()}</span>
          </button>
          <button className="icon-btn" onClick={() => setTheme(theme === "dark" ? "light" : "dark")} title="Switch theme" aria-label="Switch theme">
            {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
          </button>
          <button className="plan-chip" onClick={() => openBilling()} title="View plan and billing">
            <i className={`plan-dot status-${ctx.status}`} />
            <span><b>{plan?.name || "Starter"}</b> plan</span>
            <em>{statusLabel}</em>
          </button>
          <div className="topbar-user">
            <span className="avatar small owner">{ctx.user.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()}</span>
            <div>
              <b>{ctx.user.name}</b>
              <small>{ctx.user.role === "owner" ? "Workspace owner" : "Editor"}</small>
            </div>
          </div>
          <button className="icon-btn topbar-logout" onClick={onSignOut} title="Sign out" aria-label="Sign out"><LogOut size={18} /></button>
        </div>
      </header>

      <div className="workspace-body">
        <nav className="rail" aria-label="Workspace sections">
          <div className="rail-items">
            {RAIL.map(({ id, label, icon: Icon }) => (
              <button key={id} className={view === id ? "rail-item active" : "rail-item"} onClick={() => goRail(id)} title={label}>
                <Icon size={20} />
                <span>{label}</span>
              </button>
            ))}
          </div>
          <div className="rail-foot">
            {plan?.id !== "network" && (
              <button className="rail-upgrade" onClick={() => openBilling()} title="Upgrade your plan">
                <span>UP</span>
              </button>
            )}
          </div>
        </nav>

        <main className={`workspace-main ${view === "studio" ? "is-studio" : ""}`}>
          {view === "studio" && (
            loadingProjects || !projectForStudio ? (
              <div className="page-loader tall">
                {projectsError ? (
                  <div className="empty-state compact">
                    <span className="empty-icon"><AlertTriangle size={24} /></span>
                    <h3>Could not load your workspace</h3>
                    <p>{projectsError}</p>
                    <button className="btn btn-primary" onClick={() => void loadProjects(true)}>Try again</button>
                  </div>
                ) : (
                  <Spinner size={24} label="Preparing the studio…" />
                )}
              </div>
            ) : (
              <Studio
                key={studioKey}
                ctx={ctx}
                project={projectForStudio}
                timeInfo={timeInfo}
                refreshTime={() => void loadTimeInfo()}
                onSave={handleSave}
                refreshSession={refreshSession}
                onOpenBilling={() => openBilling()}
                notify={notify}
              />
            )
          )}

          {view === "projects" && (
            <ProjectsPage
              projects={projects}
              plan={plan}
              usage={ctx.usage}
              loading={loadingProjects}
              onOpen={openProject}
              onNew={newProject}
              onDuplicate={handleDuplicate}
              onDelete={handleDelete}
              onOpenBilling={() => openBilling()}
              notify={notify}
            />
          )}

          {view === "billing" && (
            <BillingPage key={initialCycle} ctx={ctx} refreshSession={refreshSession} notify={notify} initialCycle={initialCycle} />
          )}

          {view === "team" && (
            <TeamPage ctx={ctx} refreshSession={refreshSession} notify={notify} onOpenBilling={() => openBilling("yearly")} />
          )}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  const { toasts, notify, dismiss } = useToasts();
  const [session, setSession] = useState<AuthContext | null>(null);
  const [booted, setBooted] = useState(false);
  const [authNotice, setAuthNotice] = useState("");

  useEffect(() => {
    let alive = true;
    (async () => {
      const token = tokenStore.get();
      if (!token) {
        setBooted(true);
        return;
      }
      try {
        const ctx = await api.me();
        if (alive) setSession(ctx);
      } catch {
        tokenStore.clear();
      } finally {
        if (alive) setBooted(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const onUnauthorized = () => {
      setSession(null);
      setAuthNotice("Your session ended. Sign in again to continue.");
    };
    window.addEventListener("nf:unauthorized", onUnauthorized);
    return () => window.removeEventListener("nf:unauthorized", onUnauthorized);
  }, []);

  const signOut = () => {
    tokenStore.clear();
    setSession(null);
    setAuthNotice("");
  };

  if (!booted) return <Splash />;

  if (!session) {
    return (
      <>
        <AuthPage onAuth={(ctx) => { setAuthNotice(""); setSession(ctx); }} notice={authNotice} />
        <ToastHost toasts={toasts} dismiss={dismiss} />
      </>
    );
  }

  if (session.isSuperAdmin) {
    return <AdminPage key={session.user.id} ctx={session} onSignOut={signOut} />;
  }

  return (
    <>
      <WorkspaceApp key={session.user.id} ctx={session} setCtx={setSession} notify={notify} onSignOut={signOut} />
      <ToastHost toasts={toasts} dismiss={dismiss} />
    </>
  );
}

