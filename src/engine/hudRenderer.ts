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

interface OutroModel {
  title: string;
  flags: string[];
  overflowFlags: number;
  distanceText: string;
  countryValue: string;
  countryLabel: string;
  flightValue: string;
  flightLabel: string;
}

const MAX_OUTRO_FLAGS = 10;

function buildOutroModel(title: string, stops: TripStop[], frame: TimelineFrameState): OutroModel {
  const stats = computeOutroStats(stops, frame);
  const flags: string[] = [];
  const seen = new Set<string>();
  for (const stop of stops) {
    const flag = stop.flag.trim();
    if (!flag) continue;
    const key = stop.isoNumeric.trim() || stop.country.trim().toLowerCase() || flag;
    if (seen.has(key)) continue;
    seen.add(key);
    flags.push(flag);
  }
  const visibleFlags = flags.slice(0, MAX_OUTRO_FLAGS);

  return {
    title: title.trim() || "Trip Summary",
    flags: visibleFlags,
    overflowFlags: Math.max(0, flags.length - visibleFlags.length),
    distanceText: formatDistanceKm(stats.distanceKm),
    countryValue: String(stats.countries),
    countryLabel: stats.countries === 1 ? "country" : "countries",
    flightValue: String(stats.flights),
    flightLabel: stats.flights === 1 ? "flight" : "flights",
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
  return layout.fullDetailsTop - layout.gapEyebrow - layout.eyebrowHeight - layout.gapEyebrow;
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

// ── Outro layout ────────────────────────────────────────────────────────────

function progressReveal(progress: number, start: number, end: number): number {
  if (end <= start) return progress >= end ? 1 : 0;
  return easeOutCubic(clamp((progress - start) / (end - start), 0, 1));
}

function drawOutroHeader(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  s: number,
  model: OutroModel,
  progress: number,
): void {
  const centerX = width / 2;
  const maxWidth = width - 40 * s;
  const titleReveal = progressReveal(progress, 0.06, 0.32);
  const flagsReveal = progressReveal(progress, 0.14, 0.4);
  const titleCenterY = height * 0.145;
  const titleSize = fitFontSize(ctx, model.title, 800, 30 * s, 18 * s, maxWidth);

  if (titleReveal > 0.001) {
    ctx.save();
    ctx.globalAlpha = titleReveal;
    ctx.translate(0, (1 - titleReveal) * 10 * s);
    setLetterSpacing(ctx, "0px");
    ctx.font = fontString(800, titleSize);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "rgba(2, 6, 23, 0.65)";
    ctx.shadowBlur = 18 * s;
    ctx.shadowOffsetY = 3 * s;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillText(model.title, centerX, titleCenterY, maxWidth);
    ctx.restore();
  }

  if (flagsReveal <= 0.001) return;
  if (model.flags.length === 0 && model.overflowFlags === 0) return;

  const flagBaseSize = 18 * s;
  const gapBase = 8 * s;
  const overflowBaseSize = 13 * s;
  const overflowText = model.overflowFlags > 0 ? `+${model.overflowFlags}` : "";

  const measureRow = (flagSize: number, overflowSize: number, gap: number) => {
    ctx.save();
    ctx.font = fontString(400, flagSize, EMOJI_FONT_STACK);
    setLetterSpacing(ctx, "0px");
    const flagWidths = model.flags.map((flag) => ctx.measureText(flag).width);
    let overflowWidth = 0;
    if (overflowText) {
      ctx.font = fontString(600, overflowSize);
      overflowWidth = ctx.measureText(overflowText).width;
    }
    ctx.restore();
    const itemsWidth = flagWidths.reduce((sum, w) => sum + w, 0) + overflowWidth;
    const itemCount = model.flags.length + (overflowText ? 1 : 0);
    const total = itemsWidth + Math.max(0, itemCount - 1) * gap;
    return { flagWidths, overflowWidth, total };
  };

  let flagSize = flagBaseSize;
  let overflowSize = overflowBaseSize;
  let gap = gapBase;
  let row = measureRow(flagSize, overflowSize, gap);
  if (row.total > maxWidth && row.total > 0) {
    const scale = maxWidth / row.total;
    flagSize *= scale;
    overflowSize *= scale;
    gap *= scale;
    row = measureRow(flagSize, overflowSize, gap);
  }

  const flagCenterY = titleCenterY + titleSize * 0.5 + 10 * s + flagSize * 0.5;

  ctx.save();
  ctx.globalAlpha = flagsReveal;
  ctx.translate(0, (1 - flagsReveal) * 8 * s);
  let cursorX = centerX - row.total / 2;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(2, 6, 23, 0.5)";
  ctx.shadowBlur = 8 * s;
  ctx.shadowOffsetY = 1.5 * s;

  for (let i = 0; i < model.flags.length; i++) {
    const flag = model.flags[i];
    if (!flag) continue;
    ctx.font = fontString(400, flagSize, EMOJI_FONT_STACK);
    setLetterSpacing(ctx, "0px");
    ctx.fillStyle = "#FFFFFF";
    ctx.fillText(flag, cursorX, flagCenterY);
    cursorX += (row.flagWidths[i] ?? 0) + gap;
  }

  if (overflowText) {
    ctx.font = fontString(600, overflowSize);
    setLetterSpacing(ctx, "0px");
    ctx.fillStyle = "rgba(226, 232, 240, 0.78)";
    ctx.fillText(overflowText, cursorX, flagCenterY + 0.5 * s);
  }
  ctx.restore();
}

interface OutroStatColumn {
  value: string;
  label: string;
}

function drawOutroStatsStrip(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  s: number,
  model: OutroModel,
  progress: number,
): void {
  if (progress <= 0.19) return;

  const columns: OutroStatColumn[] = [
    { value: model.distanceText, label: "km flown" },
    { value: model.countryValue, label: model.countryLabel },
    { value: model.flightValue, label: model.flightLabel },
  ];
  const centerX = width / 2;
  const stripCenterY = height * 0.82;
  const maxStripWidth = width - 44 * s;
  const valueBaseSize = 22 * s;
  const labelBaseSize = 10.5 * s;
  const valueGap = 5 * s;
  const dividerHeight = 28 * s;
  const valueTracking = 0;
  const labelTracking = 0.06 * labelBaseSize;

  const measureAt = (text: string, weight: number, size: number, trackingPx: number) => {
    ctx.save();
    ctx.font = fontString(weight, size);
    setLetterSpacing(ctx, `${trackingPx.toFixed(2)}px`);
    const measured = ctx.measureText(text).width;
    ctx.restore();
    return measured;
  };

  let maxNaturalWidth = 0;
  for (const column of columns) {
    const valueWidth = measureAt(column.value, 800, valueBaseSize, valueTracking);
    const labelWidth = measureAt(column.label, 600, labelBaseSize, labelTracking);
    maxNaturalWidth = Math.max(maxNaturalWidth, valueWidth, labelWidth);
  }
  const columnWidth = Math.min(maxStripWidth / 3, Math.max(92 * s, maxNaturalWidth + 30 * s));
  const columnTextWidth = Math.max(1, columnWidth - 16 * s);

  let valueSize = valueBaseSize;
  let labelSize = labelBaseSize;
  for (const column of columns) {
    valueSize = Math.min(
      valueSize,
      fitFontSize(ctx, column.value, 800, valueBaseSize, 14 * s, columnTextWidth),
    );
    labelSize = Math.min(
      labelSize,
      fitFontSize(ctx, column.label, 600, labelBaseSize, 8 * s, columnTextWidth),
    );
  }
  const effectiveLabelTracking = (labelTracking / labelBaseSize) * labelSize;

  const valueLineHeight = valueSize * 1.1;
  const labelLineHeight = labelSize * 1.35;
  const blockHeight = valueLineHeight + valueGap + labelLineHeight;
  const blockTop = stripCenterY - blockHeight / 2;
  const valueCenterY = blockTop + valueLineHeight / 2;
  const labelCenterY = blockTop + valueLineHeight + valueGap + labelLineHeight / 2;

  const dividerWidth = Math.max(1, s);
  for (let i = 0; i < 2; i++) {
    const reveal = progressReveal(progress, 0.24 + i * 0.08, 0.52 + i * 0.08);
    if (reveal <= 0.001) continue;
    const dividerX = Math.round(centerX + (i - 0.5) * columnWidth);
    ctx.save();
    ctx.globalAlpha = reveal;
    ctx.translate(0, (1 - reveal) * 8 * s);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
    ctx.lineWidth = dividerWidth;
    ctx.beginPath();
    ctx.moveTo(dividerX, stripCenterY - dividerHeight / 2);
    ctx.lineTo(dividerX, stripCenterY + dividerHeight / 2);
    ctx.stroke();
    ctx.restore();
  }

  for (let i = 0; i < columns.length; i++) {
    const column = columns[i];
    if (!column) continue;
    const reveal = progressReveal(progress, 0.2 + i * 0.08, 0.48 + i * 0.08);
    if (reveal <= 0.001) continue;
    const columnX = centerX + (i - 1) * columnWidth;

    ctx.save();
    ctx.globalAlpha = reveal;
    ctx.translate(0, (1 - reveal) * 12 * s);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    ctx.save();
    setLetterSpacing(ctx, `${valueTracking.toFixed(2)}px`);
    ctx.font = fontString(800, valueSize);
    ctx.fillStyle = "#FFFFFF";
    ctx.shadowColor = "rgba(2, 6, 23, 0.55)";
    ctx.shadowBlur = 10 * s;
    ctx.shadowOffsetY = 2 * s;
    ctx.fillText(column.value, columnX, valueCenterY, columnTextWidth);
    ctx.restore();

    ctx.save();
    setLetterSpacing(ctx, `${effectiveLabelTracking.toFixed(2)}px`);
    ctx.font = fontString(600, labelSize);
    ctx.fillStyle = "rgba(226, 232, 240, 0.68)";
    ctx.shadowColor = "rgba(2, 6, 23, 0.4)";
    ctx.shadowBlur = 4 * s;
    ctx.shadowOffsetY = 1 * s;
    ctx.fillText(column.label, columnX, labelCenterY, columnTextWidth);
    ctx.restore();

    ctx.restore();
  }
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
    const progress = clamp(frame.outroProgress, 0, 1);
    const scrimReveal = progressReveal(progress, 0.02, 0.34);
    if (scrimReveal > 0.001) {
      drawBottomScrim(ctx, width, height, scrimReveal);
    }
    const model = buildOutroModel(title, stops, frame);
    drawOutroHeader(ctx, width, height, s, model, progress);
    drawOutroStatsStrip(ctx, width, height, s, model, progress);
  }

  if (showSafeZones) {
    drawSafeZones(ctx, width, height, s);
  }

  ctx.restore();
}
