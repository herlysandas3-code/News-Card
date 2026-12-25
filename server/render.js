import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn, spawnSync } from "node:child_process";
import { FONT_DIR, UPLOAD_DIR } from "./db.js";

const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const FFPROBE = process.env.FFPROBE_PATH || "ffprobe";

// sharp uses fontconfig to render SVG text. Point fontconfig at the bundled fonts.
const FONT_CONF = path.join(os.tmpdir(), "newsforge-fonts.conf");
const FONT_CACHE = path.join(os.tmpdir(), "newsforge-fontcache");
try {
  fs.mkdirSync(FONT_CACHE, { recursive: true });
  fs.writeFileSync(
    FONT_CONF,
    `<?xml version="1.0"?>\n<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">\n<fontconfig><dir>${FONT_DIR}</dir><cachedir>${FONT_CACHE}</cachedir></fontconfig>\n`
  );
  process.env.FONTCONFIG_FILE = FONT_CONF;
} catch {
  /* fontconfig will fall back to system fonts */
}
const sharp = (await import("sharp")).default;

export const FORMATS = ["mp4", "mkv", "avi", "mov", "webm", "gif"];
export const QUALITIES = ["draft", "standard", "high"];
const FFMPEG_ENV = { ...process.env, FONTCONFIG_FILE: FONT_CONF };

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const round2 = (n) => Math.round(n * 100) / 100;

function hexColor(value, fallback) {
  return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value) ? value.toLowerCase() : fallback;
}

function str(value, fallback, max = 200) {
  if (typeof value !== "string") return fallback;
  const v = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").slice(0, max);
  return v;
}

function num(value, fallback, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return clamp(n, min, max);
}

function bool(value, fallback) {
  return typeof value === "boolean" ? value : fallback;
}

