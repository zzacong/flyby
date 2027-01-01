import type { ThemeMode, TimelineFrameState, TripStop } from "../types";
import { formatStopTime } from "../types";
import type { ProjectedPoint } from "./globeRenderer";
import { haversineDistanceKm } from "./timeline";

export interface HudRenderParams {
  title: string;
  stops: TripStop[];
  frame: TimelineFrameState;
  theme: ThemeMode;
  projectToScreen: (lat: number, lng: number, altitude?: number) => ProjectedPoint;
  showSafeZones?: boolean;
}

// ── Constants & helpers ─────────────────────────────────────────────────────

const SANS_FONT_STACK =
  '"Plus Jakarta Sans", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
const MONO_FONT_STACK =
  '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
const EMOJI_FONT_STACK = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

const REELS_SAFE_TOP = 0.14;
const REELS_SAFE_BOTTOM = 0.24;
const REELS_SAFE_RIGHT = 0.16;

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  if (edge1 <= edge0) return value >= edge1 ? 1 : 0;
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function easeOutCubic(t: number): number {
  const x = clamp(t, 0, 1);
  return 1 - (1 - x) ** 3;
}

function fontString(weight: number, sizePx: number, stack = SANS_FONT_STACK): string {
  return `${weight} ${sizePx}px ${stack}`;
}

function setLetterSpacing(ctx: CanvasRenderingContext2D, value: string): void {
  if ("letterSpacing" in ctx) {
    const spacingCtx = ctx as CanvasRenderingContext2D & { letterSpacing: string };
    spacingCtx.letterSpacing = value;
  }
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function formatDistanceKm(distanceKm: number): string {
  const safe = Number.isFinite(distanceKm) ? Math.max(0, distanceKm) : 0;
  return Math.round(safe).toLocaleString("en-US");
}

function fitFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  weight: number,
  baseSize: number,
  minSize: number,
  maxWidth: number,
): number {
  ctx.font = fontString(weight, baseSize);
  const measured = ctx.measureText(text).width;
  if (measured <= maxWidth || measured <= 0) return baseSize;
  return Math.max(minSize, baseSize * (maxWidth / measured));
}

function joinedLabel(flag: string, label: string): string {
  const cleanFlag = flag.trim();
  const cleanLabel = label.trim();
  if (cleanFlag && cleanLabel) return `${cleanFlag} ${cleanLabel}`;
  return cleanLabel || cleanFlag;
}

function padStopNumber(value: number): string {
  return String(Math.max(0, value)).padStart(2, "0");
}

function pluralize(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

// ── Scrims ──────────────────────────────────────────────────────────────────

function drawTopScrim(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  theme: ThemeMode,
): void {
  const stop = height * 0.22;
  const gradient = ctx.createLinearGradient(0, 0, 0, stop);
  if (theme === "night") {
    gradient.addColorStop(0, "rgba(2, 6, 16, 0.46)");
    gradient.addColorStop(0.55, "rgba(2, 6, 16, 0.16)");
    gradient.addColorStop(1, "rgba(2, 6, 16, 0)");
  } else {
    gradient.addColorStop(0, "rgba(2, 8, 20, 0.4)");
    gradient.addColorStop(0.55, "rgba(2, 8, 20, 0.12)");
    gradient.addColorStop(1, "rgba(2, 8, 20, 0)");
  }
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, stop);
}

function drawBottomScrim(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  alpha: number,
): void {
  if (alpha <= 0.001) return;
  const start = height * 0.58;
  const gradient = ctx.createLinearGradient(0, start, 0, height);
  gradient.addColorStop(0, "rgba(4, 8, 18, 0)");
  gradient.addColorStop(0.6, `rgba(4, 8, 18, ${(0.72 * alpha).toFixed(4)})`);
  gradient.addColorStop(1, `rgba(4, 8, 18, ${(0.9 * alpha).toFixed(4)})`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, start, width, height - start);
}

// ── Detail stack model ──────────────────────────────────────────────────────

interface HeadlinePart {
  text: string;
  weight: number;
  color: string;
}

interface DetailStackModel {
  eyebrowLeft: string;
  eyebrowRight: string;
  flag: string;
  headline: HeadlinePart[];
  dateLabel: string;
  statsText: string;
}

interface DetailStackOptions {
  alpha: number;
  detailAlpha: number;
  detailReveal: number;
  slideY: number;
}

