import React, { useMemo } from "react";
import { Film, ImageOff, UploadCloud } from "lucide-react";
import type { ProjectSettings } from "../../types";
import { estimatedTickerLabelColor, formatClock, formatClockDate, hexToRgbString, lowerThirdRatio } from "../../lib/format";
import { clampLines as clampTextLines, fitLines as fitTextLines, tickerDuration, wrapRaw as wrapTextRaw } from "../../lib/text";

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
    background: "transparent",
    borderRadius: c.effect === "orbit" ? "50%" : "0",
    boxShadow:
      c.effect === "glow"
        ? `0 0 3.2cqw ${c.accent}, 0 0 1.3cqw color-mix(in srgb, ${c.accent} 70%, #ffffff)`
        : "none",
    border: "none",
  } as React.CSSProperties;
  return (
    <div className={`ov-logo pos-${c.position}`} aria-hidden="true">
      <div className={`logo-lockup effect-${c.effect}`} style={{ "--logo-accent": c.accent } as React.CSSProperties}>
        <div className="logo-badge" style={badgeStyle}>
          <div className="logo-inner">
            {c.logoUrl ? (
              <img src={c.logoUrl} alt="" style={{ objectFit: contain ? "contain" : "cover", padding: contain ? "8%" : 0 }} />
            ) : null}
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

function TickerOverlay({ ticker, barQ, offset = 0, leftInsetQ = 0, rightInsetQ = 0 }: { ticker: ProjectSettings["ticker"]; barQ: number; offset?: number; leftInsetQ?: number; rightInsetQ?: number }) {
  const t = ticker;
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
      style={{ height: `${barQ}cqw`, background: hexToRgbString(t.bgColor, 0.95), ...(t.position === "top" ? { top: `${offset}cqw` } : { bottom: `${offset}cqw` }), ...(leftInsetQ ? { left: `${leftInsetQ}cqw` } : {}), ...(rightInsetQ ? { right: `${rightInsetQ}cqw` } : {}) }}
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

type TickerClockBox = { side: "left" | "right"; position: "top" | "bottom"; widthQ: number; heightQ: number };

function ClockOverlay({ settings, clockMs, timezone, tickerBottomBarQ, tickerClock }: { settings: ProjectSettings; clockMs: number; timezone: string; tickerBottomBarQ: number; tickerClock: TickerClockBox | null }) {
  const c = settings.clock;
  if (!c.enabled) return null;
  const timeStr = formatClock(clockMs, timezone, c.format, c.showSeconds);
  const dateStr = c.showDate ? formatClockDate(clockMs, timezone) : "";
  if (tickerClock) {
    const timeFsQ = timeStr.length > 8 ? 3.7 : 4.5;
    const accent = settings.ticker.accent;
    const style: React.CSSProperties = {
      width: `${tickerClock.widthQ}cqw`,
      height: `${tickerClock.heightQ}cqw`,
      background: hexToRgbString(c.bgColor, 0.96),
      color: c.textColor,
      boxShadow: `inset ${tickerClock.side === "left" ? "-" : ""}0.42cqw 0 0 ${accent}, inset 0 0.16cqw 0 ${accent}`,
    };
    if (tickerClock.position === "top") style.top = "0";
    else style.bottom = "0";
    if (tickerClock.side === "left") style.left = "0";
    else style.right = "0";
    return (
      <div className={`ov-clock in-ticker ${tickerClock.side} ${tickerClock.position}`} style={style} aria-hidden="true">
        <div className="clock-time" style={{ color: c.textColor, fontSize: `${timeFsQ}cqw` }}>{timeStr}</div>
        {c.showDate && <div className="clock-date" style={{ color: c.textColor }}>{dateStr}</div>}
      </div>
    );
  }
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
  return (
    <div className={`ov-clock ${pos}`} style={style} aria-hidden="true">
      <div className="clock-time" style={{ color: c.textColor }}>{timeStr}</div>
      {c.showDate && <div className="clock-date" style={{ color: c.textColor }}>{dateStr}</div>}
    </div>
  );
}

export default function StagePreview(props: Props) {
  const { settings, width, height, time, phase, clockMs, timezone, videoRef, videoError, onVideoError, onLoadedMetadata, watermark, uploadingVideo, onPickVideo } = props;
  const introVideo = Boolean(settings.intro.enabled && settings.intro.url);
  const outroVideo = Boolean(settings.outro.enabled && settings.outro.url);
  const showIntro = phase === "intro" && introVideo;
  const showOutro = phase === "outro" && outroVideo;
  const showVideoArea = !showIntro && !showOutro;
  const hasVideo = Boolean(settings.video.url) && !videoError;
  const showFallback = showVideoArea && !hasVideo;
  const stageSrc = showIntro ? settings.intro.url! : showOutro ? settings.outro.url! : (settings.video.url || undefined);
  const stageFit = showIntro ? settings.intro.fit : showOutro ? settings.outro.fit : settings.video.fit;
  const stageHasVideo = showIntro || showOutro || (Boolean(settings.video.url) && !videoError);
  const tl = useMemo(() => {
    const introDur = settings.intro.enabled && settings.intro.url ? Math.max(0.5, (settings.intro.trimEnd > settings.intro.trimStart ? settings.intro.trimEnd - settings.intro.trimStart : settings.intro.duration) || 0) : 0;
    const outroDur = settings.outro.enabled && settings.outro.url ? Math.max(0.5, (settings.outro.trimEnd > settings.outro.trimStart ? settings.outro.trimEnd - settings.outro.trimStart : settings.outro.duration) || 0) : 0;
    let videoDur = 12;
    if (settings.video.url) {
      const known = settings.video.duration > 0 ? settings.video.duration : Math.max(0.5, settings.video.trimEnd);
      const trimStart = Math.min(Math.max(0, settings.video.trimStart), Math.max(0, known - 0.5));
      videoDur = Math.max(0.5, Math.min(settings.video.trimEnd - trimStart, Math.max(0.5, known - trimStart)));
    }
    return { total: introDur + videoDur + outroDur };
  }, [settings]);

  const tickerFsQ = settings.ticker.fontSize / Q;
  const firstTickerBarQ = settings.ticker.enabled ? tickerFsQ * 2.6 : 0;
  const firstTickerTopBarQ = settings.ticker.enabled && settings.ticker.position === "top" ? firstTickerBarQ : 0;
  const firstTickerBottomBarQ = settings.ticker.enabled && settings.ticker.position === "bottom" ? firstTickerBarQ : 0;
  const ticker2 = (settings as any).ticker2;
  const ticker2FsQ = ticker2?.enabled ? ticker2.fontSize / Q : 0;
  const secondTickerBarQ = ticker2?.enabled ? ticker2FsQ * 2.6 : 0;
  const secondTickerTopBarQ = ticker2?.enabled && ticker2.position === "top" ? secondTickerBarQ : 0;
  const secondTickerBottomBarQ = ticker2?.enabled && ticker2.position === "bottom" ? secondTickerBarQ : 0;
  const tickerTopBarQ = firstTickerTopBarQ + secondTickerTopBarQ;
  const tickerBottomBarQ = firstTickerBottomBarQ + secondTickerBottomBarQ;

  const showTickerClock = Boolean(settings.clock.enabled && settings.ticker.enabled && settings.ticker.showClock);
  const tickerClockSide = settings.ticker.clockSide === "right" ? "right" : "left";
  const firstTickerPos = settings.ticker.position;
  const stackAtFirstQ = firstTickerPos === "bottom" ? tickerBottomBarQ : tickerTopBarQ;
  const clockTimeLen = settings.clock.format === "12h" ? (settings.clock.showSeconds ? 11 : 8) : (settings.clock.showSeconds ? 8 : 5);
  const tickerClockWidthQ = clockTimeLen > 8 ? 21 : 18;
  const tickerClockHeightQ = Math.max(stackAtFirstQ, 7.8);
  const tickerClock: TickerClockBox | null = showTickerClock
    ? { side: tickerClockSide, position: firstTickerPos, widthQ: tickerClockWidthQ, heightQ: tickerClockHeightQ }
    : null;
  const insetForTicker = (position: string) => {
    if (!tickerClock || position !== firstTickerPos) return { left: 0, right: 0 };
    return tickerClockSide === "left"
      ? { left: tickerClockWidthQ, right: 0 }
      : { left: 0, right: tickerClockWidthQ };
  };
  const firstInset = insetForTicker(settings.ticker.position);
  const secondInset = insetForTicker(ticker2?.position || "bottom");

  return (
    <div
      className="stage"
      style={{ "--ar": width / height, background: "#050a12" } as React.CSSProperties}
    >
      <video
        ref={videoRef}
        className="stage-video"
        src={stageSrc}
        style={{ objectFit: stageFit, opacity: stageHasVideo ? 1 : 0 }}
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
      <TickerOverlay ticker={settings.ticker} barQ={firstTickerBarQ} offset={0} leftInsetQ={firstInset.left} rightInsetQ={firstInset.right} />
      {ticker2?.enabled && (
        <TickerOverlay ticker={ticker2} barQ={secondTickerBarQ} offset={ticker2.position === settings.ticker.position ? firstTickerBarQ : 0} leftInsetQ={secondInset.left} rightInsetQ={secondInset.right} />
      )}
      <AdOverlay settings={settings} topBarQ={tickerTopBarQ} bottomBarQ={tickerBottomBarQ} time={time} total={tl.total} />
      <LowerThirdOverlay settings={settings} W={width} H={height} time={time} total={tl.total} barQ={tickerBottomBarQ} />
      <ClockOverlay settings={settings} clockMs={clockMs} timezone={timezone} tickerBottomBarQ={tickerBottomBarQ} tickerClock={tickerClock} />
      {watermark && (
        <div className="ov-watermark" style={{ bottom: `${2.2 + tickerBottomBarQ}cqw`, right: "2.2cqw" }}>
          <i style={{ background: settings.channel.accent }} /> MADE WITH NEWSFORGE
        </div>
      )}
    </div>
  );
}
