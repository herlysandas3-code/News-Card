import React, { useMemo } from "react";
import { Film, ImageOff, UploadCloud } from "lucide-react";
import type { ProjectSettings } from "../../types";
import { estimatedTickerLabelColor, formatClock, formatClockDate, hexToRgbString, lowerThirdRatio } from "../../lib/format";
import { clampLines as clampTextLines, fitLines as fitTextLines, monogram, tickerDuration, wrapRaw as wrapTextRaw } from "../../lib/text";

const Q = 19.2; // 1cqw = 19.2 virtual pixels on a 1920-wide design
const q = (px: number) => px / Q;

function cssSize(px: number) {
  return `${(px / Q).toFixed(3)}cqw`;
}

type Phase = "intro" | "main" | "outro";

interface Props {
  settings: ProjectSettings;
  width: number;
  height: number;
  time: number;
  phase: Phase;
  clockMs: number;
  timezone: string;
  videoRef: React.RefObject<HTMLVideoElement>;
  videoError: boolean;
  onVideoError: () => void;
  onLoadedMetadata: (e: React.SyntheticEvent<HTMLVideoElement>) => void;
  watermark: boolean;
  uploadingVideo?: boolean;
  onPickVideo?: () => void;
}

function BroadcastCard({ cfg, variant }: { cfg: ProjectSettings["intro"]; variant: "intro" | "outro" }) {
  const accent = cfg.accent;
  const accentLight = `color-mix(in srgb, ${accent} 72%, #ffffff)`;
  const accentDark = `color-mix(in srgb, ${accent} 45%, #000000)`;
  const bg = cfg.bgColor;
  const text = cfg.textColor;
  const maxW = 1632;
  const kickerSize = 31.68;
  const titleFit = fitTextLines(cfg.title || " ", maxW, 165.12, 88.32, 3, 800, "Barlow");
  const subSize = 48.96;
  const subLines = cfg.subtitle ? clampTextLines(wrapTextRaw(cfg.subtitle, maxW * 0.84, subSize, 500, "Barlow"), 3, maxW * 0.84, subSize, 500, "Barlow") : [];
  const kicker = (cfg.kicker || (variant === "intro" ? "SPECIAL REPORT" : "THANKS FOR WATCHING")).toUpperCase();
  const pill = variant === "intro" ? "ON AIR" : "FOLLOW US";
  const style = {
    "--bc-accent": accent,
    "--bc-text": text,
    background: `linear-gradient(135deg, color-mix(in srgb, ${accent} 16%, ${bg}) 0%, ${bg} 48%, color-mix(in srgb, ${bg} 55%, #000000) 100%)`,
  } as React.CSSProperties;
  return (
    <div className="bcard" style={style} aria-hidden="true">
      <div className="bcard-dots" />
      <div className="bcard-lines" />
      <div className="bcard-orb" />
      <div className="bcard-ring r1" />
      <div className="bcard-ring r2" />
      <div className="bcard-slash s1" style={{ background: `linear-gradient(135deg, ${accentLight}, ${accent} 50%, ${accentDark})` }} />
      <div className="bcard-slash s2" />
      <div className="bcard-corner" style={{ background: accentDark }} />
      <div className="bcard-beam" />
      <div className="bcard-leftbar" style={{ background: accent }} />
      <div className="bcard-onair">
        <i style={{ background: accent }} />
        {pill}
      </div>
      <div className="bcard-content">
        <div className="bcard-kicker" style={{ color: accent, fontSize: cssSize(kickerSize), letterSpacing: "0.11em", lineHeight: 1.35, marginBottom: cssSize(42.24) }}>{kicker}</div>
        <div className="bcard-title" style={{ color: text, fontSize: cssSize(titleFit.size), lineHeight: 0.98 }}>
          {titleFit.lines.map((line, i) => (
            <div key={i}>{line || "\u00A0"}</div>
          ))}
        </div>
        <div className="bcard-rule" style={{ background: accent, width: "13.5cqw", height: "0.35cqw", marginTop: cssSize(38.4), marginBottom: cssSize(42.24) }} />
        {subLines.length > 0 && (
          <div className="bcard-sub" style={{ color: text, fontSize: cssSize(subSize), lineHeight: 1.34, maxWidth: "84%" }}>
            {subLines.map((line, i) => (
              <div key={i}>{line || "\u00A0"}</div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function LogoOverlay({ settings }: { settings: ProjectSettings }) {
  const c = settings.channel;
  const sizeFactor = c.size / 100;
  const sideQ = 9.2 * sizeFactor;
  const nameQ = 2.852 * sizeFactor;
  const ext = (c.logoUrl || "").split(".").pop()?.toLowerCase() || "";
  const contain = ext === "png" || ext === "webp";
  const badgeStyle = {
    width: `${sideQ}cqw`,
    height: `${sideQ}cqw`,
    background: `linear-gradient(150deg, color-mix(in srgb, ${c.accent} 68%, #ffffff) 0%, ${c.accent} 48%, color-mix(in srgb, ${c.accent} 55%, #000000) 100%)`,
    borderRadius: c.effect === "orbit" ? "50%" : c.effect === "none" ? "18%" : "23%",
    boxShadow:
      c.effect === "cube"
        ? `0 ${(sideQ * 0.065).toFixed(2)}cqw 0 color-mix(in srgb, ${c.accent} 50%, #000000), 0 1.5cqw 2.6cqw rgba(0,0,0,.55), inset 0 0.22cqw 0 rgba(255,255,255,.35)`
        : c.effect === "glow"
          ? `0 0 3.2cqw ${c.accent}, 0 0 1.3cqw color-mix(in srgb, ${c.accent} 70%, #ffffff), 0 1.2cqw 2.2cqw rgba(0,0,0,.5), inset 0 0.2cqw 0 rgba(255,255,255,.3)`
          : `0 1.2cqw 2.2cqw rgba(0,0,0,.5), inset 0 0.2cqw 0 rgba(255,255,255,.32)`,
    border: c.effect === "none" ? `0.14cqw solid ${c.accent}` : undefined,
  } as React.CSSProperties;
  if (c.effect === "none") {
    badgeStyle.background = hexToRgbString(c.bg, 0.88);
  } else if (c.effect === "rounded") {
    badgeStyle.boxShadow = `0 1.2cqw 2.2cqw rgba(0,0,0,.5), inset 0 0.2cqw 0 rgba(255,255,255,.32)`;
  }
  return (
    <div className={`ov-logo pos-${c.position}`} aria-hidden="true">
      <div className={`logo-lockup effect-${c.effect}`} style={{ "--logo-accent": c.accent } as React.CSSProperties}>
        <div className="logo-badge" style={badgeStyle}>
          <div className="logo-inner">
            {c.logoUrl ? (
              <img src={c.logoUrl} alt="" style={{ objectFit: contain ? "contain" : "cover", padding: contain ? "8%" : 0 }} />
            ) : (
              <span style={{ fontSize: `${sideQ * (c.effect === "orbit" ? 0.4 : 0.31)}cqw` }}>{monogram(c.name)}</span>
            )}
          </div>
        </div>
        {c.showName && (
          <div className="logo-name" style={{ fontSize: `${nameQ}cqw`, maxWidth: `${32.3 * sizeFactor}cqw` }}>
            <span>{c.name || "News Channel"}</span>
            <i style={{ background: c.accent, width: `${Math.min(32.3 * sizeFactor * 0.34, sideQ * 0.8).toFixed(2)}cqw`, height: `${Math.max(0.16, sideQ * 0.022).toFixed(2)}cqw` }} />
          </div>
        )}
      </div>
    </div>
  );
}

function TickerOverlay({ settings, barQ }: { settings: ProjectSettings; barQ: number }) {
  const t = settings.ticker;
  if (!t.enabled) return null;
  const text = (t.text || " ").replace(/\s+/g, " ").trim() || " ";
  const fsQ = t.fontSize / Q;
  const label = (t.showLabel ? t.label : "").trim().toUpperCase();
  const labelColor = estimatedTickerLabelColor(t.accent);
  const duration = tickerDuration(text, t.speed);
  const gapQ = fsQ * 1.15;
  const group = (
    <div className="ticker-group" style={{ gap: `${gapQ}cqw`, paddingRight: `${gapQ}cqw` }}>
      <span>{text}</span>
      <i className="ticker-diamond" style={{ background: t.accent, width: `${fsQ * 0.25}cqw`, height: `${fsQ * 0.25}cqw` }} />
    </div>
  );
  return (
    <div
      className={`ov-ticker ${t.position === "top" ? "tick-top" : "tick-bottom"}`}
      style={{ height: `${barQ}cqw`, background: hexToRgbString(t.bgColor, 0.95) }}
      aria-hidden="true"
    >
      <span className="ticker-accent" style={{ background: t.accent, height: `${Math.max(1, fsQ * 0.1)}cqw` }} />
      <div
        key={`${text}-${t.speed}-${t.direction}`}
        className="ticker-track"
        style={{
          color: t.textColor,
          fontSize: `${fsQ}cqw`,
          animationDuration: `${duration}s`,
          animationDirection: t.direction === "right" ? "reverse" : "normal",
        }}
      >
        {group}
        {group}
      </div>
      {label && (
        <div
          className="ticker-label"
          style={{
            background: t.accent,
            color: labelColor,
            fontSize: `${fsQ * 1.05}cqw`,
            padding: `0 ${fsQ * 0.8}cqw`,
            clipPath: "polygon(0 0, 100% 0, calc(100% - 0.6em) 100%, 0 100%)",
          }}
        >
          {label}
        </div>
      )}
    </div>
  );
}

function AdOverlay({ settings, topBarQ, bottomBarQ, time, total }: { settings: ProjectSettings; topBarQ: number; bottomBarQ: number; time: number; total: number }) {
  const ad = settings.adGif;
  if (!ad.enabled || !ad.url) return null;
  const start = Math.max(0, Math.min(ad.start, Math.max(0, total - 0.5)));
  const end = Math.min(total, start + ad.duration);
  if (time < start || time > end) return null;
  const m = 3.8;
  const style: React.CSSProperties = {
    width: `${ad.width}%`,
    opacity: ad.opacity / 100,
    borderRadius: "0.5cqw",
  };
  if (ad.position === "center") {
    style.left = "50%";
    style.top = "50%";
    style.transform = "translate(-50%, -50%)";
  } else {
    if (ad.position.endsWith("left")) style.left = `${m}cqw`;
    else style.right = `${m}cqw`;
    if (ad.position.startsWith("top")) style.top = `${m + topBarQ}cqw`;
    else style.bottom = `${m + bottomBarQ}cqw`;
  }
  return (
    <div className="ov-ad" style={style} aria-hidden="true">
      <img src={ad.url} alt="" />
    </div>
  );
}

function LowerThirdOverlay({ settings, W, H, time, total, barQ }: { settings: ProjectSettings; W: number; H: number; time: number; total: number; barQ: number }) {
  const lt = settings.lowerThird;
  if (!lt.enabled || lt.duration <= 0) return null;
  const start = Math.max(0, Math.min(lt.start, Math.max(0, total - 0.3)));
  const end = Math.min(total, start + lt.duration);
  if (time < start || time > end) return null;
  const ratio = lowerThirdRatio(W, H);
  const boxW = ratio * 1920;
  const contentX = 0.007 * 1920 + 0.03 * 1920;
  const contentW = boxW - contentX - 0.03 * 1920;
  const titleFit = fitTextLines(lt.title || " ", contentW, 57.6, 40.32, 2, 800, "Barlow");
  const kicker = (settings.channel.name || "").toUpperCase();
  const subLines = lt.subtitle ? clampTextLines(wrapTextRaw(lt.subtitle, contentW, 33.6, 500, "Barlow"), 2, contentW, 33.6, 500, "Barlow") : [];
  return (
    <div
      className={`ov-lower lt-${lt.position}`}
      style={{
        width: `${ratio * 100}%`,
        bottom: `${barQ + 5.5}cqw`,
        background: `linear-gradient(100deg, ${hexToRgbString(lt.bgColor, 0.96)} 0%, ${hexToRgbString(lt.bgColor, 0.9)} 100%)`,
        color: lt.textColor,
        borderRadius: "0.47cqw",
      }}
      aria-hidden="true"
    >
      <span className="lt-bar" style={{ background: lt.accentColor, width: "0.7cqw" }} />
      <span className="lt-topline" style={{ background: lt.accentColor, width: "12%" }} />
      <div className="lt-body">
        {kicker && (
          <div className="lt-kicker" style={{ color: lt.accentColor, fontSize: cssSize(25.92), lineHeight: 1.35, marginBottom: "0.6cqw" }}>
            {kicker}
          </div>
        )}
        <div className="lt-title" style={{ fontSize: cssSize(titleFit.size), lineHeight: 1.04 }}>
          {titleFit.lines.map((line, i) => (
            <div key={i}>{line || "\u00A0"}</div>
          ))}
        </div>
        {subLines.length > 0 && (
          <div className="lt-sub" style={{ fontSize: cssSize(33.6), lineHeight: 1.3, marginTop: "0.5cqw", opacity: 0.8 }}>
            {subLines.map((line, i) => (
              <div key={i}>{line || "\u00A0"}</div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function ClockOverlay({ settings, clockMs, timezone, tickerBottomBarQ }: { settings: ProjectSettings; clockMs: number; timezone: string; tickerBottomBarQ: number }) {
  const c = settings.clock;
  if (!c.enabled) return null;
  const pos = c.position;
  const style: React.CSSProperties = {
    background: hexToRgbString(c.bgColor, 0.92),
    color: c.textColor,
    fontSize: "3.8cqw",
  };
  const margin = 3.4;
  if (pos.startsWith("top")) style.top = `${margin}cqw`;
  else style.bottom = `${margin + tickerBottomBarQ + (tickerBottomBarQ ? 1.2 : 0)}cqw`;
  if (pos.endsWith("left")) style.left = `${margin}cqw`;
  else style.right = `${margin}cqw`;
  const timeStr = formatClock(clockMs, timezone, c.format, c.showSeconds);
  const dateStr = c.showDate ? formatClockDate(clockMs, timezone) : "";
  return (
    <div className={`ov-clock ${pos}`} style={style} aria-hidden="true">
      <div className="clock-time" style={{ color: c.textColor }}>{timeStr}</div>
      {c.showDate && <div className="clock-date" style={{ color: c.textColor }}>{dateStr}</div>}
    </div>
  );
}

export default function StagePreview(props: Props) {
  const { settings, width, height, time, phase, clockMs, timezone, videoRef, videoError, onVideoError, onLoadedMetadata, watermark, uploadingVideo, onPickVideo } = props;
  const showIntro = phase === "intro" && settings.intro.enabled;
  const showOutro = phase === "outro" && settings.outro.enabled;
  const showVideoArea = !showIntro && !showOutro;
  const hasVideo = Boolean(settings.video.url) && !videoError;
  const showFallback = showVideoArea && !hasVideo;
  const tl = useMemo(() => {
    const introDur = settings.intro.enabled ? settings.intro.duration : 0;
    const outroDur = settings.outro.enabled ? settings.outro.duration : 0;
    let videoDur = 12;
    if (settings.video.url) {
      const known = settings.video.duration > 0 ? settings.video.duration : Math.max(0.5, settings.video.trimEnd);
      const trimStart = Math.min(Math.max(0, settings.video.trimStart), Math.max(0, known - 0.5));
      videoDur = Math.max(0.5, Math.min(settings.video.trimEnd - trimStart, Math.max(0.5, known - trimStart)));
    }
    return { total: introDur + videoDur + outroDur };
  }, [settings]);

  const tickerFsQ = settings.ticker.fontSize / Q;
  const tickerBarQ = settings.ticker.enabled ? tickerFsQ * 2.6 : 0;
  const tickerTopBarQ = settings.ticker.enabled && settings.ticker.position === "top" ? tickerBarQ : 0;
  const tickerBottomBarQ = settings.ticker.enabled && settings.ticker.position === "bottom" ? tickerBarQ : 0;

  return (
    <div
      className="stage"
      style={{ "--ar": width / height, background: "#050a12" } as React.CSSProperties}
    >
      <BroadcastCardSafe settings={settings} phase={phase} />

      <video
        ref={videoRef}
        className="stage-video"
        src={settings.video.url || undefined}
        style={{ objectFit: settings.video.fit, opacity: showVideoArea && hasVideo ? 1 : 0 }}
        playsInline
        preload="metadata"
        onError={onVideoError}
        onLoadedMetadata={onLoadedMetadata}
      />

      {showFallback && (
        <div className="stage-fallback">
          <div className="fallback-grid" />
          <div className="fallback-glow a" />
          <div className="fallback-glow b" />
          <div className="fallback-content">
            {uploadingVideo ? (
              <>
                <UploadCloud size={30} />
                <b>Importing your video…</b>
                <span>Keep this tab open while the file uploads.</span>
              </>
            ) : videoError ? (
              <>
                <ImageOff size={30} />
                <b>Preview is not available for this file</b>
                <span>Export still works on the server. For preview, import an MP4 or WebM file.</span>
              </>
            ) : (
              <>
                <Film size={30} />
                <b>No video imported yet</b>
                <span>The server renders a studio backdrop. Import a video for your full bulletin.</span>
                {onPickVideo && (
                  <button type="button" className="btn btn-primary btn-sm" onClick={onPickVideo}>
                    <UploadCloud size={15} /> Import video
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}

      <LogoOverlay settings={settings} />
      <TickerOverlay settings={settings} barQ={tickerBarQ} />
      <AdOverlay settings={settings} topBarQ={tickerTopBarQ} bottomBarQ={tickerBottomBarQ} time={time} total={tl.total} />
      <LowerThirdOverlay settings={settings} W={width} H={height} time={time} total={tl.total} barQ={tickerBottomBarQ} />
      <ClockOverlay settings={settings} clockMs={clockMs} timezone={timezone} tickerBottomBarQ={tickerBottomBarQ} />
      {watermark && (
        <div className="ov-watermark" style={{ bottom: `${2.2 + tickerBottomBarQ}cqw`, right: "2.2cqw" }}>
          <i style={{ background: settings.channel.accent }} /> MADE WITH NEWSFORGE
        </div>
      )}
    </div>
  );
}

function BroadcastCardSafe({ settings, phase }: { settings: ProjectSettings; phase: Phase }) {
  if (phase === "intro" && settings.intro.enabled) return <BroadcastCard cfg={settings.intro} variant="intro" />;
  if (phase === "outro" && settings.outro.enabled) return <BroadcastCard cfg={settings.outro} variant="outro" />;
  return null;
}

