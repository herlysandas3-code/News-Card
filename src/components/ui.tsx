import React, { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, CheckCircle2, Info, Loader2, X, XCircle } from "lucide-react";
import type { Notify } from "../types";

/* ---------- Brand mark ---------- */
export function BrandMark({ size = 36, className = "" }: { size?: number; className?: string }) {
  return (
    <span className={`brand-glyph ${className}`} style={{ width: size, height: size, borderRadius: size * 0.27 }} aria-hidden="true">
      <svg viewBox="0 0 32 32" width={size * 0.62} height={size * 0.62} fill="none">
        <path d="M7 24V8.5l10.2 9.4V8.2" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M21.5 22.5l4-11 4 11" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" opacity="0.85" />
      </svg>
    </span>
  );
}

/* ---------- Toasts ---------- */
export interface ToastItem {
  id: number;
  message: string;
  type: "success" | "error" | "info";
}

export function useToasts() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const counter = useRef(0);
  const dismiss = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), []);
  const notify: Notify = useCallback((message, type = "info") => {
    const id = ++counter.current;
    setToasts((list) => [...list.slice(-3), { id, message, type }]);
    window.setTimeout(() => dismiss(id), type === "error" ? 6500 : 4200);
  }, [dismiss]);
  return { toasts, notify, dismiss };
}

export function ToastHost({ toasts, dismiss }: { toasts: ToastItem[]; dismiss: (id: number) => void }) {
  return (
    <div className="toast-host" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.type}`}>
          {t.type === "success" ? <CheckCircle2 size={18} /> : t.type === "error" ? <XCircle size={18} /> : <Info size={18} />}
          <span>{t.message}</span>
          <button onClick={() => dismiss(t.id)} aria-label="Dismiss">
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}

/* ---------- Modal ---------- */
export function Modal({
  children,
  onClose,
  title,
  subtitle,
  size = "md",
  footer,
  locked,
}: {
  children: React.ReactNode;
  onClose: () => void;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
  footer?: React.ReactNode;
  locked?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !locked) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, locked]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !locked) onClose(); }}>
      <div className={`modal modal-${size}`} role="dialog" aria-modal="true">
        {(title || subtitle) && (
          <div className="modal-head">
            <div>
              {title && <h2>{title}</h2>}
              {subtitle && <p>{subtitle}</p>}
            </div>
            {!locked && (
              <button className="icon-btn" onClick={onClose} aria-label="Close dialog">
                <X size={18} />
              </button>
            )}
          </div>
        )}
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

/* ---------- Confirm dialog ---------- */
export function ConfirmDialog({
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
}: {
  title: string;
  message: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal
      onClose={onCancel}
      locked={busy}
      size="sm"
      footer={
        <>
          <button className="btn btn-ghost" onClick={onCancel} disabled={busy}>{cancelLabel}</button>
          <button className={`btn ${danger ? "btn-danger" : "btn-primary"}`} onClick={onConfirm} disabled={busy}>
            {busy ? <Loader2 size={15} className="spin" /> : danger ? <AlertTriangle size={15} /> : <Check size={15} />}
            {confirmLabel}
          </button>
        </>
      }
    >
      <div className="confirm-content">
        {danger && <span className="confirm-icon"><AlertTriangle size={20} /></span>}
        <div>
          <h3>{title}</h3>
          <div className="confirm-message">{message}</div>
        </div>
      </div>
    </Modal>
  );
}

/* ---------- Toggle ---------- */
export function Toggle({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: string; hint?: string; disabled?: boolean }) {
  return (
    <label className={`toggle-row ${disabled ? "is-disabled" : ""}`}>
      {label && (
        <span className="toggle-label">
          <b>{label}</b>
          {hint && <small>{hint}</small>}
        </span>
      )}
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label || "Toggle"}
        disabled={disabled}
        className={`switch ${checked ? "on" : ""}`}
        onClick={() => onChange(!checked)}
      >
        <span />
      </button>
    </label>
  );
}

/* ---------- Spinner ---------- */
export function Spinner({ size = 18, label }: { size?: number; label?: string }) {
  return (
    <span className="spinner-wrap">
      <Loader2 size={size} className="spin" />
      {label && <span>{label}</span>}
    </span>
  );
}

/* ---------- Segmented control ---------- */
export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  className = "",
}: {
  value: T;
  options: { value: T; label: React.ReactNode; title?: string; disabled?: boolean }[];
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div className={`segmented ${className}`} role="group">
      {options.map((opt) => (
        <button
          key={String(opt.value)}
          type="button"
          title={opt.title}
          disabled={opt.disabled}
          className={value === opt.value ? "active" : ""}
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

/* ---------- Status badge ---------- */
export function StatusBadge({ status }: { status: string }) {
  const label =
    status === "trialing" ? "Trial" : status === "canceling" ? "Canceling" : status === "suspended" ? "Suspended" : status === "active" ? "Active" : status === "superadmin" ? "Super admin" : status;
  return <span className={`status-badge status-${status}`}>{label}</span>;
}
