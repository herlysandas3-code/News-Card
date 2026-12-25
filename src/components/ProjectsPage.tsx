import React, { useState } from "react";
import { ArrowUpRight, Clock3, Copy, Film, FolderOpen, Plus, Sparkles, Trash2 } from "lucide-react";
import type { Notify, Plan, Project, Usage } from "../types";
import { cloneSettings, durationLabel, fmtDate, hexToRgbString, limitPercent, relativeTime, usageLabel } from "../lib/format";
import { monogram } from "../lib/text";
import { ConfirmDialog } from "./ui";

interface Props {
  projects: Project[];
  plan: Plan | null;
  usage: Usage | null;
  loading: boolean;
  onOpen: (project: Project) => void;
  onNew: () => void;
  onDuplicate: (project: Project) => Promise<void>;
  onDelete: (project: Project) => Promise<void>;
  onOpenBilling: () => void;
  notify: Notify;
}

export function ProjectThumb({ project, className = "" }: { project: Project; className?: string }) {
  const s = project.settings;
  const c = s.channel;
  const accent = c.accent || "#ff4d3d";
  const title = s.intro?.title || project.name;
  const logoExt = (c.logoUrl || "").split(".").pop()?.toLowerCase() || "";
  return (
    <div
      className={`project-thumb ${className}`}
      style={{
        background: `linear-gradient(135deg, color-mix(in srgb, ${accent} 20%, #0b1322) 0%, #0b1322 46%, #060b14 100%)`,
        color: s.intro?.textColor || "#ffffff",
      }}
    >
      <div className="pt-dots" />
      <div className="pt-slash" style={{ background: accent }} />
      <div className="pt-slash second" />
      <div className="pt-orb" style={{ background: `radial-gradient(circle, ${hexToRgbString(accent, 0.5)}, transparent 68%)` }} />
      <div className="pt-brand">
        <span
          className={`pt-badge pt-${c.effect}`}
          style={{
            background: c.effect === "none" ? hexToRgbString(c.bg, 0.9) : `linear-gradient(150deg, color-mix(in srgb, ${accent} 68%, #fff), ${accent} 48%, color-mix(in srgb, ${accent} 55%, #000))`,
            borderRadius: c.effect === "orbit" ? "50%" : "24%",
          }}
        >
          {c.logoUrl ? <img src={c.logoUrl} alt="" style={{ objectFit: logoExt === "png" || logoExt === "webp" ? "contain" : "cover" }} /> : monogram(c.name)}
        </span>
        <span className="pt-channel">{c.name || "News Channel"}</span>
      </div>
      <div className="pt-kicker" style={{ color: accent }}>{s.intro?.kicker || "SPECIAL REPORT"}</div>
      <div className="pt-title">{title}</div>
      <div className="pt-rule" style={{ background: accent }} />
      <div className="pt-lt" style={{ background: hexToRgbString(s.lowerThird?.bgColor || "#0a111d", 0.92) }}>
        <i style={{ background: s.lowerThird?.accentColor || accent }} />
        <span>
          <b>{s.lowerThird?.title || "Lower third"}</b>
          <small>{s.lowerThird?.subtitle || ""}</small>
        </span>
      </div>
      <div className="pt-clock" style={{ background: hexToRgbString(s.clock?.bgColor || "#0a111d", 0.9) }}>18:42</div>
      <div className="pt-ticker" style={{ background: hexToRgbString(s.ticker?.bgColor || "#0a111d", 0.95), borderTopColor: s.ticker?.accent || accent }}>
        <span style={{ background: s.ticker?.accent || accent }}>{s.ticker?.label || "BREAKING"}</span>
        <em>{s.ticker?.enabled ? s.ticker?.text || "Latest headlines" : "Ticker off"}</em>
      </div>
    </div>
  );
}