function hexToRgb(hex) {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function rgbToHex(r, g, b) {
  return `#${[r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0")).join("")}`;
}

function mix(hexA, hexB, t) {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  return rgbToHex(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
}

function rgba(hex, alpha) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}

function brightness(hex) {
  const [r, g, b] = hexToRgb(hex);
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function esc(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function escapeFilterPath(p) {
  return String(p).replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'");
}

function hexToAss(hex, alpha = "00") {
  const [r, g, b] = hexToRgb(hex);
  const h = (v) => v.toString(16).padStart(2, "0").toUpperCase();
  return `&H${alpha}${h(b)}${h(g)}${h(r)}`;
}

function assTime(seconds) {
  const t = Math.max(0, seconds);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = Math.floor(t % 60);
  const cs = Math.floor((t - Math.floor(t)) * 100);
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

/* ------------------------------------------------------------------ */
/* Text measuring + wrapping                                           */
/* ------------------------------------------------------------------ */

const NARROW = new Set(["i", "l", "j", "I", "!", ".", ",", ":", ";", "'", "|", "1", "f", "t", "(", ")", "[", "]"]);
const WIDE = new Set(["m", "w", "M", "W", "@"]);

function charWidth(ch, size, weight, family) {
  if (ch === " ") return size * 0.27;
  const upper = ch >= "A" && ch <= "Z";
  const digit = ch >= "0" && ch <= "9";
  let f;
  if (family === "condensed") f = upper || digit ? 0.49 : 0.41;
  else if (family === "mono") f = 0.6;
  else f = upper ? 0.64 : 0.52;
  if (NARROW.has(ch)) f *= 0.55;
  if (WIDE.has(ch)) f *= 1.35;
  if (ch === "·" || ch === "•") f = 0.46;
  if (ch === "—" || ch === "–") f = 0.92;
  if (weight >= 800) f *= 1.04;
  else if (weight <= 500) f *= 0.96;
  return f * size;
}

function measure(text, size, weight = 700, family = "Barlow") {
  let w = 0;
  for (const ch of String(text)) w += charWidth(ch, size, weight, family);
  return w;
}

function wrapRaw(text, maxWidth, size, weight = 700, family = "Barlow") {
  const paragraphs = String(text || "").replace(/\r/g, "").split("\n");
  const out = [];
  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (!words.length) {
      out.push("");
      continue;
    }
    let line = "";
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (measure(candidate, size, weight, family) <= maxWidth || !line) line = candidate;
      else {
        out.push(line);
        line = word;
      }
    }
    if (line) out.push(line);
  }
  // Break any single line that is still wider than maxWidth.
  const broken = [];
  for (const line of out) {
    if (measure(line, size, weight, family) <= maxWidth) {
      broken.push(line);
      continue;
    }
    let chunk = "";
    for (const ch of line) {
      if (chunk && measure(chunk + ch, size, weight, family) > maxWidth) {
        broken.push(chunk);
        chunk = ch;
      } else chunk += ch;
    }
    if (chunk) broken.push(chunk);
  }
  return broken.length ? broken : [""];
}

function clampLines(lines, maxLines, maxWidth, size, weight, family) {
  if (lines.length <= maxLines) return lines;
  const cut = lines.slice(0, maxLines);
  let last = cut[maxLines - 1];
  while (last.length > 1 && measure(`${last}…`, size, weight, family) > maxWidth) last = last.slice(0, -1);
  cut[maxLines - 1] = `${last.replace(/[\s.,;:·\-]+$/g, "")}…`;
  return cut;
}

function fitLines(text, maxWidth, startSize, minSize, maxLines, weight = 800, family = "Barlow") {
  let size = startSize;
  for (let i = 0; i < 24; i++) {
    const lines = wrapRaw(text || " ", maxWidth, size, weight, family);
    if (lines.length <= maxLines) return { size: Math.round(size), lines };
    if (size <= minSize) return { size: Math.round(size), lines: clampLines(lines, maxLines, maxWidth, size, weight, family) };
    size = Math.max(minSize, size * 0.93);
  }
  const finalSize = Math.round(minSize);
  return { size: finalSize, lines: clampLines(wrapRaw(text || " ", maxWidth, finalSize, weight, family), maxLines, maxWidth, finalSize, weight, family) };
}

function monogram(name) {
  const words = String(name || "News")
    .split(/\s+/)
    .filter((w) => /[a-zA-Z0-9]/.test(w));
  if (!words.length) return "N";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

/* ------------------------------------------------------------------ */
/* Settings normalization                                              */
/* ------------------------------------------------------------------ */

export const DEFAULT_SETTINGS = {
  video: { url: null, name: "", trimStart: 0, trimEnd: 20, volume: 80, fit: "cover" },
     channel: { name: "Metro News 24", logoUrl: null, effect: "cube", position: "top-left", size: 100, accent: "#ff4d3d", bg: "#101a2e", showName: false },
  ticker: {
    enabled: true,
    text: "BREAKING: Add your headline here  •  Stay with us for live updates",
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
    title: "Maya Chen",
    subtitle: "Senior Correspondent · Live from the newsroom",
    bgColor: "#0a111d",
    accentColor: "#ff4d3d",
    textColor: "#ffffff",
    position: "left",
    start: 2.5,
    duration: 6,
  },
  intro: { enabled: false, url: null, name: "", duration: 0, trimStart: 0, trimEnd: 0, volume: 80, fit: "cover" },
  outro: { enabled: false, url: null, name: "", duration: 0, trimStart: 0, trimEnd: 0, volume: 80, fit: "cover" },
  adGif: { enabled: false, url: null, name: "", position: "top-right", width: 22, start: 2, duration: 8, opacity: 92 },
  clock: { enabled: true, format: "24h", showDate: true, showSeconds: true, position: "bottom-right", textColor: "#ffffff", bgColor: "#0a111d", useIpTime: true, timezone: "UTC" },
};

export function normalizeSettings(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  const d = DEFAULT_SETTINGS;
  const v = s.video || {};
  const c = s.channel || {};
  const t = s.ticker || {};
  const t2 = s.ticker2 || {};
  const lt = s.lowerThird || {};
  const i = s.intro || {};
  const o = s.outro || {};
  const a = s.adGif || {};
  const cl = s.clock || {};

  const trimStart = num(v.trimStart, 0, 0, 86400);
  const trimEndRaw = num(v.trimEnd, trimStart + 20, 0, 86400);
  const trimEnd = Math.max(trimStart + 0.5, trimEndRaw);

  return {
    video: {
      url: typeof v.url === "string" && v.url.startsWith("/uploads/") ? v.url : null,
      name: str(v.name, "", 160),
      trimStart: round2(trimStart),
      trimEnd: round2(trimEnd),
      volume: Math.round(num(v.volume, 80, 0, 100)),
      fit: v.fit === "contain" ? "contain" : "cover",
    },
    channel: {
      name: str(c.name, d.channel.name, 40).trim() || d.channel.name,
      logoUrl: typeof c.logoUrl === "string" && c.logoUrl.startsWith("/uploads/") ? c.logoUrl : null,
      effect: ["cube", "rounded", "glow", "pulse", "orbit", "none"].includes(c.effect) ? c.effect : "cube",
      position: ["top-left", "top-right", "bottom-left", "bottom-right"].includes(c.position) ? c.position : "top-left",
      size: Math.round(num(c.size, 100, 60, 160)),
      accent: hexColor(c.accent, d.channel.accent),
      bg: hexColor(c.bg, d.channel.bg),
             showName: bool(c.showName, false),
    },
    ticker: {
      enabled: bool(t.enabled, true),
      text: str(t.text, d.ticker.text, 320),
      label: str(t.label, d.ticker.label, 16).trim(),
      showLabel: bool(t.showLabel, true),
      speed: Math.round(num(t.speed, 2, 1, 5)),
      direction: t.direction === "right" ? "right" : "left",
      position: t.position === "top" ? "top" : "bottom",
      bgColor: hexColor(t.bgColor, d.ticker.bgColor),
      textColor: hexColor(t.textColor, d.ticker.textColor),
      accent: hexColor(t.accent, d.ticker.accent),
      fontSize: Math.round(num(t.fontSize, 31, 20, 64)),
      showClock: bool(t.showClock, true),
      clockSide: t.clockSide === "right" ? "right" : "left",
    },
    ticker2: {
      enabled: bool(t2.enabled, true),
      text: str(t2.text, d.ticker2.text, 320),
      label: str(t2.label, d.ticker2.label, 16).trim(),
      showLabel: bool(t2.showLabel, true),
      speed: Math.round(num(t2.speed, 2, 1, 5)),
      direction: t2.direction === "right" ? "right" : "left",
      position: t.position === "top" ? "top" : "bottom",
      bgColor: hexColor(t2.bgColor, d.ticker2.bgColor),
      textColor: hexColor(t2.textColor, d.ticker2.textColor),
      accent: hexColor(t2.accent, d.ticker2.accent),
      fontSize: Math.round(num(t2.fontSize, 28, 20, 64)),
    },
    lowerThird: {
      enabled: bool(lt.enabled, true),
      title: str(lt.title, d.lowerThird.title, 70),
      subtitle: str(lt.subtitle, d.lowerThird.subtitle, 130),
      bgColor: hexColor(lt.bgColor, d.lowerThird.bgColor),
      accentColor: hexColor(lt.accentColor, d.lowerThird.accentColor),
      textColor: hexColor(lt.textColor, d.lowerThird.textColor),
      position: lt.position === "right" ? "right" : "left",
      start: round2(num(lt.start, 2.5, 0, 3600)),
      duration: round2(num(lt.duration, 6, 0.5, 120)),
    },
    intro: {
      enabled: bool(i.enabled, false),
      url: typeof i.url === "string" && i.url.startsWith("/uploads/") ? i.url : null,
      name: str(i.name, "", 160),
      duration: round2(num(i.duration, 0, 0, 86400)),
      trimStart: round2(num(i.trimStart, 0, 0, 86400)),
      trimEnd: round2(num(i.trimEnd, 0, 0, 86400)),
      volume: Math.round(num(i.volume, 80, 0, 100)),
      fit: i.fit === "contain" ? "contain" : "cover",
    },
    outro: {
      enabled: bool(o.enabled, false),
      url: typeof o.url === "string" && o.url.startsWith("/uploads/") ? o.url : null,
      name: str(o.name, "", 160),
      duration: round2(num(o.duration, 0, 0, 86400)),
      trimStart: round2(num(o.trimStart, 0, 0, 86400)),
      trimEnd: round2(num(o.trimEnd, 0, 0, 86400)),
      volume: Math.round(num(o.volume, 80, 0, 100)),
      fit: o.fit === "contain" ? "contain" : "cover",
    },
    adGif: {
      enabled: bool(a.enabled, false),
      url: typeof a.url === "string" && a.url.startsWith("/uploads/") ? a.url : null,
      name: str(a.name, "", 160),
      position: ["top-right", "top-left", "bottom-right", "bottom-left", "center"].includes(a.position) ? a.position : "top-right",
      width: Math.round(num(a.width, 22, 6, 60)),
      start: round2(num(a.start, 2, 0, 3600)),
      duration: round2(num(a.duration, 8, 0.5, 600)),
      opacity: Math.round(num(a.opacity, 92, 10, 100)),
    },
    clock: {
      enabled: bool(cl.enabled, true),
      format: cl.format === "12h" ? "12h" : "24h",
      showDate: bool(cl.showDate, true),
      showSeconds: bool(cl.showSeconds, true),
      position: ["top-right", "top-left", "bottom-right", "bottom-left"].includes(cl.position) ? cl.position : "bottom-right",
      textColor: hexColor(cl.textColor, d.clock.textColor),
      bgColor: hexColor(cl.bgColor, d.clock.bgColor),
      useIpTime: bool(cl.useIpTime, true),
      timezone: str(cl.timezone, "UTC", 80) || "UTC",
    },
  };
}

/* ------------------------------------------------------------------ */
/* SVG + sharp image generation                                        */
/* ------------------------------------------------------------------ */

function svgText(x, y, text, { size, weight = 700, fill = "#ffffff", family = "Barlow", anchor = "start", spacing = 0, opacity = 1, stroke = "", strokeWidth = 0, extra = "" }) {
  return `<text x="${round2(x)}" y="${round2(y)}" font-family="${family}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}"${spacing ? ` letter-spacing="${spacing}"` : ""}${opacity < 1 ? ` opacity="${opacity}"` : ""}${stroke ? ` stroke="${stroke}" stroke-width="${strokeWidth}" paint-order="stroke" stroke-linejoin="round"` : ""} ${extra}>${esc(text)}</text>`;
}

async function svgToPng(svg) {
  return sharp(Buffer.from(svg, "utf8")).png().toBuffer();
}

async function makeIntroCard(cfg, W, H, variant = "intro") {
  const accent = cfg.accent;
  const accentDark = mix(accent, "#000000", 0.45);
  const accentLight = mix(accent, "#ffffff", 0.25);
  const bg = cfg.bgColor;
  const text = cfg.textColor;
  const padX = Math.round(W * 0.075);
  const maxW = W - padX * 2;
  const kickerSize = Math.max(15, Math.round(W * 0.0165));
  const kicker = String(cfg.kicker || (variant === "intro" ? "SPECIAL REPORT" : "THANKS FOR WATCHING")).toUpperCase();
  const titleFit = fitLines(cfg.title || " ", maxW, Math.round(W * 0.086), Math.round(W * 0.046), 3, 800, "Barlow");
  const titleSize = titleFit.size;
  const titleLines = titleFit.lines;
  const titleLH = titleSize * 0.98;
  const subSize = Math.max(14, Math.round(W * 0.0255));
  const subMaxW = maxW * 0.84;
  const subLines = clampLines(wrapRaw(cfg.subtitle || "", subMaxW, subSize, 500, "Barlow"), 3, subMaxW, subSize, 500, "Barlow");
  const subLH = subSize * 1.34;
  const gap1 = Math.round(W * 0.022);
  const gap2 = Math.round(W * 0.02);
  const gap3 = Math.round(W * 0.022);
  const ruleH = Math.max(3, Math.round(W * 0.0035));
  const kickerBlock = Math.round(kickerSize * 1.35);
  const titleBlock = titleLines.length * titleLH;
  const subBlock = cfg.subtitle ? subLines.length * subLH : 0;
  const blockH = kickerBlock + gap1 + titleBlock + gap2 + ruleH + gap3 + subBlock;
  let y = Math.round((H - blockH) / 2);
  const x = padX;

  const parts = [];
  parts.push(svgText(x, y + kickerSize * 0.95, kicker, { size: kickerSize, weight: 700, fill: accent, family: "Barlow Condensed", spacing: Math.round(kickerSize * 0.11) }));
  y += kickerBlock + gap1;
  for (const line of titleLines) {
    parts.push(svgText(x, y + titleSize * 0.86, line, { size: titleSize, weight: 800, fill: text, family: "Barlow", stroke: mix(bg, "#000000", 0.5), strokeWidth: Math.max(1, titleSize * 0.018) }));
    y += titleLH;
  }
  y += gap2;
  parts.push(`<rect x="${x}" y="${round2(y)}" width="${Math.round(W * 0.135)}" height="${ruleH}" rx="${ruleH / 2}" fill="${accent}"/>`);
  y += ruleH + gap3;
  for (const line of subLines) {
    parts.push(svgText(x, y + subSize * 0.86, line, { size: subSize, weight: 500, fill: text, family: "Barlow", opacity: 0.84 }));
    y += subLH;
  }

  // Decorative geometry
  const dotStep = Math.max(18, Math.round(W * 0.026));
  const ringR = Math.round(Math.min(W, H) * 0.33);
  const ringCx = Math.round(W * 0.86);
  const ringCy = Math.round(H * 0.3);
  const pill = variant === "intro" ? "ON AIR" : "FOLLOW US";
  const pillSize = Math.max(12, Math.round(W * 0.0125));
  const pillW = Math.round(measure(pill, pillSize, 700, "Barlow Condensed") + pillSize * 2.5);
  const pillH = Math.round(pillSize * 2);
  const pillX = W - padX - pillW;
  const pillY = Math.round(H * 0.065);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${mix(bg, accent, 0.16)}"/>
      <stop offset="0.48" stop-color="${bg}"/>
      <stop offset="1" stop-color="${mix(bg, "#000000", 0.42)}"/>
    </linearGradient>
    <radialGradient id="orb" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="${accent}" stop-opacity="0.55"/>
      <stop offset="0.55" stop-color="${accent}" stop-opacity="0.16"/>
      <stop offset="1" stop-color="${accent}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="slash" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${accentLight}"/>
      <stop offset="0.5" stop-color="${accent}"/>
      <stop offset="1" stop-color="${accentDark}"/>
    </linearGradient>
    <linearGradient id="beam" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="${accent}" stop-opacity="0"/>
      <stop offset="0.5" stop-color="${accent}" stop-opacity="0.55"/>
      <stop offset="1" stop-color="${accent}" stop-opacity="0"/>
    </linearGradient>
    <pattern id="dots" width="${dotStep}" height="${dotStep}" patternUnits="userSpaceOnUse">
      <circle cx="${dotStep / 2}" cy="${dotStep / 2}" r="${Math.max(1.1, dotStep * 0.045)}" fill="${text}" opacity="0.2"/>
    </pattern>
    <pattern id="lines" width="${Math.round(W * 0.05)}" height="${Math.round(H * 0.018)}" patternUnits="userSpaceOnUse">
      <rect width="${Math.round(W * 0.025)}" height="1" fill="${text}" opacity="0.055"/>
    </pattern>
    <clipPath id="frame"><rect width="${W}" height="${H}"/></clipPath>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#bg)"/>
  <rect width="${W}" height="${H}" fill="url(#dots)" opacity="0.55"/>
  <rect width="${W}" height="${H}" fill="url(#lines)"/>
  <circle cx="${ringCx}" cy="${ringCy}" r="${ringR}" fill="url(#orb)"/>
  <circle cx="${ringCx}" cy="${ringCy}" r="${Math.round(ringR * 0.62)}" fill="none" stroke="${text}" stroke-opacity="0.10" stroke-width="${Math.max(1, W * 0.0012)}"/>
  <circle cx="${ringCx}" cy="${ringCy}" r="${Math.round(ringR * 0.4)}" fill="none" stroke="${accent}" stroke-opacity="0.32" stroke-width="${Math.max(2, W * 0.0018)}"/>
  <g clip-path="url(#frame)">
    <polygon points="${W * 0.7},${-H * 0.05} ${W * 0.795},${-H * 0.05} ${W * 0.59},${H * 1.08} ${W * 0.495},${H * 1.08}" fill="url(#slash)" opacity="0.92"/>
    <polygon points="${W * 0.83},${-H * 0.05} ${W * 0.865},${-H * 0.05} ${W * 0.66},${H * 1.08} ${W * 0.625},${H * 1.08}" fill="${text}" opacity="0.12"/>
    <polygon points="${-W * 0.02},${H * 0.86} ${W * 0.38},${H * 1.08} ${-W * 0.02},${H * 1.08}" fill="${accentDark}" opacity="0.6"/>
    <rect x="-10%" y="${H - Math.round(H * 0.07)}" width="120%" height="${Math.round(H * 0.012)}" fill="url(#beam)" opacity="0.7"/>
  </g>
  <rect x="${Math.round(W * 0.026)}" y="${Math.round(H * 0.06)}" width="${Math.max(3, Math.round(W * 0.0045))}" height="${H - Math.round(H * 0.12)}" fill="${accent}" opacity="0.85"/>
  <g>
    <rect x="${pillX}" y="${pillY}" width="${pillW}" height="${pillH}" rx="${pillH / 2}" fill="${rgba("#000000", 0.3)}" stroke="${rgba(text, 0.35)}" stroke-width="${Math.max(1, W * 0.001)}"/>
    <circle cx="${pillX + pillSize * 0.95}" cy="${pillY + pillH / 2}" r="${pillSize * 0.27}" fill="${accent}"/>
    ${svgText(pillX + pillSize * 1.55, pillY + pillH / 2 + pillSize * 0.34, pill, { size: pillSize, weight: 700, fill: mix(text, "#ffffff", 0.5), family: "Barlow Condensed", spacing: pillSize * 0.1 })}
  </g>
  ${parts.join("\n  ")}
</svg>`;
  return { buffer: await svgToPng(svg), width: W, height: H };
}

async function makeStudioBackground(W, H) {
  const accent = "#ff4d3d";
  const steps = 16;
  let bars = "";
  for (let i = 0; i < steps; i++) {
    const h = (0.06 + 0.3 * Math.abs(Math.sin(i * 1.7 + 0.4))) * H;
    const x = (W / steps) * i + W * 0.012;
    const w = (W / steps) * 0.45;
    bars += `<rect x="${round2(x)}" y="${round2(H - h)}" width="${round2(w)}" height="${round2(h)}" fill="${rgba("#7fa2ff", 0.05 + (i % 3) * 0.025)}" rx="${round2(W * 0.004)}"/>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#070c17"/><stop offset="0.55" stop-color="#0d172a"/><stop offset="1" stop-color="#17243d"/>
      </linearGradient>
      <radialGradient id="warm" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#ff5a42" stop-opacity="0.6"/><stop offset="1" stop-color="#ff5a42" stop-opacity="0"/></radialGradient>
      <radialGradient id="cool" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#3b82f6" stop-opacity="0.5"/><stop offset="1" stop-color="#3b82f6" stop-opacity="0"/></radialGradient>
      <pattern id="grid" width="${round2(W * 0.03)}" height="${round2(W * 0.03)}" patternUnits="userSpaceOnUse"><path d="M ${W * 0.03} 0 L 0 0 0 ${W * 0.03}" fill="none" stroke="#ffffff" stroke-opacity="0.055" stroke-width="1"/></pattern>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#bg)"/>
    <rect width="${W}" height="${H}" fill="url(#grid)"/>
    <circle cx="${W * 0.82}" cy="${H * 0.28}" r="${W * 0.38}" fill="url(#warm)"/>
    <circle cx="${W * 0.12}" cy="${H * 0.92}" r="${W * 0.42}" fill="url(#cool)"/>
    <polygon points="${W * 0.64},0 ${W * 0.74},0 ${W * 0.42},${H} ${W * 0.32},${H}" fill="#ffffff" opacity="0.035"/>
    <polygon points="${W * 0.8},0 ${W * 0.83},0 ${W * 0.52},${H} ${W * 0.49},${H}" fill="${accent}" opacity="0.22"/>
    ${bars}
    <rect x="0" y="${H - 2}" width="${W}" height="2" fill="${accent}" opacity="0.6"/>
  </svg>`;
  return { buffer: await svgToPng(svg), width: W, height: H };
}

function lowerThirdWidthRatio(W, H) {
  const ar = W / H;
  if (ar < 1.1) return 0.86;
  if (ar < 1.5) return 0.76;
  return 0.6;
}

async function makeLowerThird(cfg, channelName, W, H) {
  const bg = cfg.bgColor;
  const accent = cfg.accentColor;
  const text = cfg.textColor;
  const boxW = Math.round(W * lowerThirdWidthRatio(W, H));
  const accentW = Math.max(5, Math.round(W * 0.007));
  const padL = Math.round(W * 0.03);
  const padR = Math.round(W * 0.03);
  const contentX = accentW + padL;
  const contentW = boxW - contentX - padR;
  const kickerSize = Math.max(11, Math.round(W * 0.0135));
  const kicker = String(channelName || "").toUpperCase();
  const kickerH = kicker ? Math.round(kickerSize * 1.55) : 0;
  const titleFit = fitLines(cfg.title || " ", contentW, Math.round(W * 0.03), Math.round(W * 0.021), 2, 800, "Barlow");
  const titleSize = titleFit.size;
  const titleLines = titleFit.lines;
  const titleLH = titleSize * 1.04;
  const subSize = Math.max(11, Math.round(W * 0.0175));
  const subLines = cfg.subtitle ? clampLines(wrapRaw(cfg.subtitle, contentW, subSize, 500, "Barlow"), 2, contentW, subSize, 500, "Barlow") : [];
  const subLH = subSize * 1.3;
  const padTop = Math.round(W * 0.016);
  const padBottom = Math.round(W * 0.018);
  const gapAfterKicker = kicker ? Math.round(W * 0.006) : 0;
  const gapTitleSub = subLines.length ? Math.round(W * 0.005) : 0;
  const boxH = Math.round(padTop + kickerH + gapAfterKicker + titleLines.length * titleLH + gapTitleSub + subLines.length * subLH + padBottom);
  const radius = Math.round(W * 0.009);
  let cursorY = padTop;

  const textParts = [];
  if (kicker) {
    textParts.push(svgText(contentX, cursorY + kickerSize * 0.95, kicker, { size: kickerSize, weight: 700, fill: accent, family: "Barlow Condensed", spacing: Math.max(1, kickerSize * 0.09) }));
    cursorY += kickerH + gapAfterKicker;
  }
  for (const line of titleLines) {
    textParts.push(svgText(contentX, cursorY + titleSize * 0.85, line, { size: titleSize, weight: 800, fill: text, family: "Barlow" }));
    cursorY += titleLH;
  }
  cursorY += gapTitleSub;
  for (const line of subLines) {
    textParts.push(svgText(contentX, cursorY + subSize * 0.86, line, { size: subSize, weight: 500, fill: text, family: "Barlow", opacity: 0.8 }));
    cursorY += subLH;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${boxW}" height="${boxH}" viewBox="0 0 ${boxW} ${boxH}">
    <defs>
      <linearGradient id="box" x1="0" y1="0" x2="1" y2="0.6">
        <stop offset="0" stop-color="${mix(bg, "#000000", 0.2)}" stop-opacity="0.96"/>
        <stop offset="1" stop-color="${mix(bg, "#ffffff", 0.08)}" stop-opacity="0.9"/>
      </linearGradient>
      <linearGradient id="accent" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${mix(accent, "#ffffff", 0.3)}"/>
        <stop offset="1" stop-color="${mix(accent, "#000000", 0.2)}"/>
      </linearGradient>
      <clipPath id="clip"><rect width="${boxW}" height="${boxH}" rx="${radius}"/></clipPath>
    </defs>
    <rect x="1" y="1" width="${boxW - 2}" height="${boxH - 2}" rx="${radius}" fill="url(#box)" stroke="${rgba(text, 0.14)}" stroke-width="1.5"/>
    <g clip-path="url(#clip)">
      <rect x="0" y="0" width="${accentW + radius}" height="${boxH}" fill="url(#accent)"/>
      <polygon points="${boxW - Math.round(W * 0.12)},0 ${boxW},0 ${boxW},${Math.round(W * 0.012)} ${boxW - Math.round(W * 0.1)},${Math.round(W * 0.012)}" fill="${accent}" opacity="0.8"/>
      <rect x="${contentX}" y="${Math.round(boxH - 2)}" width="${Math.round(contentW * 0.35)}" height="2" fill="${accent}" opacity="0.65"/>
    </g>
    ${textParts.join("\n    ")}
  </svg>`;
  return { buffer: await svgToPng(svg), width: boxW, height: boxH };
}

async function makeLogoLockup({ channel, logoPath, W, H }) {
  const side = Math.round(W * 0.092 * (channel.size / 100));
  const effect = channel.effect;
  const accent = channel.accent;
  const bg = channel.bg;
  const pad = effect === "glow" ? Math.round(side * 0.34) : Math.round(side * 0.17);
  const name = (channel.name || "").trim();
  const showName = channel.showName && name;
  const nameStart = Math.round(side * 0.31);
  let nameFit = null;
  let textW = 0;
  if (showName) {
    nameFit = fitLines(name, Math.round(side * 3.5), nameStart, Math.round(nameStart * 0.68), 2, 800, "Barlow");
    textW = Math.max(...nameFit.lines.map((l) => measure(l, nameFit.size, 800, "Barlow")));
  }
  const gap = Math.round(side * 0.22);
  const width = pad + side + (showName ? gap + Math.ceil(textW) : 0) + pad;
  const height = pad * 2 + side;
  const x = pad;
  const y = pad;

  let logo = null;
  if (logoPath && fs.existsSync(logoPath)) {
    try {
      const meta = await sharp(logoPath).metadata();
      const resized = await sharp(logoPath).resize(Math.round(side * 1.2), Math.round(side * 1.2), { fit: "inside", withoutEnlargement: false }).png().toBuffer();
      logo = { mime: "image/png", b64: resized.toString("base64"), alpha: Boolean(meta.hasAlpha) };
    } catch {
      logo = null;
    }
  }

  const plateInset = Math.round(side * 0.135);
  const plateSize = side - plateInset * 2;
  const plateX = x + plateInset;
  const plateY = y + plateInset;
  const plateR = Math.round(side * 0.14);
  const rx = Math.round(side * 0.23);
  const isCircle = effect === "orbit";
  const svgDefs = [];
  const body = [];
  const strokeSoft = rgba("#ffffff", 0.3);

  svgDefs.push(`<linearGradient id="badge" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="${mix(accent, "#ffffff", 0.3)}"/><stop offset="0.48" stop-color="${accent}"/><stop offset="1" stop-color="${mix(accent, "#000000", 0.38)}"/></linearGradient>`);
  svgDefs.push(`<linearGradient id="gloss" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity="0.38"/><stop offset="1" stop-color="#ffffff" stop-opacity="0.02"/></linearGradient>`);
  svgDefs.push(`<linearGradient id="plate" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${mix(bg, "#ffffff", 0.16)}"/><stop offset="1" stop-color="${mix(bg, "#000000", 0.3)}"/></linearGradient>`);
  svgDefs.push(`<filter id="blur" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="${round2(side * 0.065)}"/></filter>`);
  svgDefs.push(`<filter id="blurSoft" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="${round2(side * 0.11)}"/></filter>`);
  svgDefs.push(`<filter id="textShadow" x="-20%" y="-30%" width="140%" height="180%"><feDropShadow dx="0" dy="${round2(side * 0.018)}" stdDeviation="${round2(side * 0.02)}" flood-color="#000000" flood-opacity="0.65"/></filter>`);
  svgDefs.push(`<clipPath id="plateClip"><rect x="${plateX}" y="${plateY}" width="${plateSize}" height="${plateSize}" rx="${isCircle ? plateSize / 2 : plateR}"/></clipPath>`);
  svgDefs.push(`<clipPath id="badgeClip"><rect x="${x}" y="${y}" width="${side}" height="${side}" rx="${isCircle ? side / 2 : rx}"/></clipPath>`);

  const logoPlate = () => {
    if (logo) {
      // Transparent, auto-fitted logo only — no tile/plate behind it.
      return `<image href="data:${logo.mime};base64,${logo.b64}" x="${plateX}" y="${plateY}" width="${plateSize}" height="${plateSize}" preserveAspectRatio="xMidYMid meet" clip-path="url(#plateClip)"/>`;
    }
    return ``;
  };

  // No solid tile behind the logo — only the uploaded logo (transparent, auto-fitted).
  // Keep decorative effect rings/glow.
  if (effect === "cube") {
    body.push(logoPlate());
  } else if (effect === "rounded") {
    body.push(logoPlate());
  } else if (effect === "glow") {
    body.push(`<rect x="${x - side * 0.045}" y="${y - side * 0.045}" width="${side * 1.09}" height="${side * 1.09}" rx="${rx + side * 0.04}" fill="${accent}" opacity="0.55" filter="url(#blurSoft)"/>`);
    body.push(logoPlate());
  } else if (effect === "pulse") {
    const ringInset = side * 0.015;
    body.push(`<rect x="${x + ringInset}" y="${y + ringInset}" width="${side - ringInset * 2}" height="${side - ringInset * 2}" rx="${rx + side * 0.04}" fill="none" stroke="${accent}" stroke-width="${Math.max(2, side * 0.03)}" opacity="0.95"/>`);
    body.push(logoPlate());
  } else if (effect === "orbit") {
    const cx = x + side / 2;
    const cy = y + side / 2;
    const ringR = side * 0.54;
    body.push(`<circle cx="${cx}" cy="${cy}" r="${round2(ringR)}" fill="none" stroke="${accent}" stroke-width="${Math.max(2, side * 0.036)}" stroke-dasharray="${round2(side * 0.14)} ${round2(side * 0.09)}" stroke-linecap="round"/>`);
    body.push(`<circle cx="${cx}" cy="${cy}" r="${round2(side * 0.5)}" fill="${accent}" opacity="0.35" filter="url(#blurSoft)"/>`);
    body.push(logoPlate());
  } else {
    body.push(logoPlate());
  }

  const textParts = [];
  if (showName && nameFit) {
    const lineH = nameFit.size * 1.03;
    const blockH = nameFit.lines.length * lineH;
    let baseY = y + side / 2 - blockH / 2 + nameFit.size * 0.84;
    const tx = x + side + gap;
    for (const line of nameFit.lines) {
      textParts.push(
        svgText(tx, baseY, line, {
          size: nameFit.size,
          weight: 800,
          fill: "#ffffff",
          family: "Barlow",
          stroke: rgba("#050a14", 0.6),
          strokeWidth: Math.max(2, nameFit.size * 0.075),
          extra: `filter="url(#textShadow)"`,
        })
      );
      baseY += lineH;
    }
    textParts.push(`<rect x="${tx}" y="${round2(y + side / 2 + blockH / 2 + nameFit.size * 0.06)}" width="${Math.round(Math.min(textW * 0.34, side * 0.8))}" height="${Math.max(2, Math.round(side * 0.022))}" rx="${Math.round(side * 0.011)}" fill="${accent}"/>`);
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <defs>${svgDefs.join("")}<clipPath id="orbitPlate"><circle cx="${x + side / 2}" cy="${y + side / 2}" r="${side * 0.34}"/></clipPath></defs>
    ${body.join("\n    ")}
    ${textParts.join("\n    ")}
  </svg>`;
  return { buffer: await svgToPng(svg), width, height, pad, side };
}

async function makeTickerAssets(ticker, W) {
  const fs0 = Math.max(13, Math.round(ticker.fontSize * (W / 1920)));
  const barH = Math.round(fs0 * 2.6);
  const bg = ticker.bgColor;
  const accent = ticker.accent;
  const textColor = ticker.textColor;
  const labelText = String(ticker.showLabel ? ticker.label : "").trim().toUpperCase();
  const labelFont = Math.max(11, Math.round(fs0 * 1.05));
  const labelW = labelText ? Math.round(measure(labelText, labelFont, 800, "Barlow Condensed") + fs0 * 1.6) : 0;
  const slant = Math.round(barH * 0.22);
  const lineH = Math.max(3, Math.round(fs0 * 0.1));

  const barSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${barH}" viewBox="0 0 ${W} ${barH}">
    <defs><linearGradient id="bar" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${mix(bg, "#000000", 0.25)}"/><stop offset="1" stop-color="${bg}"/></linearGradient></defs>
    <rect width="${W}" height="${barH}" fill="url(#bar)" opacity="0.95"/>
    <rect x="0" y="0" width="${W}" height="${lineH}" fill="${accent}"/>
    <rect x="0" y="${barH - 1}" width="${W}" height="1" fill="${rgba("#ffffff", 0.12)}"/>
  </svg>`;

  let labelAsset = null;
  if (labelText) {
    const fg = brightness(accent) > 155 ? "#08101c" : "#ffffff";
    const lw = labelW + slant;
    const labelSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${lw}" height="${barH}" viewBox="0 0 ${lw} ${barH}">
      <polygon points="0,0 ${labelW + slant},0 ${labelW},${barH} 0,${barH}" fill="${accent}"/>
      <polygon points="${labelW + slant * 0.55},0 ${labelW + slant},0 ${labelW},${barH} ${labelW - slant * 0.45},${barH}" fill="${rgba("#000000", 0.22)}"/>
      ${svgText(labelW / 2, barH / 2 + labelFont * 0.35, labelText, { size: labelFont, weight: 800, fill: fg, family: "Barlow Condensed", anchor: "middle", spacing: labelFont * 0.05 })}
    </svg>`;
    labelAsset = { buffer: await svgToPng(labelSvg), width: lw, height: barH };
  }

  // Scrolling text strip: a periodic pattern at least as wide as the output.
  const text = (ticker.text || " ").replace(/\s+/g, " ").trim() || " ";
  const tfs = fs0;
  const tw = measure(text, tfs, 600, "Barlow");
  const gap = Math.round(tfs * 1.15);
  const itemW = tw + gap * 2;
  const copies = Math.max(1, Math.ceil(W / itemW));
  const P = Math.max(1, Math.round(itemW * copies));
  const stripW = W + P;
  const parts = [];
  const diamond = Math.max(4, Math.round(tfs * 0.25));
  const baseline = barH / 2 + tfs * 0.35;
  const count = Math.ceil(stripW / itemW) + 1;
  for (let i = 0; i < count; i++) {
    const ix = Math.round(i * itemW);
    parts.push(svgText(ix, baseline, text, { size: tfs, weight: 600, fill: textColor, family: "Barlow" }));
    const cx = ix + tw + gap;
    const cy = barH / 2 - Math.max(1, fs0 * 0.03);
    parts.push(`<rect x="${round2(cx - diamond / 2)}" y="${round2(cy - diamond / 2)}" width="${diamond}" height="${diamond}" rx="${round2(diamond * 0.18)}" transform="rotate(45 ${round2(cx)} ${round2(cy)})" fill="${accent}"/>`);
  }
  const stripSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(stripW)}" height="${barH}" viewBox="0 0 ${Math.ceil(stripW)} ${barH}">${parts.join("")}</svg>`;
  const stripAsset = { buffer: await svgToPng(stripSvg), width: Math.ceil(stripW), height: barH, period: P };
  const speeds = { 1: 62, 2: 108, 3: 155, 4: 205, 5: 260 };
  const speedPx = Math.max(18, Math.round((speeds[ticker.speed] || 108) * (W / 1920)));
  return {
    bar: { buffer: await svgToPng(barSvg), width: W, height: barH },
    label: labelAsset,
    strip: stripAsset,
    barH,
    labelW: labelAsset ? labelAsset.width : 0,
    speedPx,
    period: P,
  };
}

async function makeClockPanel(clock, accent, box) {
  const sideW = Math.max(3, Math.round(box.w * 0.024));
  const topH = Math.max(3, Math.round(box.h * 0.04));
  const sideX = box.side === "left" ? box.w - sideW : 0;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${box.w}" height="${box.h}" viewBox="0 0 ${box.w} ${box.h}">
    <rect width="${box.w}" height="${box.h}" fill="${clock.bgColor}" opacity="0.96"/>
    <rect x="0" y="0" width="${box.w}" height="${topH}" fill="${accent}"/>
    <rect x="${sideX}" y="0" width="${sideW}" height="${box.h}" fill="${accent}"/>
  </svg>`;
  return { buffer: await svgToPng(svg), width: box.w, height: box.h };
}

async function makeWatermark(W) {
  const fs0 = Math.max(10, Math.round(W * 0.0125));
  const pad = Math.round(fs0 * 0.7);
  const text = "MADE WITH NEWSFORGE";
  const tw = measure(text, fs0, 600, "Barlow");
  const width = Math.ceil(pad * 2 + fs0 * 0.9 + tw + pad);
  const height = Math.round(fs0 * 2.1);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="${height / 2}" fill="#050a13" opacity="0.55"/>
    <circle cx="${pad + fs0 * 0.3}" cy="${height / 2}" r="${fs0 * 0.26}" fill="#ff4d3d"/>
    ${svgText(pad + fs0 * 0.8, height / 2 + fs0 * 0.35, text, { size: fs0, weight: 600, fill: "#ffffff", family: "Barlow", spacing: fs0 * 0.07 })}
  </svg>`;
  return { buffer: await svgToPng(svg), width, height };
}

function formatClock(epochMs, tz, format, showSeconds, showDate) {
  const date = new Date(epochMs);
  let timeStr;
  try {
    timeStr = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hour: "2-digit",
      minute: "2-digit",
      ...(showSeconds ? { second: "2-digit" } : {}),
      hour12: format === "12h",
    }).format(date);
  } catch {
    timeStr = new Date(epochMs).toISOString().slice(11, showSeconds ? 19 : 16);
  }
  let dateStr = "";
  if (showDate) {
    try {
      dateStr = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", month: "short", day: "2-digit", year: "numeric" })
        .format(date)
        .replace(/,/g, "")
        .replace(/\s+/g, " ")
        .toUpperCase();
    } catch {
      dateStr = date.toISOString().slice(0, 10);
    }
  }
  return { timeStr, dateStr };
}

function makeClockAss(clock, W, H, total, baseEpoch, tickerBottomBarH, firstTickerPos, firstTickerBarH, showInTicker, clockSide, box = null) {
  let tz = clock.timezone || "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz }).format(new Date());
  } catch {
    tz = "UTC";
  }
  if (box) {
    const B = String.fromCharCode(92);
    const primary = hexToAss(clock.textColor, "00");
    const style = `Style: Clock,Barlow Condensed,${box.fsMain},${primary},&H000000FF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1`;
    const events = [];
    const seconds = Math.ceil(total);
    const cx = Math.round(box.x + box.w / 2);
    const timeY = Math.round(box.y + box.h * (clock.showDate ? 0.38 : 0.5));
    const dateY = Math.round(box.y + box.h * 0.78);
    for (let i = 0; i < seconds; i++) {
      const start = i;
      const end = Math.min(total, i + 1);
      if (end <= start) continue;
      const { timeStr, dateStr } = formatClock(baseEpoch + start * 1000, tz, clock.format, clock.showSeconds, clock.showDate);
      const override = `${B}an5${B}pos(${cx},${timeY})${B}bord0${B}shad0`;
      events.push(`Dialogue: 0,${assTime(start)},${assTime(end)},Clock,,0,0,0,,{${override}}{${B}fs${box.fsMain}}${timeStr}`);
      if (clock.showDate && dateStr) {
        const dateOverride = `${B}an5${B}pos(${cx},${dateY})${B}bord0${B}shad0`;
        events.push(`Dialogue: 0,${assTime(start)},${assTime(end)},Clock,,0,0,0,,{${dateOverride}}{${B}fs${box.fsDate}${B}bolder}${dateStr}`);
      }
    }
    return `[Script Info]\nScriptType: v4.00+\nPlayResX: ${W}\nPlayResY: ${H}\nScaledBorderAndShadow: yes\nWrapStyle: 2\nYCbCr Matrix: TV.709\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n${style}\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n${events.join("\n")}\n`;
  }
  const fsMain = Math.max(26, Math.round(W * 0.038));
  const fsDate = Math.max(11, Math.round(W * 0.0135));
  const pad = Math.round(fsMain * 0.3);
  const margin = Math.round(W * 0.034);
  const bottomExtra = clock.position.startsWith("bottom") ? tickerBottomBarH + Math.round(W * 0.012) : 0;
  const topY = margin;
  const bottomY = H - margin - bottomExtra;
  let an = 9;
  let x = W - margin;
  let y = topY;
  if (showInTicker && firstTickerBarH > 0) {
    const centerOffset = Math.round(firstTickerBarH / 2);
    const baseline = Math.round(fsMain * 0.35);
    if (firstTickerPos === "bottom") {
      y = H - centerOffset + baseline;
    } else {
      y = centerOffset + baseline;
    }
    if (clockSide === "left") {
      an = firstTickerPos === "bottom" ? 1 : 7;
      x = margin;
    } else {
      an = firstTickerPos === "bottom" ? 3 : 9;
      x = W - margin;
    }
  } else if (clock.position === "top-left") {
    an = 7;
    x = margin;
    y = topY;
  } else if (clock.position === "bottom-right") {
    an = 3;
    x = W - margin;
    y = bottomY;
  } else if (clock.position === "bottom-left") {
    an = 1;
    x = margin;
    y = bottomY;
  }
  const primary = hexToAss(clock.textColor, "00");
  const outline = hexToAss(clock.bgColor, "14");
  const style = `Style: Clock,Barlow Condensed,${fsMain},${primary},&H000000FF,${outline},&H80000000,-1,0,0,0,100,100,0,0,3,${pad},0,${an},${margin},${margin},${margin},1`;
  const events = [];
  const seconds = Math.ceil(total);
  for (let i = 0; i < seconds; i++) {
    const start = i;
    const end = Math.min(total, i + 1);
    if (end <= start) continue;
    const { timeStr, dateStr } = formatClock(baseEpoch + start * 1000, tz, clock.format, clock.showSeconds, clock.showDate);
    const body = `${timeStr}${clock.showDate && dateStr ? `\\N{\\fs${fsDate}\\bolder}${dateStr}` : ""}`;
    events.push(`Dialogue: 0,${assTime(start)},${assTime(end)},Clock,,0,0,0,,{\\an${an}\\pos(${x},${y})\\bord${pad}}${body}`);
  }
  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${W}
PlayResY: ${H}
ScaledBorderAndShadow: yes
WrapStyle: 2
YCbCr Matrix: TV.709

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
${style}

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events.join("\n")}
`;
}

/* ------------------------------------------------------------------ */
/* Media probing + timeline                                            */
/* ------------------------------------------------------------------ */

export function probeMedia(file) {
  try {
    const res = spawnSync(
      FFPROBE,
      ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", file],
      { encoding: "utf8", timeout: 20000 }
    );
    if (res.status !== 0 || !res.stdout) return null;
    const data = JSON.parse(res.stdout);
    const v = (data.streams || []).find((s) => s.codec_type === "video");
    const a = (data.streams || []).find((s) => s.codec_type === "audio");
    if (!v) return null;
    const duration = Number(data.format?.duration || v.duration || 0);
    return {
      duration: Number.isFinite(duration) ? duration : 0,
      width: Number(v.width) || 0,
      height: Number(v.height) || 0,
      hasAudio: Boolean(a),
      codec: v.codec_name,
      size: Number(data.format?.size || 0),
    };
  } catch {
    return null;
  }
}

export function computeTimeline(settings, sourceMeta) {
  const intro = settings.intro || {};
  const outro = settings.outro || {};
  const introDur = intro.enabled && intro.url ? Math.max(0.5, (intro.trimEnd > intro.trimStart ? intro.trimEnd - intro.trimStart : intro.duration) || 0) : 0;
  const outroDur = outro.enabled && outro.url ? Math.max(0.5, (outro.trimEnd > outro.trimStart ? outro.trimEnd - outro.trimStart : outro.duration) || 0) : 0;
  let trimStart = Math.max(0, settings.video.trimStart);
  let videoDur;
  if (settings.video.url && sourceMeta && sourceMeta.duration > 0) {
    trimStart = Math.min(trimStart, Math.max(0, sourceMeta.duration - 0.5));
    const available = Math.max(0.5, sourceMeta.duration - trimStart);
    const requested = Math.max(0.5, settings.video.trimEnd - trimStart);
    videoDur = round2(Math.min(requested, available));
  } else {
    videoDur = 12;
  }
  return {
    introDur,
    outroDur,
    videoDur,
    total: round2(introDur + videoDur + outroDur),
    trimStart,
    trimEnd: round2(trimStart + videoDur),
  };
}

/* ------------------------------------------------------------------ */
/* FFmpeg export                                                       */
/* ------------------------------------------------------------------ */

const QUALITY_MAP = {
  draft: { crf: 28, x264Preset: "veryfast", audio: "128k", vp8Crf: 28, vp8Bitrate: "1500k" },
  standard: { crf: 22, x264Preset: "medium", audio: "160k", vp8Crf: 22, vp8Bitrate: "3000k" },
  high: { crf: 18, x264Preset: "slow", audio: "192k", vp8Crf: 16, vp8Bitrate: "6000k" },
};

function even(n) {
  return Math.max(2, Math.round(n / 2) * 2);
}

export async function renderProject(opts) {
  const {
    settings: rawSettings,
    format,
    fps: rawFps,
    quality,
    width: rawW,
    height: rawH,
    totalDuration,
    sourceMeta,
    videoPath,
    adGifPath,
    logoPath,
    introPath,
    outroPath,
    watermark,
    outPath,
    workDir,
    onProgress = () => {},
  } = opts;

  const settings = normalizeSettings(rawSettings);
  const W = even(rawW);
  const H = even(rawH);
  const fps = Math.round(clamp(rawFps || 30, 12, 60));
  const total = round2(totalDuration);
  const baseEpoch = Date.now();
  const meta = probeMedia(videoPath) || sourceMeta || null;
  const introMeta = introPath && fs.existsSync(introPath) ? probeMedia(introPath) : null;
  const outroMeta = outroPath && fs.existsSync(outroPath) ? probeMedia(outroPath) : null;
  const timeline = computeTimeline(settings, settings.video.url && meta && meta.duration > 0 ? meta : null);
  const q = QUALITY_MAP[quality] || QUALITY_MAP.standard;

  fs.mkdirSync(workDir, { recursive: true });
  onProgress(4, "Preparing graphics");

  const files = {};
  const write = async (name, asset) => {
    files[name] = path.join(workDir, name);
    fs.writeFileSync(files[name], asset.buffer);
    return asset;
  };

  onProgress(6, "Building channel graphics");
  const bgAsset = await makeStudioBackground(W, H);
  await write("studio.png", bgAsset);

  // intro/outro are now imported videos; no card assets needed.

  const logoAsset = await makeLogoLockup({ channel: settings.channel, logoPath, W, H });
  await write("logo.png", logoAsset);

  let tickerAssets = null;
  if (settings.ticker.enabled) {
    tickerAssets = await makeTickerAssets(settings.ticker, W);
    await write("ticker-bar.png", tickerAssets.bar);
    await write("ticker-strip.png", tickerAssets.strip);
    if (tickerAssets.label) await write("ticker-label.png", tickerAssets.label);
  }

  let ticker2Assets = null;
  if (settings.ticker2 && settings.ticker2.enabled) {
    ticker2Assets = await makeTickerAssets(settings.ticker2, W);
    await write("ticker2-bar.png", ticker2Assets.bar);
    await write("ticker2-strip.png", ticker2Assets.strip);
    if (ticker2Assets.label) await write("ticker2-label.png", ticker2Assets.label);
  }

  let lowerAsset = null;
  if (settings.lowerThird.enabled && settings.lowerThird.duration > 0) {
    lowerAsset = await makeLowerThird(settings.lowerThird, settings.channel.name, W, H);
    await write("lower.png", lowerAsset);
  }

  let watermarkAsset = null;
  if (watermark) {
    watermarkAsset = await makeWatermark(W);
    await write("watermark.png", watermarkAsset);
  }

  // ---- FFmpeg inputs ----
  const inputs = [];
  let inputCount = 0;
  const addInput = (args) => {
    inputs.push(...args);
    return inputCount++;
  };
  const addLoopImage = (file, duration, framerate = fps) => addInput(["-loop", "1", "-framerate", String(framerate), "-t", round2(duration).toString(), "-i", file]);

  const filter = [];
  const segments = []; // { v: label, a: label }
  const aFmt = "aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo";
  const withAudio = format !== "gif";

  onProgress(9, "Building timeline");

  // Intro segment (imported video)
  if (settings.intro.enabled && settings.intro.url && introPath && fs.existsSync(introPath)) {
    const d = timeline.introDur;
    const trimStart = settings.intro.trimStart;
    const idx = addInput(["-ss", String(trimStart), "-t", String(d), "-i", introPath]);
    const fit = settings.intro.fit === "contain" ? `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=0x070c17` : `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}`;
    filter.push(`[${idx}:v]setpts=PTS-STARTPTS,fps=${fps},${fit},setsar=1,format=yuv420p,tpad=stop_mode=clone:stop_duration=${d + 1},trim=duration=${d},setpts=PTS-STARTPTS[v_intro]`);
    if (withAudio) {
      if (introMeta && introMeta.hasAudio && settings.intro.volume > 0) {
        filter.push(`[${idx}:a]aresample=async=1:first_pts=0,volume=${round2(settings.intro.volume / 100)},${aFmt},apad,atrim=duration=${d},asetpts=PTS-STARTPTS[a_intro]`);
      } else {
        filter.push(`anullsrc=channel_layout=stereo:sample_rate=48000,atrim=duration=${d},asetpts=PTS-STARTPTS,${aFmt}[a_intro]`);
      }
    }
    segments.push({ v: "v_intro", a: "a_intro" });
  }

  // Main segment
  const useVideo = Boolean(videoPath && fs.existsSync(videoPath) && meta && meta.duration > 0);
  if (useVideo) {
    const vDur = timeline.videoDur;
    const idx = addInput(["-ss", String(timeline.trimStart), "-t", String(vDur), "-i", videoPath]);
    const fit = settings.video.fit === "contain" ? `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=0x070c17` : `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}`;
    filter.push(`[${idx}:v]setpts=PTS-STARTPTS,fps=${fps},${fit},setsar=1,format=yuv420p,tpad=stop_mode=clone:stop_duration=${vDur + 1},trim=duration=${vDur},setpts=PTS-STARTPTS[v_main]`);
    if (withAudio) {
      if (meta.hasAudio && settings.video.volume > 0) {
        filter.push(`[${idx}:a]aresample=async=1:first_pts=0,volume=${round2(settings.video.volume / 100)},${aFmt},apad,atrim=duration=${vDur},asetpts=PTS-STARTPTS[a_main]`);
      } else {
        filter.push(`anullsrc=channel_layout=stereo:sample_rate=48000,atrim=duration=${vDur},asetpts=PTS-STARTPTS,${aFmt}[a_main]`);
      }
    }
    segments.push({ v: "v_main", a: "a_main" });
  } else {
    const vDur = 12;
    const idx = addLoopImage(files["studio.png"], vDur);
    filter.push(`[${idx}:v]fps=${fps},scale=${W}:${H},setsar=1,format=yuv420p,trim=duration=${vDur},setpts=PTS-STARTPTS[v_main]`);
    if (withAudio) filter.push(`anullsrc=channel_layout=stereo:sample_rate=48000,atrim=duration=${vDur},asetpts=PTS-STARTPTS,${aFmt}[a_main]`);
    segments.push({ v: "v_main", a: "a_main" });
  }

  // Outro segment (imported video)
  if (settings.outro.enabled && settings.outro.url && outroPath && fs.existsSync(outroPath)) {
    const d = timeline.outroDur;
    const trimStart = settings.outro.trimStart;
    const idx = addInput(["-ss", String(trimStart), "-t", String(d), "-i", outroPath]);
    const fit = settings.outro.fit === "contain" ? `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=0x070c17` : `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}`;
    filter.push(`[${idx}:v]setpts=PTS-STARTPTS,fps=${fps},${fit},setsar=1,format=yuv420p,tpad=stop_mode=clone:stop_duration=${d + 1},trim=duration=${d},setpts=PTS-STARTPTS[v_outro]`);
    if (withAudio) {
      if (outroMeta && outroMeta.hasAudio && settings.outro.volume > 0) {
        filter.push(`[${idx}:a]aresample=async=1:first_pts=0,volume=${round2(settings.outro.volume / 100)},${aFmt},apad,atrim=duration=${d},asetpts=PTS-STARTPTS[a_outro]`);
      } else {
        filter.push(`anullsrc=channel_layout=stereo:sample_rate=48000,atrim=duration=${d},asetpts=PTS-STARTPTS,${aFmt}[a_outro]`);
      }
    }
    segments.push({ v: "v_outro", a: "a_outro" });
  }

  if (withAudio) {
    const concatIn = segments.map((s) => `[${s.v}][${s.a}]`).join("");
    filter.push(`${concatIn}concat=n=${segments.length}:v=1:a=1[v_base][a_base]`);
  } else {
    const concatIn = segments.map((s) => `[${s.v}]`).join("");
    filter.push(`${concatIn}concat=n=${segments.length}:v=1:a=0[v_base]`);
  }
  let current = "v_base";
  let overlayN = 0;
  const overlay = (streamLabel, xExpr, yExpr, extra = "") => {
    const out = `v_ov${++overlayN}`;
    filter.push(`[${current}][${streamLabel}]overlay=x=${xExpr}:y=${yExpr}:format=auto${extra ? `:${extra}` : ""}[${out}]`);
    current = out;
  };

  const firstTickerBottomH = tickerAssets && settings.ticker.position === "bottom" ? tickerAssets.barH : 0;
  const firstTickerTopH = tickerAssets && settings.ticker.position === "top" ? tickerAssets.barH : 0;
  const secondTickerBottomH = ticker2Assets && settings.ticker2.position === "bottom" ? ticker2Assets.barH : 0;
  const secondTickerTopH = ticker2Assets && settings.ticker2.position === "top" ? ticker2Assets.barH : 0;
  const tickerBottomBarH = firstTickerBottomH + secondTickerBottomH;
  const tickerTopBarH = firstTickerTopH + secondTickerTopH;
  const tickerClockSide = settings.ticker.clockSide === "right" ? "right" : "left";
  const clockTimeLen = settings.clock.format === "12h" ? (settings.clock.showSeconds ? 11 : 8) : (settings.clock.showSeconds ? 8 : 5);
  const clockW = Math.round(W * (clockTimeLen > 8 ? 0.21 : 0.18));
  const showTickerClock = Boolean(settings.clock.enabled && tickerAssets && settings.ticker.enabled && settings.ticker.showClock);
  const firstTickerPos = settings.ticker.position;
  const stackAtFirstH = firstTickerPos === "bottom" ? tickerBottomBarH : tickerTopBarH;
  const clockH = Math.round(Math.max(stackAtFirstH, W * 0.078));
  const clockBox = showTickerClock ? {
    x: tickerClockSide === "left" ? 0 : W - clockW,
    y: firstTickerPos === "bottom" ? H - clockH : 0,
    w: clockW,
    h: clockH,
    side: tickerClockSide,
    pos: firstTickerPos,
    fsMain: Math.round(W * (clockTimeLen > 8 ? 0.037 : 0.045)),
    fsDate: Math.round(W * 0.0155),
  } : null;
  const tickerInset = (position) => {
    if (!clockBox || position !== firstTickerPos) return { x: 0, w: W };
    return tickerClockSide === "left" ? { x: clockW, w: W - clockW } : { x: 0, w: W - clockW };
  };

  // 1. Logo + channel name with effect animation
  {
    const idx = addLoopImage(files["logo.png"], total);
    const padX = Math.round(W * 0.038);
    const padY = Math.round(W * 0.038);
    const c = settings.channel;
    let x0 = c.position.endsWith("left") ? padX - logoAsset.pad : W - padX - logoAsset.width + logoAsset.pad;
    let y0 = c.position.startsWith("top") ? padY - logoAsset.pad : H - padY - logoAsset.height + logoAsset.pad;
    const effect = c.effect;
    let rotAmp = 0;
    let rotPeriod = 5;
    let bobAmp = 0;
    let bobPeriod = 2.5;
    if (effect === "cube") {
      rotAmp = 0.062;
      rotPeriod = 5;
      bobAmp = Math.round(W * 0.0018);
      bobPeriod = 2.5;
    } else if (effect === "pulse") {
      rotAmp = 0.014;
      rotPeriod = 1.6;
      bobAmp = Math.round(W * 0.0045);
      bobPeriod = 1.6;
    } else if (effect === "glow") {
      bobAmp = Math.round(W * 0.0022);
      bobPeriod = 2.4;
    } else if (effect === "orbit") {
      rotAmp = 0.045;
      rotPeriod = 6;
      bobAmp = Math.round(W * 0.0018);
      bobPeriod = 3;
    }
    let stream = `${idx}:v`;
    if (rotAmp > 0) {
      const rotW = even(Math.ceil(Math.hypot(logoAsset.width, logoAsset.height)) + 6);
      filter.push(`[${idx}:v]format=rgba,rotate=a='${rotAmp}*sin(2*PI*t/${rotPeriod})':ow=${rotW}:oh=${rotW}:c=none[v_logo]`);
      stream = "v_logo";
      x0 -= (rotW - logoAsset.width) / 2;
      y0 -= (rotW - logoAsset.height) / 2;
    } else {
      filter.push(`[${idx}:v]format=rgba[v_logo]`);
      stream = "v_logo";
    }
    const xExpr = String(Math.round(x0));
    const yExpr = bobAmp > 0 ? `'${Math.round(y0)} + ${bobAmp}*sin(2*PI*t/${bobPeriod})'` : String(Math.round(y0));
    overlay(stream, xExpr, yExpr);
  }

  // 2. Ticker: background, scrolling strip, label on top
  if (tickerAssets) {
    const yT = settings.ticker.position === "bottom" ? H - tickerAssets.barH : 0;
    const inset = tickerInset(settings.ticker.position);
    const barIdx = addLoopImage(files["ticker-bar.png"], total);
    filter.push(`[${barIdx}:v]format=rgba[v_tbar]`);
    overlay("v_tbar", String(inset.x), String(yT));

    const stripIdx = addLoopImage(files["ticker-strip.png"], total);
    filter.push(`[${stripIdx}:v]crop=${inset.w}:${tickerAssets.barH}:0:0,format=rgba[v_tstrip]`);
    const P = tickerAssets.period;
    const v = tickerAssets.speedPx;
    const xExpr = settings.ticker.direction === "right" ? `'${inset.x}+mod(t*${v},${P})-${P}'` : `'${inset.x}-mod(t*${v},${P})'`;
    overlay("v_tstrip", xExpr, String(yT));

    if (tickerAssets.label) {
      const labelIdx = addLoopImage(files["ticker-label.png"], total);
      filter.push(`[${labelIdx}:v]format=rgba[v_tlabel]`);
      overlay("v_tlabel", String(inset.x), String(yT));
    }
  }

  if (ticker2Assets) {
    const samePos = settings.ticker.enabled && settings.ticker.position === settings.ticker2.position;
    const yT = settings.ticker2.position === "bottom"
      ? (samePos ? H - firstTickerBottomH - secondTickerBottomH : H - secondTickerBottomH)
      : (samePos ? firstTickerTopH : 0);
    const inset = tickerInset(settings.ticker2.position);
    const barIdx = addLoopImage(files["ticker2-bar.png"], total);
    filter.push(`[${barIdx}:v]format=rgba[v_t2bar]`);
    overlay("v_t2bar", String(inset.x), String(yT));

    const stripIdx = addLoopImage(files["ticker2-strip.png"], total);
    filter.push(`[${stripIdx}:v]crop=${inset.w}:${ticker2Assets.barH}:0:0,format=rgba[v_t2strip]`);
    const P2 = ticker2Assets.period;
    const v2 = ticker2Assets.speedPx;
    const xExpr2 = settings.ticker2.direction === "right" ? `'${inset.x}+mod(t*${v2},${P2})-${P2}'` : `'${inset.x}-mod(t*${v2},${P2})'`;
    overlay("v_t2strip", xExpr2, String(yT));

    if (ticker2Assets.label) {
      const labelIdx = addLoopImage(files["ticker2-label.png"], total);
      filter.push(`[${labelIdx}:v]format=rgba[v_t2label]`);
      overlay("v_t2label", String(inset.x), String(yT));
    }
  }

  // 3. Advertising GIF
  if (settings.adGif.enabled && adGifPath && fs.existsSync(adGifPath)) {
    const ad = settings.adGif;
    const start = clamp(ad.start, 0, Math.max(0, total - 0.5));
    const end = Math.min(total, start + ad.duration);
    if (end - start >= 0.2) {
      const gifMeta = probeMedia(adGifPath);
      const aspect = gifMeta && gifMeta.width > 0 ? gifMeta.height / gifMeta.width : 9 / 16;
      const adW = even(clamp(Math.round(W * (ad.width / 100)), 48, Math.round(W * 0.7)));
      const adH = even(Math.round(adW * aspect));
      const m = Math.round(W * 0.038);
      let ax = W - m - adW;
      let ay = (tickerTopBarH || 0) + m;
      if (ad.position === "top-left") ax = m;
      else if (ad.position === "bottom-right") {
        ax = W - m - adW;
        ay = H - m - adH - tickerBottomBarH;
      } else if (ad.position === "bottom-left") {
        ax = m;
        ay = H - m - adH - tickerBottomBarH;
      } else if (ad.position === "center") {
        ax = Math.round((W - adW) / 2);
        ay = Math.round((H - adH) / 2);
      }
      const gifIdx = addInput(["-ignore_loop", "0", "-i", adGifPath]);
      filter.push(`[${gifIdx}:v]fps=${fps},scale=${adW}:${adH}:flags=lanczos,format=rgba,colorchannelmixer=aa=${round2(ad.opacity / 100)},setpts=PTS-STARTPTS[v_ad]`);
      overlay("v_ad", String(ax), String(ay), `enable='between(t,${round2(start)},${round2(end)})'`);
    }
  }

  // 4. Lower third
  if (lowerAsset) {
    const lt = settings.lowerThird;
    const start = clamp(lt.start, 0, Math.max(0, total - 0.3));
    const end = Math.min(total, start + lt.duration);
    if (end - start >= 0.3) {
      const idx = addLoopImage(files["lower.png"], total);
      const fade = Math.min(0.35, (end - start) / 3);
      filter.push(`[${idx}:v]format=rgba,fade=t=in:st=${round2(start)}:d=${round2(fade)}:alpha=1,fade=t=out:st=${round2(end - fade)}:d=${round2(fade)}:alpha=1[v_lt]`);
      const m = Math.round(W * 0.038);
      const lx = lt.position === "right" ? W - m - lowerAsset.width : m;
      const ly = H - tickerBottomBarH - Math.round(H * 0.055) - lowerAsset.height - (tickerBottomBarH ? 0 : Math.round(W * 0.006));
      overlay("v_lt", String(Math.round(lx)), String(Math.round(ly)), `enable='between(t,${round2(start)},${round2(end)})'`);
    }
  }

  // 5. Clock (ASS subtitle events, one per second)
  let clockApplied = false;
  if (settings.clock.enabled) {
    if (clockBox) {
      const panel = await makeClockPanel(settings.clock, settings.ticker.accent, clockBox);
      await write("clock-panel.png", panel);
      const panelIdx = addLoopImage(files["clock-panel.png"], total);
      filter.push(`[${panelIdx}:v]format=rgba[v_clockpanel]`);
      overlay("v_clockpanel", String(clockBox.x), String(clockBox.y));
    }
    const ass = makeClockAss(settings.clock, W, H, total, baseEpoch, tickerBottomBarH, settings.ticker.position, tickerAssets ? tickerAssets.barH : 0, settings.ticker.showClock, settings.ticker.clockSide, clockBox);
    fs.writeFileSync(path.join(workDir, "clock.ass"), ass);
    filter.push(`[${current}]subtitles=filename=clock.ass:fontsdir='${escapeFilterPath(FONT_DIR)}'[v_clock]`);
    current = "v_clock";
    clockApplied = true;
  }

  // 6. Starter plan watermark
  if (watermarkAsset) {
    const idx = addLoopImage(files["watermark.png"], total);
    filter.push(`[${idx}:v]format=rgba[v_wm]`);
    const m = Math.round(W * 0.022);
    overlay("v_wm", String(W - m - watermarkAsset.width), String(H - m - watermarkAsset.height - tickerBottomBarH));
  }

  // Audio final chain (GIF has no audio track)
  if (withAudio) filter.push(`[a_base]${aFmt},alimiter=limit=0.97[a_out]`);

  // Final video chain + codecs
  const outExt = format;
  const codecArgs = [];
  filter.push(`[${current}]format=yuv420p[v_final]`);

  const mapArgs = ["-map", "[v_final]"];
  if (format !== "gif") {
    mapArgs.push("-map", "[a_out]");
    if (format === "avi") {
      codecArgs.push("-c:v", "mpeg4", "-q:v", quality === "high" ? "3" : quality === "draft" ? "7" : "5", "-vtag", "XVID", "-r", String(fps), "-c:a", "libmp3lame", "-b:a", "192k", "-f", "avi");
    } else if (format === "webm") {
      codecArgs.push("-c:v", "libvpx", "-crf", String(q.vp8Crf), "-b:v", q.vp8Bitrate, "-deadline", "good", "-cpu-used", "2", "-auto-alt-ref", "0", "-r", String(fps), "-c:a", "libopus", "-b:a", "128k", "-f", "webm");
    } else {
      codecArgs.push("-c:v", "libx264", "-preset", q.x264Preset, "-crf", String(q.crf), "-profile:v", "high", "-pix_fmt", "yuv420p", "-r", String(fps), "-c:a", "aac", "-b:a", q.audio);
      if (format === "mp4") codecArgs.push("-movflags", "+faststart", "-f", "mp4");
      if (format === "mov") codecArgs.push("-movflags", "+faststart", "-f", "mov");
      if (format === "mkv") codecArgs.push("-f", "matroska");
    }
  }

  filter.push(`[v_final]null[v_out]`);
  // Replace mapping to the null sink label so every branch ends in a used output
  const mapArgsFinal = mapArgs.map((v) => (v === "[v_final]" ? "[v_out]" : v));

  if (format === "gif") {
    // Two-pass GIF: compose to a temporary H.264 file, generate one palette, then encode.
    // A single-pass palettegen/paletteuse graph buffers every frame and can run out of memory.
    const gifFps = Math.min(fps, 15);
    const composed = path.join(workDir, "composed.mp4");
    const palette = path.join(workDir, "palette.png");
    const composeArgs = [
      "-y", "-hide_banner", "-loglevel", "error", "-nostats", "-progress", "pipe:1",
      ...inputs,
      "-filter_complex", filter.join(";\n"),
      ...mapArgsFinal,
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "14", "-pix_fmt", "yuv420p", "-r", String(fps),
      "-t", String(total),
      composed,
    ];
    onProgress(12, "Rendering video");
    await runFfmpeg(composeArgs, { cwd: workDir, total, onProgress: (p) => onProgress(12 + Math.round(p * 58), "Rendering video") });
    onProgress(73, "Building color palette");
    const paletteArgs = [
      "-y", "-hide_banner", "-loglevel", "error",
      "-i", composed,
      "-vf", `fps=${gifFps},palettegen=max_colors=180:stats_mode=diff`,
      "-frames:v", "1", "-update", "1",
      palette,
    ];
    await runFfmpeg(paletteArgs, { cwd: workDir, total, onProgress: () => {} });
    onProgress(80, "Encoding GIF");
    const gifArgs = [
      "-y", "-hide_banner", "-loglevel", "error", "-nostats", "-progress", "pipe:1",
      "-i", composed,
      "-i", palette,
      "-lavfi", `[0:v]fps=${gifFps}[gif_in];[gif_in][1:v]paletteuse=dither=bayer:bayer_scale=3[v_gif]`,
      "-map", "[v_gif]", "-loop", "0", "-an",
      "-t", String(total),
      outPath,
    ];
    await runFfmpeg(gifArgs, { cwd: workDir, total, onProgress: (p) => onProgress(80 + Math.round(p * 16), "Encoding GIF") });
  } else {
    const args = [
      "-y", "-hide_banner", "-loglevel", "error", "-nostats", "-progress", "pipe:1",
      ...inputs,
      "-filter_complex", filter.join(";\n"),
      ...mapArgsFinal,
      ...codecArgs,
      "-t", String(total),
      outPath,
    ];
    onProgress(12, "Rendering video");
    await runFfmpeg(args, { cwd: workDir, total, onProgress: (p) => onProgress(12 + Math.round(p * 82), "Rendering video") });
  }
  onProgress(97, "Finalizing file");
  if (!fs.existsSync(outPath)) throw new Error("Render finished without an output file");
  return { total, timeline, width: W, height: H, fps, ext: outExt, clockApplied };
}

function runFfmpeg(args, { cwd, total, onProgress }) {
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, args, { cwd, env: FFMPEG_ENV, stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    let buffer = "";
    let lastProgress = -1;
    const timer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {}
      reject(new Error("Render timed out"));
    }, 15 * 60 * 1000);
    child.stdout.on("data", (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || "";
      for (const line of lines) {
        const m = line.match(/^out_time_us=(\d+)/) || line.match(/^out_time_ms=(\d+)/);
        if (m) {
          const seconds = Number(m[1]) / 1_000_000;
          const p = clamp(seconds / Math.max(0.1, total), 0, 1);
          if (p > lastProgress + 0.004) {
            lastProgress = p;
            onProgress(p);
          }
        }
      }
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > 12000) stderr = stderr.slice(-8000);
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(new Error(`FFmpeg could not start: ${err.message}`));
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else {
        const reason = signal ? `FFmpeg stopped by signal ${signal}` : `FFmpeg exited with code ${code}`;
        if (!stderr.trim()) console.error(`[render] ${reason}: ${args.slice(0, 12).join(" ")} …`);
        reject(new Error((stderr || reason).trim().slice(-700)));
      }
    });
  });
}

/* ------------------------------------------------------------------ */
/* Demo assets (generated once at startup)                             */
/* ------------------------------------------------------------------ */

function makeCitySvg(W, H) {
  const accentSky = "#ff8a4c";
  let buildingsBack = "";
  let buildingsFront = "";
  let seed = 7;
  const rnd = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  const count = 26;
  for (let layer = 0; layer < 2; layer++) {
    for (let i = 0; i < count; i++) {
      const bw = (W / count) * (0.9 + rnd() * 0.7);
      const bx = (W / count) * i - 10 + rnd() * 20;
      const bh = H * (layer === 0 ? 0.18 + rnd() * 0.2 : 0.28 + rnd() * 0.3);
      const by = H * 0.73 - bh;
      const color = layer === 0 ? "#1a2742" : "#0b1322";
      let windows = "";
      const cols = Math.max(1, Math.floor(bw / (W * 0.011)));
      const rows = Math.max(1, Math.floor(bh / (H * 0.032)));
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (rnd() > 0.55) continue;
          const wx = bx + (c + 0.25) * (bw / cols);
          const wy = by + (r + 0.22) * (bh / rows) + H * 0.012;
          const warm = rnd() > 0.35;
          windows += `<rect x="${round2(wx)}" y="${round2(wy)}" width="${round2((bw / cols) * 0.45)}" height="${round2((bh / rows) * 0.34)}" fill="${warm ? "#ffc477" : "#8ec5ff"}" opacity="${round2(0.35 + rnd() * 0.5)}"/>`;
        }
      }
      const el = `<g><rect x="${round2(bx)}" y="${round2(by)}" width="${round2(bw)}" height="${round2(bh + H * 0.1)}" fill="${color}"/>${windows}${rnd() > 0.8 ? `<rect x="${round2(bx + bw / 2 - 1)}" y="${round2(by - H * 0.05)}" width="2" height="${H * 0.05}" fill="#ff5347"/><circle cx="${round2(bx + bw / 2)}" cy="${round2(by - H * 0.05)}" r="4" fill="#ff5347"/>` : ""}</g>`;
      if (layer === 0) buildingsBack += el;
      else buildingsFront += el;
    }
  }
  const reflections = Array.from({ length: 16 }, (_, i) => `<rect x="${round2((W / 16) * i + 20)}" y="${round2(H * (0.76 + (i % 5) * 0.018))}" width="${round2(W / 16 * 0.55)}" height="${round2(2 + (i % 3) * 2)}" fill="#ffb27a" opacity="${round2(0.08 + (i % 4) * 0.035)}"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#050b18"/><stop offset="0.42" stop-color="#172a52"/><stop offset="0.68" stop-color="${accentSky}"/><stop offset="0.75" stop-color="#ffb36b"/></linearGradient>
      <radialGradient id="sun" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#ffd7a1" stop-opacity="0.95"/><stop offset="0.3" stop-color="#ff9a4f" stop-opacity="0.5"/><stop offset="1" stop-color="#ff8a4c" stop-opacity="0"/></radialGradient>
      <linearGradient id="water" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1a2a47"/><stop offset="1" stop-color="#060c18"/></linearGradient>
      <linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#050a14" stop-opacity="0.7"/><stop offset="0.35" stop-color="#050a14" stop-opacity="0"/></linearGradient>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#sky)"/>
    <circle cx="${W * 0.68}" cy="${H * 0.63}" r="${W * 0.3}" fill="url(#sun)"/>
    <circle cx="${W * 0.68}" cy="${H * 0.63}" r="${H * 0.085}" fill="#ffe4be" opacity="0.92"/>
    ${buildingsBack}
    <rect x="0" y="${H * 0.73}" width="${W}" height="${H * 0.27}" fill="url(#water)"/>
    ${reflections}
    ${buildingsFront}
    <rect width="${W}" height="${H}" fill="url(#fade)"/>
    <rect x="0" y="${H - 2}" width="${W}" height="2" fill="#ff4d3d" opacity="0.6"/>
  </svg>`;
}

