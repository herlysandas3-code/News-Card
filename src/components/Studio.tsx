import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpFromLine,
  BadgeCheck,
  BadgeDollarSign,
  Captions,
  CheckCircle2,
  Clapperboard,
  Clock3,
  Download,
  Film,
  Globe2,
  ImagePlus,
  Loader2,
  Megaphone,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Scissors,
  Trash2,
  UploadCloud,
  Wifi,
} from "lucide-react";
import type { AuthContext, ExportConfig, ExportRow, Notify, Project, ProjectSettings, TimeInfo } from "../types";
import { ApiError, api } from "../lib/api";
import {
  allTimezones,
  aspectPresets,
  browserTimeZone,
  cloneSettings,
  durationLabel,
  effectiveTimezone,
  effectsMeta,
  estimateSizeMb,
  formatClock,
  formatClockDate,
  formatsMeta,
  hexToRgbString,
  withEffectiveTimezone,
  timelineFor,
  type TimelineInfo,
} from "../lib/format";
import { Segmented, Spinner, Toggle } from "./ui";
import { useUiPrefs } from "../lib/uiPrefs";
import ExportModal from "./ExportModal";
import StagePreview from "./editor/StagePreview";

type ToolTab = "project" | "video" | "brand" | "ticker" | "lower" | "introoutro" | "ad" | "clock" | "export" | "preview";
type Phase = "intro" | "main" | "outro";

interface Props {
  ctx: AuthContext;
  project: Project;
  timeInfo: TimeInfo | null;
  refreshTime: () => void;
  onSave: (payload: { name: string; settings: ProjectSettings; duration: number }) => Promise<Project>;
  refreshSession: () => Promise<void>;
  onOpenBilling: () => void;
  notify: Notify;
}

const STEP_IDS: ToolTab[] = ["project", "video", "brand", "ticker", "lower", "introoutro", "ad", "clock", "export", "preview"];
const STEP_ICONS: Record<ToolTab, React.ComponentType<{ size?: number | string }>> = {
  project: Save,
  video: Film,
  brand: BadgeCheck,
  ticker: Megaphone,
  lower: Captions,
  introoutro: Clapperboard,
  ad: BadgeDollarSign,
  clock: Clock3,
  export: ArrowUpFromLine,
  preview: Play,
};

const ASPECT_OPTIONS = ["16:9", "9:16", "1:1", "4:5", "4:3"];

/* ------------------------------------------------------------------ */
/* Small control components                                            */
/* ------------------------------------------------------------------ */

function PanelHead({ title, text }: { title: string; text: string }) {
  return (
    <div className="panel-head">
      <h2>{title}</h2>
      <p>{text}</p>
    </div>
  );
}

function RangeInput({
  label,
  value,
  min,
  max,
  step,
  onChange,
  display,
  hint,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  display?: string;
  hint?: string;
}) {
  const safeMax = Math.max(min, max);
  const safeValue = Math.min(safeMax, Math.max(min, value));
  return (
    <label className="range-field">
      <div className="range-head">
        <span>{label}</span>
        <b>{display ?? value}</b>
      </div>
      <input type="range" min={min} max={safeMax} step={step} value={safeValue} onChange={(e) => onChange(Number(e.target.value))} />
      {hint && <small>{hint}</small>}
    </label>
  );
}

function ColorInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="color-field">
      <span>{label}</span>
      <div className="color-control">
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} />
        <code>{value.toUpperCase()}</code>
      </div>
    </label>
  );
}