export default function ProjectsPage({ projects, plan, usage, loading, onOpen, onNew, onDuplicate, onDelete, onOpenBilling, notify }: Props) {
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const limit = plan?.maxProjects ?? 3;
  const count = projects.length;
  const used = usage?.projects ?? count;
  const atLimit = limit !== -1 && count >= limit;

  const duplicate = async (p: Project) => {
    if (!p.id || busyId) return;
    setBusyId(p.id);
    try {
      await onDuplicate(p);
    } finally {
      setBusyId(null);
    }
  };

  const remove = async () => {
    if (!deleteTarget?.id || busyId) return;
    setBusyId(deleteTarget.id);
    try {
      await onDelete(deleteTarget);
      setDeleteTarget(null);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="overline">Workspace library</span>
          <h1>Projects</h1>
          <p>Saved bulletins for your workspace. Open one to edit, or start a fresh broadcast.</p>
        </div>
        <button className="btn btn-primary btn-lg" onClick={() => { if (atLimit) { notify(`Your ${plan?.name || "current"} plan saves up to ${limit} projects. Upgrade to save more.`, "error"); onOpenBilling(); } else onNew(); }}>
          <Plus size={17} /> New project
        </button>
      </header>

      <div className="usage-strip">
        <div className="usage-strip-info">
          <b>{usageLabel(used, limit)}</b>
          <span>saved projects on the {plan?.name || "current"} plan</span>
        </div>
        <div className="usage-bar"><span style={{ width: `${limitPercent(used, limit)}%` }} /></div>
        <button className="link-btn" onClick={onOpenBilling}>Manage plan <ArrowUpRight size={14} /></button>
      </div>

      {atLimit && (
        <div className="inline-alert info">
          <Sparkles size={17} />
          <span>You have filled every project slot on the {plan?.name} plan. Delete a project or upgrade to save more.</span>
          <button className="btn btn-outline btn-sm" onClick={onOpenBilling}>See plans</button>
        </div>
      )}

      {loading ? (
        <div className="project-grid">
          {[0, 1, 2].map((i) => <div key={i} className="project-card skeleton"><div className="sk-thumb" /><div className="sk-line" /><div className="sk-line short" /></div>)}
        </div>
      ) : projects.length === 0 ? (
        <div className="empty-state">
          <span className="empty-icon"><FolderOpen size={28} /></span>
          <h3>No saved projects yet</h3>
          <p>Create your first broadcast. Import a video, add channel branding and export when ready.</p>
          <button className="btn btn-primary" onClick={onNew}><Plus size={16} /> Create first project</button>
        </div>
      ) : (
        <div className="project-grid">
          {projects.map((p) => (
            <article key={p.id || p.name} className="project-card">
              <button className="project-open-thumb" onClick={() => onOpen(p)} title="Open project">
                <ProjectThumb project={p} />
                <span className="thumb-overlay"><ArrowUpRight size={18} /> Open in studio</span>
              </button>
              <div className="project-info">
                <div className="project-name-row">
                  <h3>{p.name}</h3>
                  <span className="duration-pill"><Clock3 size={12} /> {durationLabel(p.duration)}</span>
                </div>
                <p className="project-meta">
                  <span>{p.settings.channel?.name || "Unnamed channel"}</span>
                  <i />
                  <span>Edited {relativeTime(p.updatedAt)}</span>
                  {p.author && <><i /><span>{p.author}</span></>}
                </p>
                <div className="project-tags">
                  <span><Film size={12} /> {p.settings.video?.url ? "Video clip" : "Studio backdrop"}</span>
                  <span>{p.settings.ticker?.enabled ? "Ticker on" : "Ticker off"}</span>
                  <span>{p.settings.intro?.enabled ? "Intro" : "No intro"} · {p.settings.outro?.enabled ? "Outro" : "No outro"}</span>
                </div>
                <div className="project-actions">
                  <button className="btn btn-primary btn-sm" onClick={() => onOpen(p)}>Open project</button>
                  <button className="icon-btn" title="Duplicate project" onClick={() => void duplicate(p)} disabled={busyId === p.id}><Copy size={16} /></button>
                  <button className="icon-btn danger" title="Delete project" onClick={() => setDeleteTarget(p)} disabled={busyId === p.id}><Trash2 size={16} /></button>
                  <span className="project-date">{fmtDate(p.updatedAt)}</span>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {deleteTarget && (
        <ConfirmDialog
          title="Delete this project?"
          message={<><b>{deleteTarget.name}</b> will be removed from your workspace. This cannot be undone. Existing exported files stay available in export history.</>}
          confirmLabel="Delete project"
          danger
          busy={busyId === deleteTarget.id}
          onConfirm={() => void remove()}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}

void cloneSettings;
