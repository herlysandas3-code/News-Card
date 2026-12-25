import type { AuthContext, ExportConfig, ExportFormat, LogoEffect, Plan, ProjectSettings, Quality, TimeInfo } from "../types";

export function cloneSettings(s: ProjectSettings): ProjectSettings {
  const copy = JSON.parse(JSON.stringify(s)) as ProjectSettings;
  if (!copy.ticker) copy.ticker = createBlankSettings().ticker;
  copy.ticker.showClock = Boolean(copy.ticker.showClock);
  if (copy.ticker.clockSide !== "right") copy.ticker.clockSide = "left";
  if (!copy.ticker2) copy.ticker2 = createBlankSettings().ticker2;
  copy.ticker2.position = copy.ticker.position;
  return copy;
}

export function createBlankSettings(channelName = "Metro News 24"): ProjectSettings {
  return {
    version: 1,
    video: { url: null, name: "", duration: 0, trimStart: 0, trimEnd: 20, volume: 80, fit: "cover" },
    channel: {
      name: channelName,
      logoUrl: null,
      effect: "cube",
      position: "top-left",
      size: 100,
      accent: "#ff4d3d",
      bg: "#101a2e",
      showName: false,
    },
    ticker: {
      enabled: true,
      text: "BREAKING: Add your top story here  •  Weather, traffic and market updates  •  Stay with us for live coverage",
      label: "BREAKING",
      showLabel: true,
      speed: 2,
      direction: "left",
      position: "bottom",
      bgColor: "#0a111d",
      textColor: "#ffffff",
      accent: "#ff4d3d",
      fontSize: 31,
      showClock: true,
      clockSide: "left",
    },
    ticker2: {
      enabled: true,
      text: "SECOND TICKER: Add another headline strip here",
      label: "UPDATE",
      showLabel: true,
      speed: 2,
      direction: "left",
      position: "bottom",
      bgColor: "#111827",
      textColor: "#ffffff",
      accent: "#3b82f6",
      fontSize: 28,
    },
    lowerThird: {
      enabled: true,
      title: "Your Name",
      subtitle: "Reporter · Live from the newsroom",
      bgColor: "#0a111d",
      accentColor: "#ff4d3d",
      textColor: "#ffffff",
      position: "left",
      start: 2,
      duration: 6,
    },
    intro: { enabled: false, url: null, name: "", duration: 0, trimStart: 0, trimEnd: 0, volume: 80, fit: "cover" },
    outro: { enabled: false, url: null, name: "", duration: 0, trimStart: 0, trimEnd: 0, volume: 80, fit: "cover" },
    adGif: {
      enabled: false,
      url: null,
      name: "",
      position: "top-right",
      width: 22,
      start: 2,
      duration: 8,
      opacity: 92,
    },
    clock: {
      enabled: true,
      format: "24h",
      showDate: true,
      showSeconds: true,
      position: "bottom-right",
      textColor: "#ffffff",
      bgColor: "#0a111d",
      useIpTime: true,
      timezone: "UTC",
    },
  };
}

export interface TimelineInfo {
  introDur: number;
  videoDur: number;
  outroDur: number;
  total: number;
  trimStart: number;
  trimEnd: number;
}

export function timelineFor(settings: ProjectSettings): TimelineInfo {
  const introDur = settings.intro.enabled && settings.intro.url ? Math.max(0.5, (settings.intro.trimEnd > settings.intro.trimStart ? settings.intro.trimEnd - settings.intro.trimStart : settings.intro.duration) || 0) : 0;
  const outroDur = settings.outro.enabled && settings.outro.url ? Math.max(0.5, (settings.outro.trimEnd > settings.outro.trimStart ? settings.outro.trimEnd - settings.outro.trimStart : settings.outro.duration) || 0) : 0;
  const v = settings.video;
  let trimStart = Math.max(0, v.trimStart);
  let videoDur = 12;
  if (v.url) {
    const knownDuration = v.duration > 0 ? v.duration : Math.max(0.5, v.trimEnd);
    trimStart = Math.min(trimStart, Math.max(0, knownDuration - 0.5));
    const available = Math.max(0.5, knownDuration - trimStart);
    videoDur = Math.max(0.5, Math.min(v.trimEnd - trimStart, available));
  }
  videoDur = Math.round(videoDur * 100) / 100;
  return {
    introDur,
    videoDur,
    outroDur,
    trimStart,
    trimEnd: trimStart + videoDur,
    total: Math.round((introDur + videoDur + outroDur) * 100) / 100,
  };
}