function CornerPicker({ value, onChange }: { value: string; onChange: (v: any) => void }) {
  const opts = [
    ["top-left", "Top left"],
    ["top-right", "Top right"],
    ["bottom-left", "Bottom left"],
    ["bottom-right", "Bottom right"],
  ];
  return (
    <div className="corner-grid">
      {opts.map(([id, label]) => (
        <button key={id} type="button" className={value === id ? "active" : ""} onClick={() => onChange(id)}>
          <i className={`corner-dot cd-${id}`} />
          {label}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Studio                                                              */
/* ------------------------------------------------------------------ */

export default function Studio({ ctx, project, timeInfo, refreshTime, onSave, refreshSession, onOpenBilling, notify }: Props) {
  const [settings, setSettings] = useState<ProjectSettings>(() => cloneSettings(project.settings));
  const [name, setName] = useState(project.name || "Untitled bulletin");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [planError, setPlanError] = useState("");
  const [tab, setTab] = useState<ToolTab>("project");
  const [exportConfig, setExportConfig] = useState<ExportConfig>({ format: "mp4", width: 1280, height: 720, fps: 30, quality: "standard" });
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [videoError, setVideoError] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [uploadKind, setUploadKind] = useState<"" | "video" | "logo" | "gif">("");
  const [uploadProgress, setUploadProgress] = useState(0);
  const [exportOpen, setExportOpen] = useState(false);
  const [activeExport, setActiveExport] = useState<ExportRow | null>(null);
  const [exportsList, setExportsList] = useState<ExportRow[]>([]);
  const [starting, setStarting] = useState(false);
  const [exportError, setExportError] = useState("");
  const [nowTick, setNowTick] = useState(() => Date.now());
  const { t } = useUiPrefs();

  const videoRef = useRef<HTMLVideoElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const uploadTargetRef = useRef<"video" | "intro" | "outro">("video");
  const logoInputRef = useRef<HTMLInputElement>(null);
  const gifInputRef = useRef<HTMLInputElement>(null);
  const timeRef = useRef(0);
  const totalRef = useRef(0);
  const playStartRef = useRef({ wall: 0, time: 0 });
  const playEpochRef = useRef(Date.now());
  const saveRef = useRef<() => void>(() => {});
  const togglePlayRef = useRef<() => void>(() => {});

  const timeline: TimelineInfo = useMemo(() => timelineFor(settings), [settings]);
  const total = timeline.total;
  totalRef.current = total;
  const phase: Phase = settings.intro.enabled && time < timeline.introDur ? "intro" : settings.outro.enabled && time >= timeline.introDur + timeline.videoDur - 0.001 ? "outro" : "main";
  const timezone = effectiveTimezone(settings, timeInfo);
  const clockMs = playing ? playEpochRef.current + time * 1000 : nowTick;
  const stageW = Math.max(16, exportConfig.width || 1280);
  const stageH = Math.max(16, exportConfig.height || 720);
  const stageRatio = stageW / stageH;
  const isPortrait = stageRatio < 0.95;

  /* ---------- live clock tick ---------- */
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  /* ---------- dirty mutation helper ---------- */
  const mutate = useCallback((fn: (draft: ProjectSettings) => void) => {
    setSettings((prev) => {
      const draft = cloneSettings(prev);
      fn(draft);
      return draft;
    });
    setDirty(true);
  }, []);

  /* ---------- playback ---------- */
  const pause = useCallback(() => setPlaying(false), []);

  const startPlayback = useCallback(() => {
    let startAt = timeRef.current;
    if (startAt >= totalRef.current - 0.04) startAt = 0;
    playEpochRef.current = api.serverNow();
    playStartRef.current = { wall: performance.now(), time: startAt };
    timeRef.current = startAt;
    setTime(startAt);
    setPlaying(true);
  }, []);

  const seekTo = useCallback((next: number) => {
    const t = Math.max(0, Math.min(totalRef.current, next));
    setPlaying(false);
    timeRef.current = t;
    setTime(t);
  }, []);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const step = () => {
      const s = playStartRef.current;
      const t = Math.min(totalRef.current, s.time + (performance.now() - s.wall) / 1000);
      timeRef.current = t;
      setTime(t);
      if (t >= totalRef.current - 0.001) {
        setPlaying(false);
        return;
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  // Keep the video element in step when the playhead enters or leaves the main clip.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const targetFor = () => timeline.trimStart + Math.min(Math.max(0, timeRef.current - timeline.introDur), Math.max(0, timeline.videoDur - 0.05));
    if (playing && phase === "main" && settings.video.url) {
      const target = targetFor();
      if (Math.abs(v.currentTime - target) > 0.6) {
        try {
          v.currentTime = target;
        } catch {}
      }
      const p = v.play();
      if (p && typeof p.catch === "function") p.catch(() => {});
    } else {
      v.pause();
    }
  }, [playing, phase, timeline.introDur, timeline.trimStart, timeline.videoDur, settings.video.url]);

  // While paused, scrubbing moves the video to the matching source frame.
  useEffect(() => {
    if (playing) return;
    const v = videoRef.current;
    if (!v || !settings.video.url) return;
    v.pause();
    if (phase === "main") {
      const target = timeline.trimStart + Math.min(Math.max(0, timeRef.current - timeline.introDur), Math.max(0, timeline.videoDur - 0.05));
      if (Math.abs(v.currentTime - target) > 0.08) {
        try {
          v.currentTime = target;
        } catch {}
      }
    }
  }, [time, playing, phase, timeline.introDur, timeline.trimStart, timeline.videoDur, settings.video.url]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const vol = Math.max(0, Math.min(100, settings.video.volume)) / 100;
    v.volume = vol;
    v.muted = vol === 0;
  }, [settings.video.volume, settings.video.url]);

  // Pause when the total timeline shrinks under the playhead.
  useEffect(() => {
    if (time > total + 0.01) {
      const t = Math.max(0, total);
      timeRef.current = t;
      setTime(t);
    }
  }, [total, time]);

  /* ---------- save ---------- */
  const handleSave = async () => {
    if (saving) return;
    const finalName = name.trim() || "Untitled bulletin";
    if (finalName !== name) setName(finalName);
    setSaving(true);
    setPlanError("");
    try {
      const saved = await onSave({ name: finalName, settings: withEffectiveTimezone(settings, timeInfo), duration: timeline.total });
      setDirty(false);
      notify(`Saved “${saved.name}”.`, "success");
    } catch (err) {
      if (err instanceof ApiError && err.code === "PLAN_LIMIT") {
        setPlanError(err.message);
      } else {
        notify(err instanceof ApiError ? err.message : "Could not save the project.", "error");
      }
    } finally {
      setSaving(false);
    }
  };
  saveRef.current = () => void handleSave();
  togglePlayRef.current = () => (playing ? pause() : startPlayback());

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName || "";
      const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "BUTTON" || Boolean(target?.isContentEditable);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        saveRef.current();
        return;
      }
      if (e.code === "Space" && !typing) {
        e.preventDefault();
        togglePlayRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /* ---------- video events ---------- */
  const onLoadedMetadata = (e: React.SyntheticEvent<HTMLVideoElement>) => {
    const v = e.currentTarget;
    const d = v.duration;
    if (!Number.isFinite(d) || d <= 0) return;
    setVideoError(false);
    if (Math.abs(d - settings.video.duration) > 0.08) {
      mutate((draft) => {
        draft.video.duration = Math.round(d * 100) / 100;
        if (!draft.video.trimEnd || draft.video.trimEnd > draft.video.duration + 0.05) draft.video.trimEnd = draft.video.duration;
        if (draft.video.trimStart > draft.video.duration - 0.5) draft.video.trimStart = 0;
        if (draft.video.trimEnd - draft.video.trimStart < 0.5) draft.video.trimEnd = Math.min(draft.video.duration, draft.video.trimStart + 0.5);
      });
    }
  };

  const resetPlayback = () => {
    setPlaying(false);
    timeRef.current = 0;
    setTime(0);
    setVideoError(false);
  };

  /* ---------- uploads ---------- */
  const uploadVideo = async (file: File, target: "video" | "intro" | "outro" = "video") => {
    setDragOver(false);
    const ext = file.name.split(".").pop()?.toLowerCase() || "";
    if (!["mp4", "webm", "mov", "m4v"].includes(ext)) {
      notify("Import an MP4, WebM, MOV or M4V video.", "error");
      return;
    }
    if (file.size > 300 * 1024 * 1024) {
      notify("This file is larger than 300 MB.", "error");
      return;
    }
    setUploadKind("video");
    setUploadProgress(0);
    try {
      const res = await api.upload("video", file, setUploadProgress);
      mutate((draft) => {
        const v = draft[target];
        v.url = res.url;
        v.name = res.name;
        v.duration = Math.round((res.duration || 0) * 100) / 100;
        v.trimStart = 0;
        v.trimEnd = v.duration;
        if (v.volume === undefined || v.volume === null) v.volume = 80;
        if ("enabled" in v) (v as { enabled: boolean }).enabled = true;
      });
      if (target === "video") resetPlayback();
      notify("Video imported. Trim it, then play the preview.", "success");
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Video upload failed. Try again.", "error");
    } finally {
      setUploadKind("");
      setUploadProgress(0);
    }
  };

  const uploadLogo = async (file: File) => {
    const ext = file.name.split(".").pop()?.toLowerCase() || "";
    if (!["png", "jpg", "jpeg", "webp"].includes(ext)) {
      notify("Upload a PNG, JPG or WebP logo image.", "error");
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      notify("Logo images can be up to 20 MB.", "error");
      return;
    }
    setUploadKind("logo");
    setUploadProgress(0);
    try {
      const res = await api.upload("logo", file, setUploadProgress);
      mutate((draft) => {
        draft.channel.logoUrl = res.url;
      });
      notify("Channel logo updated.", "success");
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Logo upload failed.", "error");
    } finally {
      setUploadKind("");
      setUploadProgress(0);
    }
  };

  const uploadGif = async (file: File) => {
    const ext = file.name.split(".").pop()?.toLowerCase() || "";
    if (ext !== "gif") {
      notify("Upload an animated .gif file for the ad slot.", "error");
      return;
    }
    if (file.size > 300 * 1024 * 1024) {
      notify("This GIF is larger than 300 MB.", "error");
      return;
    }
    setUploadKind("gif");
    setUploadProgress(0);
    try {
      const res = await api.upload("gif", file, setUploadProgress);
      mutate((draft) => {
        draft.adGif.url = res.url;
        draft.adGif.name = res.name;
        draft.adGif.enabled = true;
        const t = timelineFor(draft).total;
        draft.adGif.start = Math.min(draft.adGif.start, Math.max(0, t - 1));
        draft.adGif.duration = Math.max(0.5, Math.min(draft.adGif.duration, Math.max(0.5, t - draft.adGif.start)));
      });
      notify("Ad GIF uploaded and enabled. Set its timing in this panel.", "success");
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "GIF upload failed.", "error");
    } finally {
      setUploadKind("");
      setUploadProgress(0);
    }
  };

  const removeVideo = () => {
    mutate((draft) => {
      draft.video.url = null;
      draft.video.name = "";
      draft.video.duration = 0;
      draft.video.trimStart = 0;
      draft.video.trimEnd = 20;
    });
    resetPlayback();
    notify("Video removed. The studio backdrop is used until you import another clip.", "info");
  };

  /* ---------- video trim helpers ---------- */
  const sourceDur = Math.max(0.5, settings.video.duration || settings.video.trimEnd || 20);
  const setVideoTrim = (which: "start" | "end", value: number) => {
    mutate((draft) => {
      const dur = Math.max(0.5, draft.video.duration || draft.video.trimEnd || 20);
      if (which === "start") {
        draft.video.trimStart = Math.round(Math.min(Math.max(0, value), Math.max(0, draft.video.trimEnd - 0.5)) * 10) / 10;
      } else {
        draft.video.trimEnd = Math.round(Math.min(Math.max(draft.video.trimStart + 0.5, value), dur) * 10) / 10;
      }
    });
  };
  const setTrimFromPlayhead = (which: "start" | "end") => {
    if (phase !== "main") return;
    const src = timeline.trimStart + Math.min(Math.max(0, timeRef.current - timeline.introDur), timeline.videoDur);
    setVideoTrim(which, src);
    notify(which === "start" ? "Trim in point set at the playhead." : "Trim out point set at the playhead.", "info");
  };

  /* ---------- export ---------- */
  const openExport = () => {
    setExportOpen(true);
    setExportError("");
    api
      .exports()
      .then((res) => setExportsList(res.exports))
      .catch(() => {});
  };
  const startExport = async () => {
    if (starting) return;
    setStarting(true);
    setExportError("");
    try {
      const res = await api.createExport({
        projectName: name.trim() || "Untitled bulletin",
        projectId: project.id,
        settings: withEffectiveTimezone(settings, timeInfo),
        ...exportConfig,
      });
      setActiveExport(res.export);
      setExportsList((prev) => [res.export, ...prev.filter((x) => x.id !== res.export.id)]);
      notify("Export queued. Rendering starts now.", "info");
    } catch (err) {
      setExportError(err instanceof ApiError ? err.message : "Could not start the export.");
    } finally {
      setStarting(false);
    }
  };

  useEffect(() => {
    const ex = activeExport;
    if (!ex || (ex.status !== "queued" && ex.status !== "rendering")) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const { export: fresh } = await api.getExport(ex.id);
        if (cancelled) return;
        setActiveExport((prev) => (prev && prev.id === fresh.id ? fresh : prev));
        setExportsList((list) => list.map((x) => (x.id === fresh.id ? fresh : x)));
        if (fresh.status === "completed") {
          notify("Export ready to download.", "success");
          void refreshSession();
          try {
            const r = await api.exports();
            if (!cancelled) setExportsList(r.exports);
          } catch {}
        } else if (fresh.status === "failed") {
          notify("Export failed. Open the export panel for details.", "error");
        }
      } catch {
        /* keep polling; a short network drop should not stop the render */
      }
    };
    const id = window.setInterval(poll, 900);
    void poll();
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [activeExport?.id, activeExport?.status]);

  const clearActiveExport = () => {
    setActiveExport(null);
    setExportError("");
  };

  const handleDownload = async (exp: ExportRow) => {
    try {
      await api.downloadExport(exp);
      notify(`Downloading ${exp.projectName}.${exp.format}`, "success");
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Download failed.", "error");
    }
  };

  const handleDeleteExport = async (exp: ExportRow) => {
    try {
      await api.deleteExport(exp.id);
      setExportsList((list) => list.filter((x) => x.id !== exp.id));
      if (activeExport?.id === exp.id) setActiveExport(null);
      notify("Export removed from history.", "info");
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Could not delete the export.", "error");
    }
  };

  const exportBusy = activeExport && (activeExport.status === "queued" || activeExport.status === "rendering");

  /* ---------- timeline helpers ---------- */
  const pct = (value: number) => Math.max(0, Math.min(100, (value / Math.max(0.01, total)) * 100));
  const clipLabel = (label: string, dur: number) => (pct(dur) > 12 ? `${label} · ${dur.toFixed(1)}s` : dur.toFixed(1));
  const trimBarLeft = sourceDur > 0 ? (settings.video.trimStart / sourceDur) * 100 : 0;
  const trimBarWidth = sourceDur > 0 ? Math.max(2, ((Math.min(settings.video.trimEnd, sourceDur) - settings.video.trimStart) / sourceDur) * 100) : 100;
  const activeAspect = aspectPresets.find((a) => Math.abs(a.width / a.height - stageRatio) < 0.012)?.id || "";
  const setAspect = (a: { width: number; height: number }) => setExportConfig((prev) => ({ ...prev, width: a.width, height: a.height }));

  const lt = settings.lowerThird;
  const ad = settings.adGif;
  const ltLeft = pct(Math.min(lt.start, Math.max(0, total - 0.3)));
  const ltWidth = Math.max(0, Math.min(100 - ltLeft, pct(Math.min(lt.duration, Math.max(0.3, total - lt.start)))));
  const adLeft = pct(Math.min(ad.start, Math.max(0, total - 0.5)));
  const adWidth = Math.max(0, Math.min(100 - adLeft, pct(Math.min(ad.duration, Math.max(0.5, total - ad.start)))));

  const detectedTz = timeInfo?.timezone || browserTimeZone();
  const ipSourceText = timeInfo
    ? timeInfo.source === "ip"
      ? `IP ${timeInfo.ip} · ${timeInfo.network}`
      : timeInfo.source === "device"
        ? `${timeInfo.network} (${timeInfo.ip}) · timezone from this device`
        : "Server time · private network fallback"
    : "Detecting network time…";

  const uploadProgressBox = (label: string) => (
    <div className="upload-progress">
      <div><span style={{ width: `${uploadProgress}%` }} /></div>
      <small>{label} {uploadProgress}%</small>
    </div>
  );

  /* ================================================================ */
  return (
    <div className={`studio ${tab === "preview" ? "is-preview" : ""}`}>
      <div className="studio-head">
        <div className="project-title">
          <span className="overline">Project</span>
          <input
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setDirty(true);
            }}
            maxLength={80}
            aria-label="Project name"
            placeholder="Untitled bulletin"
          />
          <span className={`save-state ${dirty ? "dirty" : ""}`}>
            <i />
            {saving ? "Saving…" : dirty ? "Unsaved changes" : "All changes saved"}
          </span>
        </div>
        <div className="studio-head-actions">
          <button className="btn btn-outline" onClick={() => void handleSave()} disabled={saving}>
            {saving ? <Loader2 size={16} className="spin" /> : <Save size={16} />}
            Save
          </button>
          <button className={`btn btn-primary ${exportBusy ? "is-busy" : ""}`} onClick={openExport}>
            {exportBusy ? <Loader2 size={16} className="spin" /> : activeExport?.status === "completed" ? <CheckCircle2 size={16} /> : <Download size={16} />}
            {exportBusy ? `Rendering ${activeExport?.progress ?? 0}%` : activeExport?.status === "completed" ? "Export ready" : "Export video"}
          </button>
        </div>
      </div>

      {planError && (
        <div className="studio-alert">
          <AlertTriangle size={17} />
          <span>{planError}</span>
          <button className="btn btn-outline btn-sm" onClick={onOpenBilling}>Upgrade plan</button>
        </div>
      )}

      <div className="studio-grid">
        {/* ------------------------------- Left tools ------------------------------- */}
        <aside className="tool-side">
          <div className="tool-tabs" role="tablist" aria-label="Editing tools">
            {STEP_IDS.map((id) => {
              const Icon = STEP_ICONS[id];
              return (
                <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>
                  <Icon size={17} />
                  <span>{t(id)}</span>
                </button>
              );
            })}
          </div>

                    <div className="tool-body" key={tab}>

            {tab === "project" && (
              <>
                <PanelHead title="Project" text="Name your bulletin and manage your workspace." />
                <div className="field">
                  <span>Project name</span>
                  <input value={name} onChange={(e) => { setName(e.target.value); setDirty(true); }} placeholder="Evening Bulletin — Dec 25" />
                </div>
                <p className="field-hint">Use Projects to open an existing bulletin or create a new one. Save to keep your changes.</p>
                <button type="button" className="btn btn-primary btn-block" onClick={() => void handleSave()} disabled={saving}>
                  {saving ? <Loader2 size={15} className="spin" /> : <Save size={15} />} {saving ? "Saving…" : "Save project"}
                </button>
              </>
            )}

            {tab === "video" && (
              <>
                <PanelHead title="Video source" text="Import your footage, trim the usable part and set its audio level." />
                {!settings.video.url ? (
                  <div
                    className={`dropzone ${dragOver ? "drag" : ""} ${uploadKind === "video" ? "uploading" : ""}`}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOver(true);
                    }}
                    onDragLeave={() => setDragOver(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      const file = e.dataTransfer.files?.[0];
                      if (file) void uploadVideo(file);
                    }}
                  >
                    {uploadKind === "video" ? (
                      <>
                        <span className="drop-icon"><Loader2 size={26} className="spin" /></span>
                        <b>Importing your video…</b>
                        <p>Uploading {uploadProgress}% · keep this tab open</p>
                        {uploadProgressBox("Uploading")}
                      </>
                    ) : (
                      <>
                        <span className="drop-icon"><UploadCloud size={26} /></span>
                        <b>Drop a video here or browse</b>
                        <p>MP4, WebM, MOV or M4V · up to 300 MB</p>
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => { uploadTargetRef.current = "video"; videoInputRef.current?.click(); }}>
                          <Film size={15} /> Import video
                        </button>
                        <small>MP4 (H.264) and WebM preview best in browsers. Every supported input renders on the server.</small>
                      </>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="video-card">
                      <div className="video-thumb"><Film size={20} /></div>
                      <div className="video-meta">
                        <b title={settings.video.name}>{settings.video.name || "Imported video"}</b>
                        <span>{timeline.videoDur.toFixed(1)}s in timeline · source {sourceDur.toFixed(1)}s</span>
                      </div>
                      <button className="icon-btn" onClick={removeVideo} title="Remove video" aria-label="Remove video"><Trash2 size={16} /></button>
                    </div>
                    {uploadKind === "video" && uploadProgressBox("Replacing video")}
                    <div className="trim-box">
                      <div className="trim-head">
                        <span><Scissors size={14} /> Trim clip</span>
                        <b>{timeline.videoDur.toFixed(1)}s</b>
                      </div>
                      <RangeInput label="Trim in" value={settings.video.trimStart} min={0} max={Math.max(0, sourceDur - 0.5)} step={0.1} onChange={(v) => setVideoTrim("start", v)} display={`${settings.video.trimStart.toFixed(1)}s`} />
                      <RangeInput label="Trim out" value={settings.video.trimEnd} min={Math.min(sourceDur, settings.video.trimStart + 0.5)} max={sourceDur} step={0.1} onChange={(v) => setVideoTrim("end", v)} display={`${settings.video.trimEnd.toFixed(1)}s`} />
                      <div className="trim-bar"><span style={{ left: `${trimBarLeft}%`, width: `${trimBarWidth}%` }} /></div>
                      <div className="quick-row">
                        <button type="button" className="mini-btn" onClick={() => setTrimFromPlayhead("start")} disabled={phase !== "main"}>Set in at playhead</button>
                        <button type="button" className="mini-btn" onClick={() => setTrimFromPlayhead("end")} disabled={phase !== "main"}>Set out at playhead</button>
                      </div>
                      {phase !== "main" && <p className="field-hint">Move the playhead inside the main clip to use playhead trims.</p>}
                    </div>
                    <RangeInput label="Volume" value={settings.video.volume} min={0} max={100} step={1} onChange={(v) => mutate((d) => { d.video.volume = v; })} display={`${settings.video.volume}%`} hint="Mute at 0%. Export keeps the clip's own audio." />
                    <div className="field">
                      <span>Fit video to frame</span>
                      <Segmented value={settings.video.fit} options={[{ value: "cover", label: "Fill frame" }, { value: "contain", label: "Fit inside" }]} onChange={(v) => mutate((d) => { d.video.fit = v; })} />
                    </div>
                    <button type="button" className="btn btn-outline btn-block" onClick={() => { uploadTargetRef.current = "video"; videoInputRef.current?.click(); }} disabled={uploadKind === "video"}>
                      <UploadCloud size={15} /> Replace video
                    </button>
                  </>
                )}
                <div className="tip-card">
                  <b>Video tips</b>
                  <p>Trim before you export. Intro, outro, overlays and the ad GIF are timed on the full timeline — use the timeline below the preview.</p>
                </div>
              </>
            )}

            {tab === "brand" && (
              <>
                <PanelHead title="Channel branding" text="Upload your channel logo and pick a logo effect." />
                <label className="field">
                  <span>Channel name</span>
                  <input value={settings.channel.name} maxLength={40} onChange={(e) => mutate((d) => { d.channel.name = e.target.value; })} placeholder="e.g. Metro News 24" />
                </label>
                <div className="field toggle-inline">
                  <span>Show channel name beside logo</span>
                  <Toggle checked={settings.channel.showName} onChange={(v) => mutate((d) => { d.channel.showName = v; })} />
                </div>
                <div className="logo-upload-row">
                  <div
                    className={`logo-preview-card effect-${settings.channel.effect}`}
                    style={{ background: "transparent" }}
                  >
                    {settings.channel.logoUrl ? (
                      <img src={settings.channel.logoUrl} alt="Channel logo" />
                    ) : (
                      <span className="logo-placeholder">Upload logo</span>
                    )}
                  </div>
                  <div className="logo-upload-info">
                    <b>Channel logo</b>
                    <small>PNG, JPG or WebP. Square art works best.</small>
                    <div className="quick-row">
                      <button type="button" className="btn btn-outline btn-sm" onClick={() => logoInputRef.current?.click()} disabled={uploadKind === "logo"}>
                        {uploadKind === "logo" ? <Loader2 size={14} className="spin" /> : <ImagePlus size={14} />} {settings.channel.logoUrl ? "Replace logo" : "Upload logo"}
                      </button>
                      {settings.channel.logoUrl && (
                        <button type="button" className="mini-btn" onClick={() => mutate((d) => { d.channel.logoUrl = null; })}>Remove</button>
                      )}
                    </div>
                    {uploadKind === "logo" && uploadProgressBox("Uploading logo")}
                  </div>
                </div>
                <div className="field">
                  <span>Logo effect</span>
                  <div className="effect-grid">
                    {effectsMeta.map((e) => (
                      <button
                        key={e.id}
                        type="button"
                        className={`effect-card ${settings.channel.effect === e.id ? "selected" : ""}`}
                        onClick={() => mutate((d) => { d.channel.effect = e.id; })}
                        title={e.hint}
                      >
                        <span className={`effect-swatch es-${e.id}`} style={{ background: e.id === "none" ? settings.channel.bg : `linear-gradient(150deg, color-mix(in srgb, ${settings.channel.accent} 68%, #fff), ${settings.channel.accent} 48%, color-mix(in srgb, ${settings.channel.accent} 55%, #000))` }}>
                          <i />
                        </span>
                        <b>{e.name}</b>
                      </button>
                    ))}
                  </div>
                  <p className="field-hint">{effectsMeta.find((e) => e.id === settings.channel.effect)?.hint}</p>
                </div>
                <div className="field">
                  <span>Position</span>
                  <CornerPicker value={settings.channel.position} onChange={(v) => mutate((d) => { d.channel.position = v; })} />
                </div>
                <RangeInput label="Logo size" value={settings.channel.size} min={60} max={160} step={5} onChange={(v) => mutate((d) => { d.channel.size = v; })} display={`${settings.channel.size}%`} />
                <div className="color-grid">
                  <ColorInput label="Accent color" value={settings.channel.accent} onChange={(v) => mutate((d) => { d.channel.accent = v; })} />
                  <ColorInput label="Tile color" value={settings.channel.bg} onChange={(v) => mutate((d) => { d.channel.bg = v; })} />
                </div>
                <p className="field-hint">The effect animates in the live preview and in exported videos.</p>
              </>
            )}

            {tab === "ticker" && (
              <>
                <PanelHead title="Scrolling ticker" text="Add a breaking-news strip with your own text, colors and scroll speed." />
                <Toggle label="Show ticker" hint="Appears across the full video, including intro and outro." checked={settings.ticker.enabled} onChange={(v) => mutate((d) => { d.ticker.enabled = v; })} />
                <label className="field">
                  <span>Ticker text</span>
                  <textarea rows={3} maxLength={320} value={settings.ticker.text} onChange={(e) => mutate((d) => { d.ticker.text = e.target.value; })} placeholder="BREAKING: Write your headline here…" />
                </label>
                <div className="two-col">
                  <label className="field">
                    <span>Label</span>
                    <input value={settings.ticker.label} maxLength={16} onChange={(e) => mutate((d) => { d.ticker.label = e.target.value; })} placeholder="BREAKING" />
                  </label>
                  <div className="field toggle-inline">
                    <span>Label badge</span>
                    <Toggle checked={settings.ticker.showLabel} onChange={(v) => mutate((d) => { d.ticker.showLabel = v; })} />
                  </div>
                </div>
                <RangeInput label="Scroll speed" value={settings.ticker.speed} min={1} max={5} step={1} onChange={(v) => mutate((d) => { d.ticker.speed = v; })} display={`${settings.ticker.speed} · ${["", "Slow", "Steady", "Brisk", "Fast", "Rapid"][settings.ticker.speed]}`} />
                <div className="two-col">
                  <div className="field">
                    <span>Direction</span>
                    <Segmented value={settings.ticker.direction} options={[{ value: "left", label: "← Left" }, { value: "right", label: "Right →" }]} onChange={(v) => mutate((d) => { d.ticker.direction = v; })} />
                  </div>
                  <div className="field">
                    <span>Position</span>
                    <Segmented value={settings.ticker.position} options={[{ value: "bottom", label: "Bottom" }, { value: "top", label: "Top" }]} onChange={(v) => mutate((d) => { d.ticker.position = v; })} />
                  </div>
                </div>
                <div className="color-grid three">
                  <ColorInput label="Text" value={settings.ticker.textColor} onChange={(v) => mutate((d) => { d.ticker.textColor = v; })} />
                  <ColorInput label="Bar" value={settings.ticker.bgColor} onChange={(v) => mutate((d) => { d.ticker.bgColor = v; })} />
                  <ColorInput label="Accent" value={settings.ticker.accent} onChange={(v) => mutate((d) => { d.ticker.accent = v; })} />
                </div>
                <RangeInput label="Text size" value={settings.ticker.fontSize} min={20} max={64} step={1} onChange={(v) => mutate((d) => { d.ticker.fontSize = v; })} display={`${settings.ticker.fontSize}`} hint="Bigger text for mobile and portrait frames." />
                {settings.ticker.enabled && (
                  <>
                    <div className="field toggle-inline">
                      <span>Show clock in this ticker</span>
                      <Toggle checked={settings.ticker.showClock} onChange={(v) => mutate((d) => { d.ticker.showClock = v; })} />
                    </div>
                    {settings.ticker.showClock && (
                      <div className="field">
                        <span>Clock side</span>
                        <Segmented value={settings.ticker.clockSide} options={[{ value: "left", label: "Left" }, { value: "right", label: "Right" }]} onChange={(v) => mutate((d) => { d.ticker.clockSide = v; })} />
                      </div>
                    )}
                  </>
                )}

                <div className="sub-card">
                  <div className="sub-card-head">
                    <div>
                      <b>Second ticker</b>
                      <small>Another scrolling strip, usually at the top.</small>
                    </div>
                    <Toggle checked={settings.ticker2.enabled} onChange={(v) => mutate((d) => { d.ticker2.enabled = v; })} />
                  </div>
                  {settings.ticker2.enabled && (
                    <>
                      <label className="field">
                        <span>Ticker text</span>
                        <textarea rows={2} maxLength={320} value={settings.ticker2.text} onChange={(e) => mutate((d) => { d.ticker2.text = e.target.value; })} placeholder="Second headline…" />
                      </label>
                      <div className="two-col">
                        <label className="field">
                          <span>Label</span>
                          <input value={settings.ticker2.label} maxLength={16} onChange={(e) => mutate((d) => { d.ticker2.label = e.target.value; })} placeholder="UPDATE" />
                        </label>
                        <div className="field toggle-inline">
                          <span>Label badge</span>
                          <Toggle checked={settings.ticker2.showLabel} onChange={(v) => mutate((d) => { d.ticker2.showLabel = v; })} />
                        </div>
                      </div>
                      <RangeInput label="Scroll speed" value={settings.ticker2.speed} min={1} max={5} step={1} onChange={(v) => mutate((d) => { d.ticker2.speed = v; })} display={`${settings.ticker2.speed}`} />
                      <div className="two-col">
                        <div className="field">
                          <span>Direction</span>
                          <Segmented value={settings.ticker2.direction} options={[{ value: "left", label: "← Left" }, { value: "right", label: "Right →" }]} onChange={(v) => mutate((d) => { d.ticker2.direction = v; })} />
                        </div>
                        <div className="field">
                          <span>Position</span>
                          <Segmented value={settings.ticker2.position} options={[{ value: "bottom", label: "Bottom" }, { value: "top", label: "Top" }]} onChange={(v) => mutate((d) => { d.ticker2.position = v; })} />
                        </div>
                      </div>
                      <div className="color-grid three">
                        <ColorInput label="Text" value={settings.ticker2.textColor} onChange={(v) => mutate((d) => { d.ticker2.textColor = v; })} />
                        <ColorInput label="Bar" value={settings.ticker2.bgColor} onChange={(v) => mutate((d) => { d.ticker2.bgColor = v; })} />
                        <ColorInput label="Accent" value={settings.ticker2.accent} onChange={(v) => mutate((d) => { d.ticker2.accent = v; })} />
                      </div>
                      <RangeInput label="Text size" value={settings.ticker2.fontSize} min={20} max={64} step={1} onChange={(v) => mutate((d) => { d.ticker2.fontSize = v; })} display={`${settings.ticker2.fontSize}`} />
                    </>
                  )}
                </div>
              </>
            )}

            {tab === "lower" && (
              <>
                <PanelHead title="Lower third" text="Show a name, title or location bar over the video for a set time." />
                <Toggle label="Show lower third" hint="Appears only inside its time window." checked={settings.lowerThird.enabled} onChange={(v) => mutate((d) => { d.lowerThird.enabled = v; })} />
                <label className="field">
                  <span>Name / headline</span>
                  <input value={settings.lowerThird.title} maxLength={70} onChange={(e) => mutate((d) => { d.lowerThird.title = e.target.value; })} placeholder="e.g. Maya Chen" />
                </label>
                <label className="field">
                  <span>Subtitle / role</span>
                  <input value={settings.lowerThird.subtitle} maxLength={130} onChange={(e) => mutate((d) => { d.lowerThird.subtitle = e.target.value; })} placeholder="e.g. Senior Correspondent · Live from the newsroom" />
                </label>
                <div className="field">
                  <span>Position</span>
                  <Segmented value={settings.lowerThird.position} options={[{ value: "left", label: "Left side" }, { value: "right", label: "Right side" }]} onChange={(v) => mutate((d) => { d.lowerThird.position = v; })} />
                </div>
                <RangeInput label="Start time" value={Math.min(lt.start, Math.max(0, total - 0.5))} min={0} max={Math.max(0, total - 0.5)} step={0.1} onChange={(v) => mutate((d) => { d.lowerThird.start = Math.round(v * 10) / 10; })} display={`${lt.start.toFixed(1)}s`} />
                <RangeInput label="Show for" value={Math.min(lt.duration, Math.max(0.5, total - lt.start))} min={0.5} max={Math.max(0.5, Math.min(120, total))} step={0.5} onChange={(v) => mutate((d) => { d.lowerThird.duration = v; })} display={`${lt.duration.toFixed(1)}s`} />
                <div className="info-strip">
                  <span>Window</span>
                  <b>{lt.start.toFixed(1)}s → {Math.min(total, lt.start + lt.duration).toFixed(1)}s</b>
                </div>
                <div className="color-grid three">
                  <ColorInput label="Text" value={settings.lowerThird.textColor} onChange={(v) => mutate((d) => { d.lowerThird.textColor = v; })} />
                  <ColorInput label="Panel" value={settings.lowerThird.bgColor} onChange={(v) => mutate((d) => { d.lowerThird.bgColor = v; })} />
                  <ColorInput label="Accent" value={settings.lowerThird.accentColor} onChange={(v) => mutate((d) => { d.lowerThird.accentColor = v; })} />
                </div>
                <p className="field-hint">The channel name appears as a small kicker above the name. Lower thirds fade in and out in the export.</p>
              </>
            )}

            {tab === "introoutro" && (
              <>
                <PanelHead title="Intro & outro videos" text="Import opening and closing clips. They play before and after your main video." />
                {(["intro", "outro"] as const).map((kind) => {
                  const cfg = settings[kind];
                  return (
                    <div key={kind} className={`sub-card ${cfg.enabled && cfg.url ? "" : "off"}`}>
                      <div className="sub-card-head">
                        <div>
                          <b>{kind === "intro" ? "Intro video" : "Outro video"}</b>
                          <small>{kind === "intro" ? "Plays before the main video." : "Plays after the main video."}</small>
                        </div>
                        <Toggle checked={cfg.enabled} onChange={(v) => mutate((d) => { d[kind].enabled = v; })} disabled={!cfg.url} />
                      </div>
                      {!cfg.url ? (
                        <div className="dropzone compact">
                          <span className="drop-icon"><UploadCloud size={22} /></span>
                          <b>Drop a video here or browse</b>
                          <p>MP4, WebM, MOV or M4V</p>
                          <button type="button" className="btn btn-primary btn-sm" onClick={() => {
                            uploadTargetRef.current = kind;
                            videoInputRef.current?.click();
                          }}>
                            <Film size={15} /> Import {kind === "intro" ? "intro" : "outro"}
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="video-card">
                            <div className="video-thumb"><Film size={20} /></div>
                            <div className="video-meta">
                              <b title={cfg.name}>{cfg.name || "Imported video"}</b>
                              <span>{(cfg.trimEnd - cfg.trimStart || cfg.duration).toFixed(1)}s in timeline</span>
                            </div>
                            <button className="icon-btn" onClick={() => mutate((d) => { d[kind].url = null; d[kind].name = ""; d[kind].duration = 0; d[kind].trimStart = 0; d[kind].trimEnd = 0; d[kind].enabled = false; })} title="Remove video" aria-label="Remove video"><Trash2 size={16} /></button>
                          </div>
                          <RangeInput label="Trim in" value={cfg.trimStart} min={0} max={Math.max(0, cfg.duration - 0.5)} step={0.1} onChange={(v) => mutate((d) => { d[kind].trimStart = v; })} display={`${cfg.trimStart.toFixed(1)}s`} />
                          <RangeInput label="Trim out" value={cfg.trimEnd || cfg.duration} min={Math.min(cfg.duration, cfg.trimStart + 0.5)} max={cfg.duration} step={0.1} onChange={(v) => mutate((d) => { d[kind].trimEnd = v; })} display={`${(cfg.trimEnd || cfg.duration).toFixed(1)}s`} />
                          <RangeInput label="Volume" value={cfg.volume} min={0} max={100} step={1} onChange={(v) => mutate((d) => { d[kind].volume = v; })} display={`${cfg.volume}%`} />
                          <div className="field">
                            <span>Fit video to frame</span>
                            <Segmented value={cfg.fit} options={[{ value: "cover", label: "Fill frame" }, { value: "contain", label: "Fit inside" }]} onChange={(v) => mutate((d) => { d[kind].fit = v; })} />
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
                <p className="field-hint">Intro and outro clips are concatenated around your main video in the export. Enable each after importing.</p>
              </>
            )}

            {tab === "ad" && (
              <>
                <PanelHead title="Advertising GIF" text="Drop an animated sponsor banner over your video for a set time window." />
                <Toggle label="Enable advertising GIF" hint={settings.adGif.url ? "Loops inside its time window." : "Upload a GIF first."} checked={settings.adGif.enabled && Boolean(settings.adGif.url)} onChange={(v) => mutate((d) => { d.adGif.enabled = v; })} disabled={!settings.adGif.url} />
                {!ad.url ? (
                  <div
                    className={`dropzone compact ${uploadKind === "gif" ? "uploading" : ""}`}
                    onClick={() => uploadKind !== "gif" && gifInputRef.current?.click()}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") gifInputRef.current?.click(); }}
                  >
                    {uploadKind === "gif" ? (
                      <>
                        <span className="drop-icon"><Loader2 size={24} className="spin" /></span>
                        <b>Uploading your GIF…</b>
                        {uploadProgressBox("Uploading GIF")}
                      </>
                    ) : (
                      <>
                        <span className="drop-icon"><ImagePlus size={24} /></span>
                        <b>Upload an ad GIF</b>
                        <p>Animated .gif only · up to 300 MB</p>
                        <span className="btn btn-primary btn-sm"><UploadCloud size={15} /> Choose GIF</span>
                      </>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="gif-card">
                      <div className="gif-thumb"><img src={ad.url} alt="Ad GIF preview" /></div>
                      <div className="gif-meta">
                        <b title={ad.name}>{ad.name || "ad.gif"}</b>
                        <span>{ad.width}% wide · {ad.duration.toFixed(1)}s · loops</span>
                        <div className="quick-row">
                          <button type="button" className="mini-btn" onClick={() => gifInputRef.current?.click()} disabled={uploadKind === "gif"}>Replace GIF</button>
                          <button type="button" className="mini-btn danger" onClick={() => { mutate((d) => { d.adGif.url = null; d.adGif.name = ""; d.adGif.enabled = false; }); }}>Remove</button>
                        </div>
                      </div>
                    </div>
                    {uploadKind === "gif" && uploadProgressBox("Uploading GIF")}
                    <div className="field">
                      <span>Position on video</span>
                      <select value={ad.position} onChange={(e) => mutate((d) => { d.adGif.position = e.target.value as ProjectSettings["adGif"]["position"]; })}>
                        <option value="top-right">Top right</option>
                        <option value="top-left">Top left</option>
                        <option value="bottom-right">Bottom right</option>
                        <option value="bottom-left">Bottom left</option>
                        <option value="center">Center</option>
                      </select>
                    </div>
                    <RangeInput label="Width" value={ad.width} min={6} max={50} step={1} onChange={(v) => mutate((d) => { d.adGif.width = v; })} display={`${ad.width}% of frame`} />
                    <RangeInput label="Start time" value={Math.min(ad.start, Math.max(0, total - 0.5))} min={0} max={Math.max(0, total - 0.5)} step={0.1} onChange={(v) => mutate((d) => { d.adGif.start = Math.round(v * 10) / 10; })} display={`${ad.start.toFixed(1)}s`} />
                    <RangeInput label="Show for" value={Math.min(ad.duration, Math.max(0.5, total - ad.start))} min={0.5} max={Math.max(0.5, Math.min(120, total))} step={0.5} onChange={(v) => mutate((d) => { d.adGif.duration = v; })} display={`${ad.duration.toFixed(1)}s`} />
                    <RangeInput label="Opacity" value={ad.opacity} min={10} max={100} step={1} onChange={(v) => mutate((d) => { d.adGif.opacity = v; })} display={`${ad.opacity}%`} />
                  </>
                )}
                <p className="field-hint">Ads render above the video, ticker and lower third. Keep the GIF near the top corners to avoid covering the name bar.</p>
              </>
            )}

            {tab === "clock" && (
              <>
                <PanelHead title="Automated clock" text="Show a live clock on the video. Time follows your network IP timezone." />
                <Toggle label="Show clock" hint="Updates every second and stays in sync in exports." checked={settings.clock.enabled} onChange={(v) => mutate((d) => { d.clock.enabled = v; })} />
                <div className="clock-preview-card">
                  <span className="overline">Live clock · {timezone}</span>
                  <div className="clock-preview-time">{formatClock(clockMs, timezone, settings.clock.format, settings.clock.showSeconds)}</div>
                  {settings.clock.showDate && <div className="clock-preview-date">{formatClockDate(clockMs, timezone)}</div>}
                </div>
                <div className="time-source-card">
                  <div className="time-source-head">
                    <span className="ts-icon">{timeInfo?.source === "ip" ? <Wifi size={16} /> : <Globe2 size={16} />}</span>
                    <div>
                      <b>Automatic time source</b>
                      <small>{ipSourceText}</small>
                    </div>
                    <button type="button" className="icon-btn" title="Refresh time source" onClick={refreshTime}><RefreshCw size={15} /></button>
                  </div>
                  <Toggle label="Use IP-based time" hint="Uses network IP timezone when available; otherwise this device's timezone." checked={settings.clock.useIpTime} onChange={(v) => mutate((d) => { d.clock.useIpTime = v; if (!v && timeInfo?.timezone) d.clock.timezone = timeInfo.timezone; })} />
                  <label className="field compact">
                    <span>Timezone</span>
                    <select
                      value={settings.clock.useIpTime ? detectedTz : settings.clock.timezone}
                      disabled={settings.clock.useIpTime}
                      onChange={(e) => mutate((d) => { d.clock.timezone = e.target.value; })}
                    >
                      {!allTimezones.includes(settings.clock.useIpTime ? detectedTz : settings.clock.timezone) && <option value={settings.clock.useIpTime ? detectedTz : settings.clock.timezone}>{settings.clock.useIpTime ? detectedTz : settings.clock.timezone}</option>}
                      {allTimezones.map((tz) => <option key={tz} value={tz}>{tz}</option>)}
                    </select>
                  </label>
                  {settings.clock.useIpTime && <p className="field-hint">Detected automatically. Turn off IP time to pick a manual timezone.</p>}
                </div>
                <div className="field">
                  <span>Time format</span>
                  <Segmented value={settings.clock.format} options={[{ value: "24h", label: "24-hour" }, { value: "12h", label: "12-hour" }]} onChange={(v) => mutate((d) => { d.clock.format = v; })} />
                </div>
                <div className="field">
                  <span>Position</span>
                  <CornerPicker value={settings.clock.position} onChange={(v) => mutate((d) => { d.clock.position = v; })} />
                </div>
                <div className="toggle-stack">
                  <Toggle label="Show date" checked={settings.clock.showDate} onChange={(v) => mutate((d) => { d.clock.showDate = v; })} />
                  <Toggle label="Show seconds" checked={settings.clock.showSeconds} onChange={(v) => mutate((d) => { d.clock.showSeconds = v; })} />
                </div>
                <div className="color-grid">
                  <ColorInput label="Text color" value={settings.clock.textColor} onChange={(v) => mutate((d) => { d.clock.textColor = v; })} />
                  <ColorInput label="Panel color" value={settings.clock.bgColor} onChange={(v) => mutate((d) => { d.clock.bgColor = v; })} />
                </div>
              </>
            )}

            {tab === "export" && (
              <>
                <PanelHead title="Export setup" text="Choose the frame direction and format. The export dialog has full resolution and quality controls." />
                <div className="field">
                  <span>Frame shape</span>
                  <div className="preset-chips">
                    {aspectPresets.map((a) => (
                      <button key={a.id} type="button" className={`preset-chip ${activeAspect === a.id ? "selected" : ""}`} onClick={() => setAspect(a)} title={`${a.width} × ${a.height}`}>
                        {a.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="size-row compact">
                  <label className="field">
                    <span>Width (px)</span>
                    <input type="number" min={160} max={3840} step={2} value={exportConfig.width} onChange={(e) => setExportConfig((p) => ({ ...p, width: Math.max(160, Math.min(3840, Math.round(Number(e.target.value) || 0))) }))} />
                  </label>
                  <span className="size-x">×</span>
                  <label className="field">
                    <span>Height (px)</span>
                    <input type="number" min={160} max={3840} step={2} value={exportConfig.height} onChange={(e) => setExportConfig((p) => ({ ...p, height: Math.max(160, Math.min(3840, Math.round(Number(e.target.value) || 0))) }))} />
                  </label>
                </div>
                <div className="field">
                  <span>Format</span>
                  <div className="format-mini-grid">
                    {formatsMeta.map((f) => (
                      <button key={f.id} type="button" className={exportConfig.format === f.id ? "selected" : ""} onClick={() => setExportConfig((p) => ({ ...p, format: f.id }))}>
                        <b>{f.name}</b>
                        <small>{f.ext}</small>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="field">
                  <span>Quality</span>
                  <Segmented
                    value={exportConfig.quality}
                    options={[{ value: "draft" as const, label: "Draft" }, { value: "standard" as const, label: "Standard" }, { value: "high" as const, label: "High" }]}
                    onChange={(v) => setExportConfig((p) => ({ ...p, quality: v }))}
                  />
                </div>
                <div className="export-mini-summary">
                  <div><span>Timeline</span><b>{durationLabel(timeline.total)}</b></div>
                  <div><span>Est. file</span><b>~{estimateSizeMb(exportConfig, timeline.total).toFixed(1)} MB</b></div>
                  <div><span>Plan limit</span><b>{ctx.plan?.maxResolution ?? 1920}px</b></div>
                </div>
                {ctx.plan && Math.max(exportConfig.width, exportConfig.height) > ctx.plan.maxResolution && (
                  <div className="inline-alert error">
                    <AlertTriangle size={16} />
                    <span>Your {ctx.plan.name} plan exports up to {ctx.plan.maxResolution}px on the longest side.</span>
                  </div>
                )}
                <button type="button" className="btn btn-primary btn-block btn-lg" onClick={openExport}>
                  <ArrowUpFromLine size={17} /> Review &amp; export video
                </button>
                <p className="field-hint">Your {ctx.plan?.name || "current"} plan renders up to {ctx.plan?.maxRenderSeconds ?? 600}s per export. Unlock higher resolutions and remove the watermark from Billing.</p>
              </>
            )}
          </div>
        </aside>

        {/* ------------------------------- Preview column (always visible on desktop) ------------------------------- */}
        <section className={`preview-col ${tab === "preview" ? "is-active-tab" : ""}`}>
          <div className="stage-bar">
            <div className="aspect-switch" role="group" aria-label="Preview frame shape">
              {ASPECT_OPTIONS.map((id) => (
                <button
                  key={id}
                  type="button"
                  className={activeAspect === id ? "active" : ""}
                  onClick={() => {
                    const a = aspectPresets.find((x) => x.id === id)!;
                    setAspect(a);
                  }}
                  title={`Switch output to ${id}`}
                >
                  {id}
                </button>
              ))}
            </div>
            <div className="stage-meta">
              <span>{exportConfig.width} × {exportConfig.height}</span>
              <i />
              <span>{exportConfig.fps} fps</span>
              <i />
              <span>{exportConfig.format.toUpperCase()}</span>
            </div>
          </div>

          <div className={`stage-wrap ${isPortrait ? "is-portrait" : ""}`}>
            <div className="stage-frame">
              <StagePreview
                settings={settings}
                width={stageW}
                height={stageH}
                time={time}
                phase={phase}
                clockMs={clockMs}
                timezone={timezone}
                videoRef={videoRef}
                videoError={videoError}
                onVideoError={() => setVideoError(true)}
                onLoadedMetadata={onLoadedMetadata}
                watermark={Boolean(ctx.plan?.watermark)}
                uploadingVideo={uploadKind === "video"}
                onPickVideo={() => { uploadTargetRef.current = "video"; videoInputRef.current?.click(); }}
              />
            </div>
          </div>

          <div className="transport">
            <div className="transport-left">
              <button type="button" className="transport-btn" onClick={() => seekTo(0)} title="Back to start" aria-label="Back to start"><RotateCcw size={17} /></button>
              <button type="button" className="play-btn" onClick={() => (playing ? pause() : startPlayback())} title={playing ? "Pause (Space)" : "Play preview (Space)"} aria-label={playing ? "Pause" : "Play"}>
                {playing ? <Pause size={20} /> : <Play size={20} style={{ marginLeft: 2 }} />}
              </button>
              <div className="transport-time">
                <b>{time.toFixed(1)}s</b>
                <span>/ {total.toFixed(1)}s</span>
              </div>
              <span className={`phase-chip phase-${phase}`}>{phase === "intro" ? "Intro video" : phase === "main" ? (settings.video.url ? "Main video" : "Studio backdrop") : "Outro video"}</span>
            </div>
            <div className="transport-right">
              <span className="shortcut-hint"><kbd>Space</kbd> play · <kbd>Ctrl</kbd>+<kbd>S</kbd> save</span>
            </div>
          </div>

          <div className="timeline-card">
            <div className="timeline-labels">
              <span>Timeline</span>
              <div className="timeline-legend">
                <i className="lg-intro" /> Intro
                <i className="lg-main" /> Main
                <i className="lg-outro" /> Outro
                {lt.enabled && <><i className="lg-lt" /> Lower third</>}
                {ad.enabled && ad.url && <><i className="lg-ad" /> Ad GIF</>}
              </div>
            </div>
            <div className="timeline">
              <div className="timeline-track">
                {timeline.introDur > 0 && (
                  <div className="tl-clip intro" style={{ width: `${pct(timeline.introDur)}%` }} title="Intro card">
                    <span>{clipLabel("INTRO", timeline.introDur)}</span>
                  </div>
                )}
                <div className="tl-clip main" style={{ width: `${pct(timeline.videoDur)}%` }} title="Main video">
                  <span>{clipLabel(settings.video.url ? "MAIN VIDEO" : "STUDIO BACKDROP", timeline.videoDur)}</span>
                </div>
                {timeline.outroDur > 0 && (
                  <div className="tl-clip outro" style={{ width: `${pct(timeline.outroDur)}%` }} title="Outro card">
                    <span>{clipLabel("OUTRO", timeline.outroDur)}</span>
                  </div>
                )}
              </div>
              <div className="timeline-markers">
                {lt.enabled && ltWidth > 0 && <div className="tl-marker lt" style={{ left: `${ltLeft}%`, width: `${ltWidth}%` }} title="Lower third window" />}
                {ad.enabled && ad.url && adWidth > 0 && <div className="tl-marker ad" style={{ left: `${adLeft}%`, width: `${adWidth}%` }} title="Ad GIF window" />}
              </div>
              <div className="tl-playhead" style={{ left: `${pct(time)}%` }}><i /></div>
              <input
                className="tl-range"
                type="range"
                min={0}
                max={total}
                step={0.01}
                value={Math.min(time, total)}
                onChange={(e) => seekTo(Number(e.target.value))}
                aria-label="Playhead"
              />
            </div>
            <div className="timeline-foot">
              <span>Click or drag the timeline to scrub. The preview shows your real overlays at this frame.</span>
              <span>Output {exportConfig.width} × {exportConfig.height}</span>
            </div>
          </div>
        </section>
      </div>

      {/* Hidden upload inputs */}
      <input
        ref={videoInputRef}
        type="file"
        accept="video/mp4,video/webm,video/quicktime,video/x-m4v,.mp4,.webm,.mov,.m4v"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void uploadVideo(file, uploadTargetRef.current);
        }}
      />
      <input
        ref={logoInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void uploadLogo(file);
        }}
      />
      <input
        ref={gifInputRef}
        type="file"
        accept="image/gif,.gif"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void uploadGif(file);
        }}
      />

      {exportOpen && (
        <ExportModal
          projectName={name.trim() || "Untitled bulletin"}
          exportConfig={exportConfig}
          onChange={(patch) => setExportConfig((prev) => ({ ...prev, ...patch }))}
          timeline={timeline}
          plan={ctx.plan}
          usage={ctx.usage}
          activeExport={activeExport}
          exportsList={exportsList}
          starting={starting}
          startError={exportError}
          onClose={() => setExportOpen(false)}
          onStart={() => void startExport()}
          onClearActive={clearActiveExport}
          onDownload={(exp) => void handleDownload(exp)}
          onDelete={(exp) => void handleDeleteExport(exp)}
          onOpenBilling={() => {
            setExportOpen(false);
            onOpenBilling();
          }}
        />
      )}
    </div>
  );
}

void Toggle;