async function ensureDemoVideo() {
  const target = path.join(UPLOAD_DIR, "demo", "demo-newsroom.mp4");
  if (fs.existsSync(target) && fs.statSync(target).size > 10000) return;
  try {
    const tmpImg = path.join(os.tmpdir(), "newsforge-city.png");
    await sharp(Buffer.from(makeCitySvg(1920, 1080))).png().toFile(tmpImg);
    const args = [
      "-y", "-hide_banner", "-loglevel", "error",
      "-loop", "1", "-i", tmpImg,
      "-vf", "zoompan=z='min(zoom+0.00035,1.12)':x='iw/2-(iw/zoom/2)+sin(on/170)*60':y='ih/2-(ih/zoom/2)-sin(on/210)*20':d=600:s=1280x720:fps=30,format=yuv420p",
      "-t", "20", "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "24", "-movflags", "+faststart", target,
    ];
    const res = spawnSync(FFMPEG, args, { encoding: "utf8", timeout: 120000 });
    if (res.status !== 0) console.error("Demo video generation failed:", String(res.stderr || "").slice(-400));
  } catch (err) {
    console.error("Demo video generation error:", err.message);
  }
}

async function ensureDemoGif() {
  const target = path.join(UPLOAD_DIR, "demo", "ad-break.gif");
  if (fs.existsSync(target) && fs.statSync(target).size > 5000) return;
  try {
    const tmpDir = path.join(os.tmpdir(), `newsforge-gif-${Date.now()}`);
    fs.mkdirSync(tmpDir, { recursive: true });
    const W = 480, H = 270;
    const frames = 24;
    for (let i = 0; i < frames; i++) {
      const t = i / frames;
      const shine = -120 + t * (W + 240);
      const pulse = 0.9 + 0.1 * Math.sin(t * Math.PI * 4);
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
        <defs>
          <linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff6a4d"/><stop offset="1" stop-color="#b91c1c"/></linearGradient>
          <linearGradient id="sh" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="0.5" stop-color="#fff" stop-opacity="0.45"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
          <pattern id="d" width="18" height="18" patternUnits="userSpaceOnUse"><circle cx="9" cy="9" r="1.2" fill="#fff" opacity="0.22"/></pattern>
        </defs>
        <rect width="${W}" height="${H}" fill="url(#g)"/>
        <rect width="${W}" height="${H}" fill="url(#d)"/>
        <circle cx="${W - 40}" cy="22" r="${90 * pulse}" fill="#fff" opacity="0.08"/>
        <polygon points="${W * 0.68},0 ${W},0 ${W},${H} ${W * 0.82},${H}" fill="#000" opacity="0.14"/>
        <rect x="22" y="26" width="122" height="24" rx="12" fill="#08101c" opacity="0.85"/>
        <text x="83" y="43" text-anchor="middle" font-family="Barlow Condensed" font-weight="700" font-size="15" letter-spacing="1.5" fill="#fff">SPONSORED</text>
        <text x="26" y="126" font-family="Barlow" font-weight="800" font-size="56" fill="#fff">YOUR AD</text>
        <text x="26" y="182" font-family="Barlow" font-weight="800" font-size="56" fill="#1a1010">HERE</text>
        <text x="28" y="228" font-family="Barlow" font-weight="500" font-size="18" fill="#fff" opacity="0.9">Reach the newsroom audience</text>
        <polygon points="${round2(shine)},0 ${round2(shine + 70)},0 ${round2(shine + 10)},${H} ${round2(shine - 60)},${H}" fill="url(#sh)"/>
      </svg>`;
      fs.writeFileSync(path.join(tmpDir, `f_${String(i).padStart(3, "0")}.png`), await svgToPng(svg));
    }
    const res = spawnSync(
      FFMPEG,
      ["-y", "-hide_banner", "-loglevel", "error", "-framerate", "12", "-i", path.join(tmpDir, "f_%03d.png"), "-vf", "split[s0][s1];[s0]palettegen=max_colors=128:stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=3", "-loop", "0", target],
      { encoding: "utf8", timeout: 60000, env: FFMPEG_ENV }
    );
    fs.rmSync(tmpDir, { recursive: true, force: true });
    if (res.status !== 0) console.error("Demo GIF generation failed:", String(res.stderr || "").slice(-400));
  } catch (err) {
    console.error("Demo GIF generation error:", err.message);
  }
}

export async function ensureDemoAssets() {
  await ensureDemoVideo();
  await ensureDemoGif();
}