function normalizedTitle(title: string, fallback: string): string {
  const trimmed = title.trim();
  return trimmed ? trimmed.toUpperCase() : fallback;
}

function buildStopModel(
  stop: TripStop,
  title: string,
  stopNumber: number,
  totalStops: number,
  completedLegs: number,
  distanceKm: number,
): DetailStackModel {
  const name = stop.name.trim();
  const country = stop.country.trim();

  let headline: HeadlinePart[];
  if (stop.isCity && name && country && name !== country) {
    headline = [
      { text: `${name}, `, weight: 800, color: "#FFFFFF" },
      { text: country, weight: 600, color: "rgba(226, 232, 240, 0.72)" },
    ];
  } else {
    const label = country || name;
    headline = label ? [{ text: label, weight: 800, color: "#FFFFFF" }] : [];
  }

  return {
    eyebrowLeft: `${padStopNumber(stopNumber)} / ${padStopNumber(totalStops)}`,
    eyebrowRight: normalizedTitle(title, "TRIP"),
    flag: stop.flag.trim(),
    headline,
    dateLabel: formatStopTime(stop),
    statsText: `${pluralize(completedLegs, "flight", "flights")} · ${formatDistanceKm(distanceKm)} km`,
  };
}

interface OutroStats {
  countries: number;
  flights: number;
  distanceKm: number;
}

function computeOutroStats(stops: TripStop[], frame: TimelineFrameState): OutroStats {
  const isoList =
    frame.visitedIsoNumerics.length > 0
      ? frame.visitedIsoNumerics
      : stops.map((stop) => stop.isoNumeric);
  const countries = new Set(isoList.filter((iso) => iso.trim().length > 0)).size;

  let distanceKm = Number.isFinite(frame.cumulativeDistanceKm) ? frame.cumulativeDistanceKm : 0;
  if (distanceKm <= 0) {
    distanceKm = 0;
    for (let i = 0; i < stops.length - 1; i++) {
      const from = stops[i];
      const to = stops[i + 1];
      if (from && to) distanceKm += haversineDistanceKm(from, to);
    }
  }

  return {
    countries,
    flights: Math.max(0, stops.length - 1),
    distanceKm,
  };
}

function buildOutroModel(
  title: string,
  stops: TripStop[],
  frame: TimelineFrameState,
): DetailStackModel {
  const stats = computeOutroStats(stops, frame);
  const headlineText = title.trim() || "Trip Summary";
  const countryLabel = pluralize(stats.countries, "country", "countries");
  const flightLabel = pluralize(stats.flights, "flight", "flights");

  return {
    eyebrowLeft: "COMPLETE",
    eyebrowRight: normalizedTitle(title, "TRIP SUMMARY"),
    flag: "",
    headline: [{ text: headlineText, weight: 800, color: "#FFFFFF" }],
    dateLabel: "",
    statsText: `${countryLabel} · ${flightLabel} · ${formatDistanceKm(stats.distanceKm)} km`,
  };
}

// ── Detail stack drawing ────────────────────────────────────────────────────

function resolveHeadlineFontSize(
  ctx: CanvasRenderingContext2D,
  parts: HeadlinePart[],
  baseSize: number,
  minSize: number,
  maxWidth: number,
): number {
  if (parts.length === 0) return baseSize;
  ctx.save();
  setLetterSpacing(ctx, "0px");
  let total = 0;
  for (const part of parts) {
    ctx.font = fontString(part.weight, baseSize);
    total += ctx.measureText(part.text).width;
  }
  ctx.restore();
  if (total <= maxWidth || total <= 0) return baseSize;
  return Math.max(minSize, baseSize * (maxWidth / total));
}

function drawHeadline(
  ctx: CanvasRenderingContext2D,
  s: number,
  parts: HeadlinePart[],
  x: number,
  centerY: number,
  fontSize: number,
  maxWidth: number,
): void {
  ctx.save();
  setLetterSpacing(ctx, "0px");
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(2, 6, 23, 0.55)";
  ctx.shadowBlur = 12 * s;
  ctx.shadowOffsetY = 2 * s;

  const widths: number[] = [];
  let total = 0;
  for (const part of parts) {
    ctx.font = fontString(part.weight, fontSize);
    const width = ctx.measureText(part.text).width;
    widths.push(width);
    total += width;
  }

  const scale = total > maxWidth && total > 0 ? maxWidth / total : 1;
  let cursorX = x;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part) continue;
    const natural = widths[i] ?? 0;
    const drawWidth = natural * scale;
    ctx.font = fontString(part.weight, fontSize);
    ctx.fillStyle = part.color;
    if (scale < 1) {
      ctx.fillText(part.text, cursorX, centerY, drawWidth);
    } else {
      ctx.fillText(part.text, cursorX, centerY);
    }
    cursorX += drawWidth;
  }
  ctx.restore();
}

