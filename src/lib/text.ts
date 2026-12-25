const NARROW = new Set(["i", "l", "j", "I", "!", ".", ",", ":", ";", "'", "|", "1", "f", "t", "(", ")", "[", "]"]);
const WIDE = new Set(["m", "w", "M", "W", "@"]);

function charWidth(ch: string, size: number, weight: number, family: string) {
  if (ch === " ") return size * 0.27;
  const upper = ch >= "A" && ch <= "Z";
  const digit = ch >= "0" && ch <= "9";
  let f: number;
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

export function measureText(text: string, size: number, weight = 700, family = "Barlow") {
  let w = 0;
  for (const ch of String(text)) w += charWidth(ch, size, weight, family);
  return w;
}

export function wrapRaw(text: string, maxWidth: number, size: number, weight = 700, family = "Barlow"): string[] {
  const paragraphs = String(text || "").replace(/\r/g, "").split("\n");
  const out: string[] = [];
  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (!words.length) {
      out.push("");
      continue;
    }
    let line = "";
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (measureText(candidate, size, weight, family) <= maxWidth || !line) line = candidate;
      else {
        out.push(line);
        line = word;
      }
    }
    if (line) out.push(line);
  }
  const broken: string[] = [];
  for (const line of out) {
    if (measureText(line, size, weight, family) <= maxWidth) {
      broken.push(line);
      continue;
    }
    let chunk = "";
    for (const ch of line) {
      if (chunk && measureText(chunk + ch, size, weight, family) > maxWidth) {
        broken.push(chunk);
        chunk = ch;
      } else chunk += ch;
    }
    if (chunk) broken.push(chunk);
  }
  return broken.length ? broken : [""];
}

export function clampLines(lines: string[], maxLines: number, maxWidth: number, size: number, weight: number, family = "Barlow") {
  if (lines.length <= maxLines) return lines;
  const cut = lines.slice(0, maxLines);
  let last = cut[maxLines - 1];
  while (last.length > 1 && measureText(`${last}…`, size, weight, family) > maxWidth) last = last.slice(0, -1);
  cut[maxLines - 1] = `${last.replace(/[\s.,;:·-]+$/g, "")}…`;
  return cut;
}

export function fitLines(text: string, maxWidth: number, startSize: number, minSize: number, maxLines: number, weight = 800, family = "Barlow") {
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

export function monogram(name: string) {
  const words = String(name || "News")
    .split(/\s+/)
    .filter((w) => /[a-zA-Z0-9]/.test(w));
  if (!words.length) return "N";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

export function tickerDuration(text: string, speed: number) {
  const fs = 31;
  const tw = measureText(text || " ", fs, 600, "Barlow");
  const gap = fs * 1.15;
  const itemW = tw + gap * 2;
  const copies = Math.max(1, Math.ceil(1920 / itemW));
  const P = itemW * copies;
  const speeds: Record<number, number> = { 1: 62, 2: 108, 3: 155, 4: 205, 5: 260 };
  const v = speeds[Math.round(speed)] || 108;
  return Math.max(4, P / v);
}
