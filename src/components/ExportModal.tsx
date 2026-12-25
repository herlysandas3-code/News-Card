import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Download,
  Film,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { ExportConfig, ExportFormat, ExportRow, Plan, Quality, Usage } from "../types";
import type { TimelineInfo } from "../lib/format";
import { bytesLabel, durationLabel, estimateSizeMb, formatsMeta, fmtDateTime, money, resolutionPresets } from "../lib/format";
import { Modal, Segmented, Spinner } from "./ui";

interface Props {
  projectName: string;
  exportConfig: ExportConfig;
  onChange: (patch: Partial<ExportConfig>) => void;
  timeline: TimelineInfo;
  plan: Plan | null;
  usage: Usage | null;
  activeExport: ExportRow | null;
  exportsList: ExportRow[];
  starting: boolean;
  startError: string;
  onClose: () => void;
  onStart: () => void;
  onClearActive: () => void;
  onDownload: (exp: ExportRow) => void;
  onDelete: (exp: ExportRow) => void;
  onOpenBilling: () => void;
}

const formatIcons: Record<ExportFormat, React.ReactNode> = {
  mp4: <Film size={18} />,
  mkv: <Film size={18} />,
  avi: <Film size={18} />,
  mov: <Film size={18} />,
  webm: <Sparkles size={18} />,
  gif: <ImageIcon size={18} />,
};