function drawDateLabel(
  ctx: CanvasRenderingContext2D,
  s: number,
  x: number,
  top: number,
  label: string,
  height: number,
  fontSize: number,
): void {
  ctx.save();
  setLetterSpacing(ctx, `${(0.02 * fontSize).toFixed(2)}px`);
  ctx.font = fontString(500, fontSize);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(226, 232, 240, 0.82)";
  ctx.shadowColor = "rgba(2, 6, 23, 0.55)";
  ctx.shadowBlur = 6 * s;
  ctx.shadowOffsetY = 1.5 * s;
  ctx.fillText(label, x, top + height / 2 + 0.5 * s);
  ctx.restore();
}

function drawStatsPill(
  ctx: CanvasRenderingContext2D,
  s: number,
  width: number,
  x: number,
  top: number,
  height: number,
  fontSize: number,
  text: string,
): void {
  const padX = 13 * s;
  const dotSize = 6 * s;
  const dotGap = 8 * s;
  const maxPillWidth = width - x * 2;

  ctx.save();
  setLetterSpacing(ctx, "0px");
  ctx.font = fontString(500, fontSize);
  const naturalTextWidth = ctx.measureText(text).width;
  const pillWidth = Math.min(maxPillWidth, padX * 2 + dotSize + dotGap + naturalTextWidth);
  const textMaxWidth = Math.max(1, pillWidth - padX * 2 - dotSize - dotGap);
  const radius = height / 2;
  const centerY = top + height / 2;

  ctx.save();
  ctx.shadowColor = "rgba(2, 6, 23, 0.38)";
  ctx.shadowBlur = 16 * s;
  ctx.shadowOffsetY = 6 * s;
  ctx.fillStyle = "rgba(10, 14, 24, 0.72)";
  roundedRectPath(ctx, x, top, pillWidth, height, radius);
  ctx.fill();
  ctx.restore();

  const sheen = ctx.createLinearGradient(0, top, 0, top + height);
  sheen.addColorStop(0, "rgba(255, 255, 255, 0.09)");
  sheen.addColorStop(0.55, "rgba(255, 255, 255, 0)");
  ctx.fillStyle = sheen;
  roundedRectPath(ctx, x, top, pillWidth, height, radius);
  ctx.fill();

  ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
  ctx.lineWidth = Math.max(1, 1 * s);
  roundedRectPath(ctx, x, top, pillWidth, height, radius);
  ctx.stroke();

  const dotCenterX = x + padX + dotSize / 2;
  ctx.save();
  ctx.shadowColor = "rgba(249, 115, 22, 0.9)";
  ctx.shadowBlur = 8 * s;
  ctx.fillStyle = "#F97316";
  ctx.beginPath();
  ctx.arc(dotCenterX, centerY, dotSize / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.font = fontString(500, fontSize);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#F4F4F5";
  ctx.fillText(text, dotCenterX + dotSize / 2 + dotGap, centerY + 0.5 * s, textMaxWidth);
  ctx.restore();
}

function drawEyebrow(
  ctx: CanvasRenderingContext2D,
  s: number,
  leftText: string,
  rightText: string,
  x: number,
  centerY: number,
  fontSize: number,
  rightLimit: number,
): void {
  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(2, 6, 23, 0.55)";
  ctx.shadowBlur = 8 * s;
  ctx.shadowOffsetY = 1.5 * s;

  let cursorX = x;
  ctx.font = fontString(700, fontSize, MONO_FONT_STACK);
  setLetterSpacing(ctx, `${(0.35 * s).toFixed(2)}px`);
  ctx.fillStyle = "rgba(255, 255, 255, 0.94)";
  const leftWidth = ctx.measureText(leftText).width;
  ctx.fillText(leftText, cursorX, centerY + 0.5 * s);
  cursorX += leftWidth;

  const dotRadius = 2.5 * s;
  const dotGap = 7 * s;
  const dotCenterX = cursorX + dotGap + dotRadius;
  ctx.save();
  ctx.shadowColor = "rgba(245, 158, 11, 0.95)";
  ctx.shadowBlur = 8 * s;
  ctx.fillStyle = "#F59E0B";
  ctx.beginPath();
  ctx.arc(dotCenterX, centerY, dotRadius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  cursorX = dotCenterX + dotRadius + dotGap;

  // Letter-spacing is wide, so budget one trailing tracking step of slack.
  const tracking = 1.1 * s;
  const available = Math.max(0, rightLimit - cursorX - tracking);
  const right = rightText.trim();
  if (right && available > 1) {
    let size = fontSize;
    ctx.save();
    ctx.shadowColor = "rgba(2, 6, 23, 0.55)";
    ctx.shadowBlur = 8 * s;
    ctx.shadowOffsetY = 1.5 * s;
    ctx.font = fontString(600, size, MONO_FONT_STACK);
    setLetterSpacing(ctx, `${tracking.toFixed(2)}px`);
    const measured = ctx.measureText(right).width;
    if (measured > available && measured > 0) {
      size = Math.max(fontSize * 0.8, size * (available / measured));
      ctx.font = fontString(600, size, MONO_FONT_STACK);
    }
    ctx.fillStyle = "rgba(255, 255, 255, 0.72)";
    ctx.fillText(right, cursorX, centerY + 0.5 * s, available);
    ctx.restore();
  }
  ctx.restore();
}

interface DetailStackLayout {
  marginX: number;
  statsHeight: number;
  statsFontSize: number;
  statsTop: number;
  fullDetailsTop: number;
  detailHeight: number;
  dateHeight: number;
  dateFontSize: number;
  headlineFontSize: number;
  headlineHeight: number;
  flagSize: number;
  flagHeight: number;
  eyebrowFontSize: number;
  eyebrowHeight: number;
  gapStats: number;
  gapHeadlineDate: number;
  gapFlagHeadline: number;
  gapEyebrow: number;
  maxContentWidth: number;
  hasFlag: boolean;
  hasDate: boolean;
  hasHeadline: boolean;
}

function measureDetailStack(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  s: number,
  model: DetailStackModel,
): DetailStackLayout {
  const marginX = 22 * s;
  const bottomPad = 26 * s;
  const statsHeight = 32 * s;
  const statsFontSize = 12.5 * s;
  const dateHeight = 17 * s;
  const dateFontSize = 13 * s;
  const headlineBase = 28 * s;
  const headlineMin = 18 * s;
  const flagSize = 30 * s;
  const flagHeight = flagSize * 1.08;
  const eyebrowFontSize = 11 * s;
  const eyebrowHeight = 14 * s;
  const gapStats = 8 * s;
  const gapHeadlineDate = 4 * s;
  const gapFlagHeadline = 2 * s;
  const gapEyebrow = 8 * s;
  const maxContentWidth = width - marginX * 2;

  const hasFlag = model.flag.trim().length > 0;
  const hasDate = model.dateLabel.trim().length > 0;
  const hasHeadline = model.headline.length > 0;

  const headlineFontSize = resolveHeadlineFontSize(
    ctx,
    model.headline,
    headlineBase,
    headlineMin,
    maxContentWidth,
  );
  const headlineHeight = Math.max(headlineFontSize * 1.16, 10 * s);

  const detailHeight =
    (hasFlag ? flagHeight + gapFlagHeadline : 0) +
    (hasHeadline ? headlineHeight : 0) +
    (hasDate ? gapHeadlineDate + dateHeight : 0);

  const statsTop = height - bottomPad - statsHeight;
  const fullDetailsTop = statsTop - gapStats - detailHeight;

  return {
    marginX,
    statsHeight,
    statsFontSize,
    statsTop,
    fullDetailsTop,
    detailHeight,
    dateHeight,
    dateFontSize,
    headlineFontSize,
    headlineHeight,
    flagSize,
    flagHeight,
    eyebrowFontSize,
    eyebrowHeight,
    gapStats,
    gapHeadlineDate,
    gapFlagHeadline,
    gapEyebrow,
    maxContentWidth,
    hasFlag,
    hasDate,
    hasHeadline,
  };
}

function detailStackTopLimit(layout: DetailStackLayout): number {
  return (
    layout.fullDetailsTop -
    layout.gapEyebrow -
    layout.eyebrowHeight -
    layout.gapEyebrow
  );
}

function drawDetailStack(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  s: number,
  model: DetailStackModel,
  options: DetailStackOptions,
): void {
  const alpha = clamp(options.alpha, 0, 1);
  if (alpha <= 0.001) return;
  const detailAlpha = clamp(options.detailAlpha, 0, 1);
  const reveal = clamp(options.detailReveal, 0, 1);

  const layout = measureDetailStack(ctx, width, height, s, model);
  const {
    marginX,
    statsHeight,
    statsFontSize,
    statsTop,
    fullDetailsTop,
    detailHeight,
    dateHeight,
    dateFontSize,
    headlineFontSize,
    headlineHeight,
    flagSize,
    flagHeight,
    eyebrowFontSize,
    eyebrowHeight,
    gapStats,
    gapHeadlineDate,
    gapFlagHeadline,
    gapEyebrow,
    maxContentWidth,
    hasFlag,
    hasDate,
    hasHeadline,
  } = layout;

  const detailShift = (1 - reveal) * (detailHeight + gapStats);
  const currentDetailsTop = fullDetailsTop + detailShift;
  const eyebrowBottom = currentDetailsTop - gapEyebrow;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(0, options.slideY);

  if (detailHeight > 0 && detailAlpha > 0.001) {
    ctx.save();
    // Clip above the stats pill so collapsed details slide out from behind it.
    ctx.beginPath();
    ctx.rect(0, -height, width, statsTop + height);
    ctx.clip();
    ctx.globalAlpha = clamp(alpha * detailAlpha, 0, 1);
    ctx.translate(0, detailShift);

    let cursorY = fullDetailsTop;
    if (hasFlag) {
      const flagCenterY = cursorY + flagHeight / 2;
      ctx.save();
      ctx.font = fontString(400, flagSize, EMOJI_FONT_STACK);
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.shadowColor = "rgba(2, 6, 23, 0.45)";
      ctx.shadowBlur = 8 * s;
      ctx.shadowOffsetY = 2 * s;
      ctx.fillStyle = "#FFFFFF";
      ctx.fillText(model.flag.trim(), marginX, flagCenterY);
      ctx.restore();
      cursorY += flagHeight + gapFlagHeadline;
    }

    if (hasHeadline) {
      const headlineCenterY = cursorY + headlineHeight / 2;
      drawHeadline(
        ctx,
        s,
        model.headline,
        marginX,
        headlineCenterY,
        headlineFontSize,
        maxContentWidth,
      );
      cursorY += headlineHeight;
    }

    if (hasDate) {
      drawDateLabel(
        ctx,
        s,
        marginX,
        cursorY + gapHeadlineDate,
        model.dateLabel.trim(),
        dateHeight,
        dateFontSize,
      );
    }
    ctx.restore();
  }

  drawEyebrow(
    ctx,
    s,
    model.eyebrowLeft,
    model.eyebrowRight,
    marginX,
    eyebrowBottom - eyebrowHeight / 2,
    eyebrowFontSize,
    width - marginX,
  );

  drawStatsPill(ctx, s, width, marginX, statsTop, statsHeight, statsFontSize, model.statsText);

  ctx.restore();
}

// ── On-map city pill + arrival callout ─────────────────────────────────────

function drawCityPill(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  s: number,
  stop: TripStop,
  anchor: ProjectedPoint,
  alpha: number,
  bottomLimit: number,
): void {
  if (alpha <= 0.001) return;
  if (!anchor.visible) return;
  if (
    anchor.x < -width * 0.12 ||
    anchor.x > width * 1.12 ||
    anchor.y < -height * 0.12 ||
    anchor.y > height * 1.12
  ) {
    return;
  }

  const text = joinedLabel(stop.flag, stop.name);
  if (!text) return;

  const margin = 14 * s;
  const dotSize = 5 * s;
  const dotGap = 8 * s;
  const padX = 15 * s;
  const pillHeight = 36 * s;
  const radius = pillHeight / 2;
  const maxPillWidth = width - margin * 2;
  const textMaxWidth = Math.max(20 * s, maxPillWidth - padX * 2 - dotSize - dotGap);
  const fontSize = fitFontSize(ctx, text, 700, 15.5 * s, 10.5 * s, textMaxWidth);

  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);
  setLetterSpacing(ctx, "0px");
  ctx.font = fontString(700, fontSize);
  const textWidth = Math.min(textMaxWidth, ctx.measureText(text).width);
  const pillWidth = Math.min(maxPillWidth, padX * 2 + dotSize + dotGap + textWidth);

  const halfPill = pillWidth / 2;
  const minCenterX = margin + halfPill;
  const maxCenterX = width - margin - halfPill;
  const centerX = clamp(
    anchor.x,
    Math.min(minCenterX, maxCenterX),
    Math.max(minCenterX, maxCenterX),
  );

  const minCenterY = height * 0.205 + radius;
  const maxCenterY = Math.min(height * 0.56, bottomLimit - radius - 8 * s);
  const centerY = clamp(
    anchor.y - 26 * s - radius,
    Math.min(minCenterY, maxCenterY),
    Math.max(minCenterY, maxCenterY),
  );

  const left = centerX - halfPill;
  const top = centerY - radius;
  const right = left + pillWidth;
  const bottom = top + pillHeight;

  // Pill body with soft elevation shadow.
  ctx.save();
  ctx.shadowColor = "rgba(2, 6, 23, 0.45)";
  ctx.shadowBlur = 18 * s;
  ctx.shadowOffsetY = 7 * s;
  ctx.fillStyle = "rgba(15, 23, 42, 0.82)";
  roundedRectPath(ctx, left, top, pillWidth, pillHeight, radius);
  ctx.fill();
  ctx.restore();

  // Frosted top sheen.
  const sheen = ctx.createLinearGradient(0, top, 0, bottom);
  sheen.addColorStop(0, "rgba(255, 255, 255, 0.14)");
  sheen.addColorStop(0.5, "rgba(255, 255, 255, 0.04)");
  sheen.addColorStop(1, "rgba(255, 255, 255, 0)");
  ctx.fillStyle = sheen;
  roundedRectPath(ctx, left, top, pillWidth, pillHeight, radius);
  ctx.fill();

  // Pointer caret aimed at the pin.
  const caretX = clamp(anchor.x, left + radius * 0.8, right - radius * 0.8);
  ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
  ctx.beginPath();
  ctx.moveTo(caretX - 6.5 * s, bottom - 1.2 * s);
  ctx.lineTo(caretX + 6.5 * s, bottom - 1.2 * s);
  ctx.lineTo(caretX, bottom + 7 * s);
  ctx.closePath();
  ctx.fill();

  // Border.
  ctx.strokeStyle = "rgba(255, 255, 255, 0.2)";
  ctx.lineWidth = Math.max(1, 1.2 * s);
  roundedRectPath(ctx, left, top, pillWidth, pillHeight, radius);
  ctx.stroke();

  // Amber beacon dot.
  const dotCenterX = left + padX + dotSize / 2;
  ctx.save();
  ctx.shadowColor = "rgba(251, 191, 36, 0.85)";
  ctx.shadowBlur = 7 * s;
  ctx.fillStyle = "#FBBF24";
  ctx.beginPath();
  ctx.arc(dotCenterX, centerY, dotSize / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Label.
  ctx.font = fontString(700, fontSize);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(2, 6, 23, 0.4)";
  ctx.shadowBlur = 4 * s;
  ctx.fillStyle = "#F8FAFC";
  ctx.fillText(text, dotCenterX + dotSize / 2 + dotGap, centerY + 0.5 * s, textMaxWidth);
  ctx.restore();
}

// ── On-map arrival callout ──────────────────────────────────────────────────

function drawArrivalCallout(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  s: number,
  anchor: ProjectedPoint,
  alpha: number,
  distanceKm: number,
  bottomLimit: number,
): void {
  if (alpha <= 0.001) return;
  if (!Number.isFinite(distanceKm) || distanceKm <= 0.5) return;
  if (!anchor.visible) return;
  if (
    anchor.x < -width * 0.12 ||
    anchor.x > width * 1.12 ||
    anchor.y < -height * 0.12 ||
    anchor.y > height * 1.12
  ) {
    return;
  }

  const text = `+${formatDistanceKm(distanceKm)} km`;
  const fontSize = 12 * s;
  const padX = 10 * s;
  const dotSize = 4.5 * s;
  const dotGap = 6 * s;
  const pillHeight = 24 * s;
  const radius = pillHeight / 2;
  const margin = 14 * s;

  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);
  setLetterSpacing(ctx, "0px");
  ctx.font = fontString(700, fontSize);
  const textWidth = ctx.measureText(text).width;
  const pillWidth = padX * 2 + dotSize + dotGap + textWidth;
  const half = pillWidth / 2;
  const centerX = clamp(
    anchor.x,
    Math.min(margin + half, width - margin - half),
    Math.max(margin + half, width - margin - half),
  );
  const minCenterY = height * 0.2 + radius;
  const maxCenterY = Math.min(height * 0.62, bottomLimit - radius);
  const centerY = clamp(
    anchor.y + 26 * s + radius,
    Math.min(minCenterY, maxCenterY),
    Math.max(minCenterY, maxCenterY),
  );
  const left = centerX - half;
  const top = centerY - radius;

  ctx.save();
  ctx.shadowColor = "rgba(2, 6, 23, 0.4)";
  ctx.shadowBlur = 12 * s;
  ctx.shadowOffsetY = 4 * s;
  ctx.fillStyle = "rgba(10, 14, 24, 0.66)";
  roundedRectPath(ctx, left, top, pillWidth, pillHeight, radius);
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = "rgba(255, 255, 255, 0.18)";
  ctx.lineWidth = Math.max(1, 1 * s);
  roundedRectPath(ctx, left, top, pillWidth, pillHeight, radius);
  ctx.stroke();

  const dotCenterX = left + padX + dotSize / 2;
  ctx.save();
  ctx.shadowColor = "rgba(249, 115, 22, 0.8)";
  ctx.shadowBlur = 6 * s;
  ctx.fillStyle = "#F97316";
  ctx.beginPath();
  ctx.arc(dotCenterX, centerY, dotSize / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.font = fontString(700, fontSize);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#F8FAFC";
  ctx.fillText(text, dotCenterX + dotSize / 2 + dotGap, centerY + 0.5 * s);
  ctx.restore();
}

// ── Reels safe-zone guides (preview only) ───────────────────────────────────

function drawGuideBadge(
  ctx: CanvasRenderingContext2D,
  s: number,
  text: string,
  x: number,
  y: number,
  rotation: number,
  align: "left" | "center",
): void {
  ctx.save();
  ctx.font = fontString(800, 8 * s);
  setLetterSpacing(ctx, `${(0.8 * s).toFixed(2)}px`);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const textWidth = ctx.measureText(text).width;
  const pillHeight = 16 * s;
  const pillWidth = textWidth + 17 * s;
  ctx.translate(x + (align === "left" ? pillWidth / 2 : 0), y);
  ctx.rotate(rotation);
  ctx.fillStyle = "rgba(2, 8, 20, 0.72)";
  roundedRectPath(ctx, -pillWidth / 2, -pillHeight / 2, pillWidth, pillHeight, pillHeight / 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
  ctx.lineWidth = Math.max(1, 1 * s);
  roundedRectPath(ctx, -pillWidth / 2, -pillHeight / 2, pillWidth, pillHeight, pillHeight / 2);
  ctx.stroke();
  ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
  ctx.fillText(text, 0, 0.5 * s);
  ctx.restore();
}

function drawSafeZones(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  s: number,
): void {
  const topY = height * REELS_SAFE_TOP;
  const bottomY = height * (1 - REELS_SAFE_BOTTOM);
  const rightX = width * (1 - REELS_SAFE_RIGHT);

  ctx.save();

  // Subtle tint over the UI-excluded bands.
  ctx.fillStyle = "rgba(2, 8, 20, 0.14)";
  ctx.fillRect(0, 0, width, topY);
  ctx.fillRect(0, bottomY, width, height - bottomY);
  ctx.fillRect(rightX, topY, width - rightX, bottomY - topY);

  ctx.strokeStyle = "rgba(255, 255, 255, 0.68)";
  ctx.lineWidth = Math.max(1, 1 * s);
  ctx.setLineDash([6 * s, 5 * s]);
  ctx.shadowColor = "rgba(2, 6, 23, 0.6)";
  ctx.shadowBlur = 3 * s;
  ctx.beginPath();
  ctx.moveTo(0, topY);
  ctx.lineTo(width, topY);
  ctx.moveTo(0, bottomY);
  ctx.lineTo(width, bottomY);
  ctx.moveTo(rightX, 0);
  ctx.lineTo(rightX, height);
  ctx.stroke();
  ctx.restore();

  drawGuideBadge(ctx, s, "REELS TOP 14%", 10 * s, topY - 11 * s, 0, "left");
  drawGuideBadge(ctx, s, "REELS BOTTOM 24%", 10 * s, bottomY - 11 * s, 0, "left");
  drawGuideBadge(ctx, s, "REELS UI 16%", rightX + 19 * s, height * 0.4, Math.PI / 2, "center");
}

// ── Public entry point ──────────────────────────────────────────────────────

export function renderHudOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  params: HudRenderParams,
): void {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;

  const { title, stops, frame, theme, projectToScreen, showSafeZones } = params;
  const s = width / 360;

  ctx.save();
  ctx.clearRect(0, 0, width, height);

  const activeStop = frame.activeStopIndex >= 0 ? stops[frame.activeStopIndex] : undefined;
  const totalStops = Math.max(1, stops.length);

  drawTopScrim(ctx, width, height, theme);

  if (frame.phase === "stop" && activeStop) {
    const hasIncomingFlight = frame.legIndex >= 0;
    const fadeOut = 1 - smoothstep(0.88, 1, frame.pauseProgress);
    const fadeIn = hasIncomingFlight ? 1 : smoothstep(0, 0.16, frame.pauseProgress);
    const stopAlpha = fadeIn * fadeOut;

    drawBottomScrim(ctx, width, height, stopAlpha);

    const model = buildStopModel(
      activeStop,
      title,
      frame.activeStopIndex + 1,
      totalStops,
      frame.completedLegs,
      frame.cumulativeDistanceKm,
    );
    drawDetailStack(ctx, width, height, s, model, {
      alpha: stopAlpha,
      detailAlpha: stopAlpha,
      detailReveal: 1,
      slideY: (1 - easeOutCubic(stopAlpha)) * 10 * s,
    });

    if (stopAlpha > 0.001) {
      const bottomLimit = detailStackTopLimit(measureDetailStack(ctx, width, height, s, model));
      const anchor = projectToScreen(activeStop.lat, activeStop.lng, 0.01);
      drawCityPill(ctx, width, height, s, activeStop, anchor, stopAlpha, bottomLimit);
      drawArrivalCallout(
        ctx,
        width,
        height,
        s,
        anchor,
        stopAlpha,
        frame.activeLegDistanceKm,
        bottomLimit,
      );
    }
  } else if (frame.phase === "flight" && activeStop) {
    const baseAlpha = smoothstep(0, 0.08, frame.legProgress);
    const detailProgress = smoothstep(0.78, 0.94, frame.legProgress);

    drawBottomScrim(ctx, width, height, baseAlpha);

    const model = buildStopModel(
      activeStop,
      title,
      frame.activeStopIndex + 1,
      totalStops,
      frame.completedLegs,
      frame.cumulativeDistanceKm,
    );

    if (baseAlpha > 0.001) {
      drawDetailStack(ctx, width, height, s, model, {
        alpha: baseAlpha,
        detailAlpha: detailProgress,
        detailReveal: detailProgress,
        slideY: 0,
      });
    }

    if (frame.legProgress > 0.88) {
      const arrivalAlpha = smoothstep(0.88, 0.965, frame.legProgress);
      if (arrivalAlpha > 0.001) {
        const bottomLimit = detailStackTopLimit(measureDetailStack(ctx, width, height, s, model));
        const anchor = projectToScreen(activeStop.lat, activeStop.lng, 0.01);
        drawCityPill(ctx, width, height, s, activeStop, anchor, arrivalAlpha, bottomLimit);
        drawArrivalCallout(
          ctx,
          width,
          height,
          s,
          anchor,
          arrivalAlpha,
          frame.activeLegDistanceKm,
          bottomLimit,
        );
      }
    }
  } else if (frame.phase === "outro") {
    const fade = smoothstep(0.08, 0.42, frame.outroProgress);
    if (fade > 0.001) {
      drawBottomScrim(ctx, width, height, fade);
      const model = buildOutroModel(title, stops, frame);
      drawDetailStack(ctx, width, height, s, model, {
        alpha: fade,
        detailAlpha: fade,
        detailReveal: 1,
        slideY: (1 - easeOutCubic(fade)) * 14 * s,
      });
    }
  }

  if (showSafeZones) {
    drawSafeZones(ctx, width, height, s);
  }

  ctx.restore();
}