export function effectiveTimezone(settings: ProjectSettings, timeInfo: TimeInfo | null) {
  if (settings.clock.useIpTime) return timeInfo?.timezone || settings.clock.timezone || browserTimeZone();
  return settings.clock.timezone || browserTimeZone();
}

export function browserTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function withEffectiveTimezone(settings: ProjectSettings, timeInfo: TimeInfo | null): ProjectSettings {
  const copy = cloneSettings(settings);
  if (copy.clock.useIpTime) copy.clock.timezone = effectiveTimezone(settings, timeInfo);
  return copy;
}

export function formatClock(epochMs: number, timezone: string, format: "12h" | "24h", showSeconds: boolean) {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: timezone || "UTC",
      hour: "2-digit",
      minute: "2-digit",
      ...(showSeconds ? { second: "2-digit" } : {}),
      hour12: format === "12h",
    }).format(new Date(epochMs));
  } catch {
    return new Date(epochMs).toISOString().slice(11, showSeconds ? 19 : 16);
  }
}

export function formatClockDate(epochMs: number, timezone: string) {
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: timezone || "UTC", weekday: "short", month: "short", day: "2-digit", year: "numeric" })
      .format(new Date(epochMs))
      .replace(/,/g, "")
      .replace(/\s+/g, " ")
      .toUpperCase();
  } catch {
    return new Date(epochMs).toISOString().slice(0, 10);
  }
}