export default function ExportModal(props: Props) {
  const { projectName, exportConfig, onChange, timeline, plan, usage, activeExport, exportsList, starting, startError, onClose, onStart, onClearActive, onDownload, onDelete, onOpenBilling } = props;
  const [widthText, setWidthText] = useState(String(exportConfig.width));
  const [heightText, setHeightText] = useState(String(exportConfig.height));
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    setWidthText(String(exportConfig.width));
    setHeightText(String(exportConfig.height));
  }, [exportConfig.width, exportConfig.height]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const busy = activeExport && (activeExport.status === "queued" || activeExport.status === "rendering");
  const planMax = plan?.maxResolution ?? 1920;
  const exportsUsed = usage?.exportsThisMonth ?? 0;
  const exportsLeft = plan && plan.maxExports !== -1 ? Math.max(0, plan.maxExports - exportsUsed) : Infinity;

  let limitError = "";
  let limitKind = "";
  if (plan && Math.max(exportConfig.width, exportConfig.height) > planMax) {
    limitError = `Your ${plan.name} plan exports up to ${planMax}px on the longest side. Upgrade to export at ${Math.max(exportConfig.width, exportConfig.height)}px.`;
    limitKind = "resolution";
  } else if (plan && timeline.total > plan.maxRenderSeconds) {
    limitError = `Your ${plan.name} plan renders up to ${plan.maxRenderSeconds}s per export. This project is ${timeline.total.toFixed(1)}s. Trim it or upgrade.`;
    limitKind = "duration";
  } else if (plan && exportsLeft <= 0) {
    limitError = `You have used all ${plan.maxExports} exports in your ${plan.name} plan this month. Upgrade to keep exporting.`;
    limitKind = "count";
  }
  const sizeError =
    !limitError && (exportConfig.width < 160 || exportConfig.height < 160)
      ? "The smallest export is 160 × 160. Enter a larger frame size."
      : !limitError && Math.max(exportConfig.width, exportConfig.height) > 3840
        ? "The largest export is 3840 px on the longest side."
        : "";
  const displayError = startError || limitError || sizeError;
  const canStart = !displayError && !starting && !Number.isNaN(exportConfig.width) && !Number.isNaN(exportConfig.height);

  const commitSize = (wText: string, hText: string) => {
    let w = Math.round(Number(wText) || 0);
    let h = Math.round(Number(hText) || 0);
    if (w > 0) w = Math.min(3840, Math.max(160, w));
    if (h > 0) h = Math.min(3840, Math.max(160, h));
    onChange({ width: w || exportConfig.width, height: h || exportConfig.height });
  };

  const setPreset = (w: number, h: number) => {
    onChange({ width: w, height: h });
    setWidthText(String(w));
    setHeightText(String(h));
  };

  const swap = () => {
    onChange({ width: exportConfig.height, height: exportConfig.width });
    setWidthText(String(exportConfig.height));
    setHeightText(String(exportConfig.width));
  };

  const setFormat = (format: ExportFormat) => {
    onChange({ format });
  };

  const title = busy
    ? "Rendering your bulletin"
    : activeExport?.status === "completed"
      ? "Export complete"
      : activeExport?.status === "failed"
        ? "Export failed"
        : "Export video";
  const subtitle = busy || activeExport ? projectName : `${projectName} · choose a format, frame size and quality`;

  return (
    <Modal onClose={onClose} title={title} subtitle={subtitle} size="lg">
      <div className="export-modal">
        {startError || (limitError && !busy) ? null : null}

        {busy && activeExport ? (
          <div className="export-progress-view">
            <div className="render-visual">
              <div className="render-rings">
                <svg viewBox="0 0 120 120" className="render-ring">
                  <circle cx="60" cy="60" r="52" className="ring-bg" />
                  <circle cx="60" cy="60" r="52" className="ring-fg" style={{ strokeDasharray: 326.7, strokeDashoffset: 326.7 * (1 - activeExport.progress / 100) }} />
                </svg>
                <div className="render-percent">
                  <b>{activeExport.progress}%</b>
                  <span>{activeExport.status === "queued" ? "Queued" : "Rendering"}</span>
                </div>
              </div>
            </div>
            <h3>{activeExport.message || "Rendering video"}…</h3>
            <p className="export-hint">
              The server is building your {activeExport.format.toUpperCase()} at {activeExport.width} × {activeExport.height}. You can close this panel and keep editing. Rendering continues in the background.
            </p>
            <div className="render-facts">
              <span><b>{activeExport.format.toUpperCase()}</b> format</span>
              <span><b>{activeExport.width} × {activeExport.height}</b> frame</span>
              <span><b>{activeExport.fps} fps</b> · {activeExport.quality}</span>
              <span><b>{durationLabel(activeExport.duration)}</b> runtime</span>
            </div>
            <div className="progress-bar"><span style={{ width: `${Math.max(3, activeExport.progress)}%` }} /></div>
            <div className="modal-actions">
              <button className="btn btn-outline" onClick={onClose}>Continue editing</button>
            </div>
          </div>
        ) : activeExport?.status === "completed" ? (
          <div className="export-result-view">
            <div className="result-icon success"><CheckCircle2 size={34} /></div>
            <h3>Your video is ready</h3>
            <p className="export-hint">Download the finished file below. It is also stored in your export history.</p>
            <div className="result-file">
              <div className="file-badge">{activeExport.format.toUpperCase()}</div>
              <div>
                <b>{activeExport.projectName}</b>
                <span>{activeExport.width} × {activeExport.height} · {activeExport.fps} fps · {activeExport.message === "Ready to download" ? bytesLabel(activeExport.fileSize) : "—"} · {durationLabel(activeExport.duration)}</span>
              </div>
            </div>
            <div className="modal-actions">
              <button className="btn btn-ghost" onClick={onClearActive}><RefreshCw size={15} /> Export another</button>
              <button className="btn btn-primary btn-lg" onClick={() => onDownload(activeExport)} disabled={!activeExport.downloadUrl} title={!activeExport.downloadUrl ? "The file is no longer stored on the server." : undefined}>
                <Download size={17} /> Download {activeExport.format.toUpperCase()}
              </button>
            </div>
          </div>
        ) : activeExport?.status === "failed" ? (
          <div className="export-result-view">
            <div className="result-icon failed"><AlertTriangle size={32} /></div>
            <h3>The render did not finish</h3>
            <p className="export-hint">The server stopped before the file was complete. Check the settings and try again.</p>
            <pre className="render-error">{activeExport.error || "Unknown render error"}</pre>
            <div className="modal-actions">
              <button className="btn btn-ghost" onClick={onClose}>Close</button>
              <button className="btn btn-primary" onClick={onClearActive}><RefreshCw size={15} /> Try again</button>
            </div>
          </div>
        ) : (
          <>
            <section className="export-section">
              <div className="section-label"><span>1</span> Output format</div>
              <div className="format-grid">
                {formatsMeta.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className={`format-card ${exportConfig.format === f.id ? "selected" : ""}`}
                    onClick={() => setFormat(f.id)}
                  >
                    <span className="format-icon">{formatIcons[f.id]}</span>
                    <span className="format-text">
                      <b>{f.name}</b>
                      <small>{f.note}</small>
                    </span>
                    <span className="format-tag">{f.tag}</span>
                    {exportConfig.format === f.id && <span className="format-check"><Check size={13} /></span>}
                  </button>
                ))}
              </div>
            </section>

            <section className="export-section">
              <div className="section-label"><span>2</span> Frame size &amp; resolution</div>
              <div className="size-row">
                <label className="field">
                  <span>Width (px)</span>
                  <input
                    type="number"
                    min={160}
                    max={3840}
                    step={2}
                    value={widthText}
                    onChange={(e) => setWidthText(e.target.value)}
                    onBlur={() => commitSize(widthText, heightText)}
                  />
                </label>
                <button type="button" className="swap-btn" onClick={swap} title="Swap width and height" aria-label="Swap width and height">
                  <RefreshCw size={16} />
                </button>
                <label className="field">
                  <span>Height (px)</span>
                  <input
                    type="number"
                    min={160}
                    max={3840}
                    step={2}
                    value={heightText}
                    onChange={(e) => setHeightText(e.target.value)}
                    onBlur={() => commitSize(widthText, heightText)}
                  />
                </label>
                <div className="size-note">
                  <b>{exportConfig.width >= exportConfig.height ? "Landscape" : exportConfig.width === exportConfig.height ? "Square" : "Portrait"}</b>
                  <span>{((exportConfig.width / exportConfig.height) || 0).toFixed(2)}:1 aspect</span>
                </div>
              </div>
              <div className="preset-chips">
                {resolutionPresets.map((p) => {
                  const locked = Math.max(p.width, p.height) > planMax;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      className={`preset-chip ${exportConfig.width === p.width && exportConfig.height === p.height ? "selected" : ""} ${locked ? "locked" : ""}`}
                      onClick={() => setPreset(p.width, p.height)}
                      title={locked ? `Needs ${p.note || "a higher"} plan` : `${p.width} × ${p.height}`}
                    >
                      {p.label}
                      {locked && <span className="chip-lock">{p.note || "Upgrade"}</span>}
                    </button>
                  );
                })}
              </div>
              <p className="field-hint">Custom sizes are supported. Use even numbers; the renderer rounds odd values down to the nearest even number.</p>
            </section>

            <section className="export-section export-two-col">
              <div>
                <div className="section-label"><span>3</span> Frame rate</div>
                <Segmented
                  value={exportConfig.fps}
                  options={[24, 25, 30, 50, 60].map((v) => ({ value: v, label: `${v}` }))}
                  onChange={(fps) => onChange({ fps, quality: exportConfig.quality })}
                />
                <p className="field-hint">{exportConfig.format === "gif" ? "GIF exports are capped at 15 fps to keep file size small." : "30 fps suits news bulletins. 50 or 60 fps suits fast motion."}</p>
              </div>
              <div>
                <div className="section-label"><span>4</span> Quality</div>
                <Segmented
                  value={exportConfig.quality}
                  options={[
                    { value: "draft" as Quality, label: "Draft" },
                    { value: "standard" as Quality, label: "Standard" },
                    { value: "high" as Quality, label: "High" },
                  ]}
                  onChange={(quality) => onChange({ quality })}
                />
                <p className="field-hint">
                  {exportConfig.quality === "draft" ? "Fast render, smaller file. Good for review." : exportConfig.quality === "high" ? "Best picture, slower render and larger file." : "Balanced quality and render speed."}
                </p>
              </div>
            </section>

            <div className="export-summary">
              <div>
                <span>Ready to render</span>
                <b>{exportConfig.format.toUpperCase()} · {exportConfig.width} × {exportConfig.height} · {exportConfig.fps} fps · {exportConfig.quality}</b>
              </div>
              <div className="summary-stats">
                <span><small>Runtime</small><b>{durationLabel(timeline.total)}</b></span>
                <span><small>Est. size</small><b>~{estimateSizeMb(exportConfig, timeline.total).toFixed(1)} MB</b></span>
                <span><small>Exports left</small><b>{exportsLeft === Infinity ? "Unlimited" : exportsLeft}</b></span>
              </div>
            </div>

            {displayError && (
              <div className="inline-alert error">
                <AlertTriangle size={17} />
                <div>
                  <span>{displayError}</span>
                  {limitError && (
                    <button type="button" className="inline-link" onClick={onOpenBilling}>
                      View plans <ArrowRight size={13} />
                    </button>
                  )}
                </div>
              </div>
            )}

            {plan?.watermark && !limitError && (
              <p className="watermark-note">Starter plan exports include a small “Made with NewsForge” mark. Upgrade to remove it.</p>
            )}

            <div className="modal-actions export-start-row">
              {limitError && (
                <button type="button" className="btn btn-outline" onClick={onOpenBilling}>Upgrade plan</button>
              )}
              <button type="button" className="btn btn-primary btn-lg" onClick={onStart} disabled={!canStart}>
                {starting ? <Loader2 size={17} className="spin" /> : <Upload size={17} />}
                {starting ? "Starting render…" : `Export ${exportConfig.format.toUpperCase()}`}
              </button>
            </div>
          </>
        )}

        {exportsList.length > 0 && (
          <section className="export-history">
            <div className="section-label plain">Recent exports</div>
            <div className="history-list">
              {exportsList.slice(0, 6).map((exp) => {
                const canDownload = exp.status === "completed" && exp.downloadUrl;
                const working = exp.status === "queued" || exp.status === "rendering";
                return (
                  <div key={exp.id} className="history-row">
                    <span className="file-badge small">{exp.format.toUpperCase()}</span>
                    <div className="history-main">
                      <b>{exp.projectName}</b>
                      <small>
                        {exp.width} × {exp.height} · {fmtDateTime(exp.createdAt)}
                        {exp.status === "completed" && exp.fileSize ? ` · ${bytesLabel(exp.fileSize)}` : ""}
                        {exp.status === "failed" ? ` · ${exp.error || "Failed"}` : ""}
                        {working ? ` · ${exp.progress}%` : ""}
                      </small>
                    </div>
                    <span className={`history-status hs-${exp.status}`}>
                      {working ? <Loader2 size={13} className="spin" /> : exp.status === "completed" ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
                      {working ? "Rendering" : exp.status === "completed" ? (exp.downloadUrl ? "Ready" : "Sample") : "Failed"}
                    </span>
                    {canDownload ? (
                      <button className="icon-btn" title="Download" onClick={() => onDownload(exp)}><Download size={16} /></button>
                    ) : (
                      <span className="icon-btn placeholder" aria-hidden="true"><Download size={16} /></span>
                    )}
                    {!working && (
                      confirmDelete === exp.id ? (
                        <span className="history-confirm">
                          <button className="mini-btn danger" onClick={() => { onDelete(exp); setConfirmDelete(null); }}>Delete</button>
                          <button className="mini-btn" onClick={() => setConfirmDelete(null)}><X size={12} /></button>
                        </span>
                      ) : (
                        <button className="icon-btn" title="Delete from history" onClick={() => setConfirmDelete(exp.id)}><Trash2 size={15} /></button>
                      )
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </Modal>
  );
}