export function durationLabel(seconds: number) {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m >= 60) {
    const h = Math.floor(m / 60);
    return `${h}:${String(m % 60).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }
  return `${m}:${String(r).padStart(2, "0")}`;
}

export function preciseDuration(seconds: number) {
  return `${Math.max(0, seconds).toFixed(1)}s`;
}

export function bytesLabel(bytes: number) {
  if (!bytes) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function fmtDate(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function fmtDateTime(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export function relativeTime(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso).getTime();
  if (Number.isNaN(d)) return "—";
  const diff = Date.now() - d;
  const mins = Math.round(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  if (days < 30) return `${Math.round(days / 7)}w ago`;
  return fmtDate(iso);
}

export function money(value: number) {
  if (!Number.isFinite(value)) return "$0";
  return `$${value.toLocaleString("en-US", { minimumFractionDigits: value % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 })}`;
}

export function initials(name: string) {
  const words = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

export const formatsMeta: { id: ExportFormat; name: string; ext: string; note: string; tag: string }[] = [
  { id: "mp4", name: "MP4", ext: ".mp4", note: "H.264 + AAC", tag: "Most compatible" },
  { id: "mkv", name: "MKV", ext: ".mkv", note: "H.264 in Matroska", tag: "Flexible container" },
  { id: "avi", name: "AVI", ext: ".avi", note: "MPEG-4 + MP3", tag: "Legacy editors" },
  { id: "mov", name: "MOV", ext: ".mov", note: "H.264 + AAC", tag: "Apple workflow" },
  { id: "webm", name: "WebM", ext: ".webm", note: "VP8 + Opus", tag: "Web & HTML5" },
  { id: "gif", name: "GIF", ext: ".gif", note: "Animated, no audio", tag: "Social loops" },
];

export const effectsMeta: { id: LogoEffect; name: string; hint: string }[] = [
  { id: "cube", name: "Cube 3D", hint: "Rounded cube with depth and motion" },
  { id: "rounded", name: "Rounded", hint: "Clean rounded tile" },
  { id: "glow", name: "Neon glow", hint: "Soft pulsing halo" },
  { id: "pulse", name: "Pulse ring", hint: "Accent ring with bounce" },
  { id: "orbit", name: "Orbit", hint: "Circular badge with spinning ring" },
  { id: "none", name: "Plain", hint: "Minimal tile, no effect" },
];

export const resolutionPresets: { id: string; label: string; width: number; height: number; note?: string }[] = [
  { id: "720p", label: "HD 720p", width: 1280, height: 720 },
  { id: "1080p", label: "Full HD 1080p", width: 1920, height: 1080 },
  { id: "qhd", label: "QHD 1440p", width: 2560, height: 1440, note: "Network" },
  { id: "4k", label: "4K UHD 2160p", width: 3840, height: 2160, note: "Network" },
  { id: "vertical", label: "Vertical 1080×1920", width: 1080, height: 1920 },
  { id: "square", label: "Square 1080×1080", width: 1080, height: 1080 },
  { id: "story", label: "Portrait 1080×1350", width: 1080, height: 1350 },
];

export const aspectPresets: { id: string; label: string; width: number; height: number }[] = [
  { id: "16:9", label: "16:9", width: 1920, height: 1080 },
  { id: "9:16", label: "9:16", width: 1080, height: 1920 },
  { id: "1:1", label: "1:1", width: 1080, height: 1080 },
  { id: "4:5", label: "4:5", width: 1080, height: 1350 },
  { id: "4:3", label: "4:3", width: 1440, height: 1080 },
];

export const speedLabels: Record<number, string> = { 1: "Slow", 2: "Steady", 3: "Brisk", 4: "Fast", 5: "Rapid" };

export const timezones = [
  "UTC",
  "Asia/Dhaka",
  "Asia/Kolkata",
  "Asia/Karachi",
  "Asia/Dubai",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Asia/Shanghai",
  "Europe/London",
  "Europe/Paris",
  "Europe/Berlin",
  "Africa/Lagos",
  "Africa/Johannesburg",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Toronto",
  "America/Sao_Paulo",
  "Australia/Sydney",
  "Pacific/Auckland",
];

export const allTimezones: string[] = (() => {
  const base = new Set(timezones);
  try {
    const supported = (Intl as any).supportedValuesOf?.("timeZone") as string[] | undefined;
    if (supported) for (const tz of supported) base.add(tz);
  } catch {}
  return Array.from(base);
})();

export function estimateSizeMb(config: ExportConfig, duration: number) {
  const q = config.quality === "draft" ? 0.62 : config.quality === "high" ? 1.75 : 1;
  const mbps: Record<ExportFormat, number> = { mp4: 4.2, mkv: 4.2, mov: 4.4, avi: 5.5, webm: 2.8, gif: 1.5 };
  const pixels = (config.width * config.height) / (1920 * 1080);
  const scale = Math.pow(Math.max(0.25, pixels), 0.55);
  const mb = ((mbps[config.format] * q * scale) / 8) * duration;
  return Math.max(0.2, mb);
}

export function sizeLimit(plan: Plan | null, setting: "projects" | "exports" | "members") {
  if (!plan) return -1;
  if (setting === "projects") return plan.maxProjects;
  if (setting === "exports") return plan.maxExports;
  return plan.maxMembers;
}

export function usageLabel(used: number, limit: number) {
  if (limit === -1) return `${used} · Unlimited`;
  return `${used} / ${limit}`;
}

export function limitPercent(used: number, limit: number) {
  if (limit === -1) return 8;
  return Math.min(100, Math.round((used / Math.max(1, limit)) * 100));
}

export function tenantStatusLabel(ctx: Pick<AuthContext, "status" | "tenant"> | { status: string }) {
  switch (ctx.status) {
    case "trialing":
      return "Trial";
    case "canceling":
      return "Canceling";
    case "suspended":
      return "Suspended";
    case "superadmin":
      return "Super admin";
    default:
      return "Active";
  }
}

export function estimatedTickerLabelColor(hex: string) {
  const h = hex.replace("#", "");
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b > 155 ? "#08101c" : "#ffffff";
}

export function hexToRgbString(hex: string, alpha: number) {
  const h = hex.replace("#", "");
  if (h.length !== 6) return `rgba(0,0,0,${alpha})`;
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

export function lowerThirdRatio(width: number, height: number) {
  const ar = width / height;
  if (ar < 1.1) return 0.86;
  if (ar < 1.5) return 0.76;
  return 0.6;
}
