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

const FONT_STACK =
  '"Plus Jakarta Sans", "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';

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

function fontString(weight: number, sizePx: number): string {
  return `${weight} ${sizePx}px ${FONT_STACK}`;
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

function formatDistanceKm(distanceKm: number): string {
  const safe = Number.isFinite(distanceKm) ? Math.max(0, distanceKm) : 0;
  return Math.round(safe).toLocaleString("en-US");
}

// ── Scrims ──────────────────────────────────────────────────────────────────

function drawTopScrim(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  theme: ThemeMode,
): void {
  const stop = height * 0.26;
  const gradient = ctx.createLinearGradient(0, 0, 0, stop);
  if (theme === "night") {
    gradient.addColorStop(0, "rgba(2, 6, 16, 0.56)");
    gradient.addColorStop(0.5, "rgba(2, 6, 16, 0.22)");
    gradient.addColorStop(1, "rgba(2, 6, 16, 0)");
  } else {
    gradient.addColorStop(0, "rgba(2, 8, 20, 0.5)");
    gradient.addColorStop(0.5, "rgba(2, 8, 20, 0.18)");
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
  const start = height * 0.54;
  const gradient = ctx.createLinearGradient(0, start, 0, height);
  gradient.addColorStop(0, "rgba(2, 8, 18, 0)");
  gradient.addColorStop(0.5, `rgba(2, 8, 18, ${(0.24 * alpha).toFixed(4)})`);
  gradient.addColorStop(1, `rgba(2, 8, 18, ${(0.52 * alpha).toFixed(4)})`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, start, width, height - start);
}

// ── Top title ───────────────────────────────────────────────────────────────

function drawTitle(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  s: number,
  title: string,
): void {
  const text = title.trim();
  if (!text) return;

  const centerX = width / 2;
  const centerY = height * 0.155;
  const fontSize = fitFontSize(ctx, text, 800, 27 * s, 16 * s, width - 48 * s);

  ctx.save();
  ctx.font = fontString(800, fontSize);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(2, 6, 23, 0.62)";
  ctx.shadowBlur = 16 * s;
  ctx.shadowOffsetY = 3 * s;
  ctx.fillStyle = "#FFFFFF";
  ctx.fillText(text, centerX, centerY);
  ctx.restore();

  // Small warm accent bar anchors the title.
  const barWidth = 28 * s;
  const barHeight = 3 * s;
  const barY = centerY + fontSize * 0.5 + 9 * s;
  ctx.save();
  const gradient = ctx.createLinearGradient(centerX - barWidth / 2, 0, centerX + barWidth / 2, 0);
  gradient.addColorStop(0, "rgba(253, 230, 138, 0.15)");
  gradient.addColorStop(0.5, "#FBBF24");
  gradient.addColorStop(1, "rgba(253, 230, 138, 0.15)");
  ctx.fillStyle = gradient;
  ctx.shadowColor = "rgba(245, 158, 11, 0.65)";
  ctx.shadowBlur = 10 * s;
  roundedRectPath(ctx, centerX - barWidth / 2, barY, barWidth, barHeight, barHeight / 2);
  ctx.fill();
  ctx.restore();
}

// ── On-map city pill + arrival distance callout ─────────────────────────────

function drawMapCallout(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  s: number,
  stop: TripStop,
  anchor: ProjectedPoint,
  alpha: number,
  distanceKm: number,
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
  const maxCenterY = height * 0.56;
  const centerY = clamp(
    anchor.y - 26 * s - radius,
    Math.min(minCenterY, maxCenterY),
    Math.max(minCenterY, maxCenterY),
  );

  const left = centerX - halfPill;
  const top = centerY - radius;

  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);
  drawMapPill(
    ctx,
    s,
    text,
    fontSize,
    textMaxWidth,
    left,
    top,
    pillWidth,
    pillHeight,
    radius,
    centerY,
    dotSize,
    dotGap,
    padX,
    anchor.x,
  );
  ctx.restore();

  // Arrival callout directly below the pin.
  if (Number.isFinite(distanceKm) && distanceKm > 0.5) {
    const kmText = `+${formatDistanceKm(distanceKm)} km`;
    const kmFontSize = 15.5 * s;
    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.font = fontString(800, kmFontSize);
    const kmWidth = ctx.measureText(kmText).width;
    const kmMargin = 16 * s;
    const kmHalf = kmWidth / 2;
    const kmX = clamp(anchor.x, kmMargin + kmHalf, width - kmMargin - kmHalf);
    const kmY = clamp(anchor.y + 34 * s, height * 0.22, height * 0.63);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.shadowColor = "rgba(2, 6, 23, 0.55)";
    ctx.shadowBlur = 10 * s;
    ctx.shadowOffsetY = 2 * s;
    ctx.lineWidth = 4 * s;
    ctx.strokeStyle = "rgba(2, 6, 23, 0.55)";
    ctx.strokeText(kmText, kmX, kmY);
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillText(kmText, kmX, kmY);
    ctx.restore();
  }
}

function drawMapPill(
  ctx: CanvasRenderingContext2D,
  s: number,
  text: string,
  fontSize: number,
  textMaxWidth: number,
  left: number,
  top: number,
  pillWidth: number,
  pillHeight: number,
  radius: number,
  centerY: number,
  dotSize: number,
  dotGap: number,
  padX: number,
  anchorX: number,
): void {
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
  const caretX = clamp(anchorX, left + radius * 0.8, right - radius * 0.8);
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
}

// ── Lower-centre country badge + optional time pill ─────────────────────────

function drawStopBadge(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  s: number,
  stop: TripStop,
  alpha: number,
): void {
  if (alpha <= 0.001) return;

  drawBottomScrim(ctx, width, height, alpha * 0.92);

  const country = stop.country.trim() || stop.name.trim();
  const text = joinedLabel(stop.flag, country);
  if (!text) return;
  const timeText = formatStopTime(stop);

  const baseFontSize = 31 * s;
  const fontSize = fitFontSize(ctx, text, 800, baseFontSize, 17 * s, width - 56 * s);
  const slide = (1 - easeOutCubic(alpha)) * 10 * s;
  const blockCenterY = height * 0.692 + slide;
  const countryCenterY = blockCenterY - (timeText ? 20 * s : 0);

  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);

  // Warm accent bar above the country name.
  const barWidth = 26 * s;
  const barHeight = 3 * s;
  const barY = countryCenterY - fontSize * 0.5 - 9 * s;
  const barGradient = ctx.createLinearGradient(
    width / 2 - barWidth / 2,
    0,
    width / 2 + barWidth / 2,
    0,
  );
  barGradient.addColorStop(0, "rgba(253, 230, 138, 0.15)");
  barGradient.addColorStop(0.5, "#FBBF24");
  barGradient.addColorStop(1, "rgba(253, 230, 138, 0.15)");
  ctx.save();
  ctx.fillStyle = barGradient;
  ctx.shadowColor = "rgba(245, 158, 11, 0.6)";
  ctx.shadowBlur = 10 * s;
  roundedRectPath(ctx, width / 2 - barWidth / 2, barY, barWidth, barHeight, barHeight / 2);
  ctx.fill();
  ctx.restore();

  // Country name.
  ctx.font = fontString(800, fontSize);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(2, 6, 23, 0.6)";
  ctx.shadowBlur = 20 * s;
  ctx.shadowOffsetY = 3 * s;
  ctx.fillStyle = "#FFFFFF";
  ctx.fillText(text, width / 2, countryCenterY);

  // Optional time pill.
  if (timeText) {
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    const timeFontSize = 13.5 * s;
    ctx.font = fontString(700, timeFontSize);
    const timeWidth = ctx.measureText(timeText).width;
    const pillHeight = 29 * s;
    const padX = 13 * s;
    const dotSize = 4.5 * s;
    const dotGap = 7 * s;
    const pillWidth = Math.min(width - 48 * s, padX * 2 + dotSize + dotGap + timeWidth);
    const half = pillWidth / 2;
    const pillCenterY = countryCenterY + fontSize * 0.5 + 12 * s + pillHeight / 2;
    const left = width / 2 - half;
    const top = pillCenterY - pillHeight / 2;

    ctx.save();
    ctx.shadowColor = "rgba(2, 6, 23, 0.4)";
    ctx.shadowBlur = 14 * s;
    ctx.shadowOffsetY = 5 * s;
    ctx.fillStyle = "rgba(15, 23, 42, 0.74)";
    roundedRectPath(ctx, left, top, pillWidth, pillHeight, pillHeight / 2);
    ctx.fill();
    ctx.restore();

    const sheen = ctx.createLinearGradient(0, top, 0, top + pillHeight);
    sheen.addColorStop(0, "rgba(255, 255, 255, 0.12)");
    sheen.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = sheen;
    roundedRectPath(ctx, left, top, pillWidth, pillHeight, pillHeight / 2);
    ctx.fill();

    ctx.strokeStyle = "rgba(255, 255, 255, 0.2)";
    ctx.lineWidth = Math.max(1, 1.1 * s);
    roundedRectPath(ctx, left, top, pillWidth, pillHeight, pillHeight / 2);
    ctx.stroke();

    const dotCenterX = left + padX + dotSize / 2;
    ctx.save();
    ctx.shadowColor = "rgba(251, 191, 36, 0.85)";
    ctx.shadowBlur = 6 * s;
    ctx.fillStyle = "#FBBF24";
    ctx.beginPath();
    ctx.arc(dotCenterX, pillCenterY, dotSize / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.font = fontString(700, timeFontSize);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#FDE68A";
    ctx.fillText(timeText, dotCenterX + dotSize / 2 + dotGap, pillCenterY + 0.5 * s);
  }

  ctx.restore();
}

// ── Outro summary card ──────────────────────────────────────────────────────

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

function drawOutroCard(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  s: number,
  stops: TripStop[],
  frame: TimelineFrameState,
  theme: ThemeMode,
): void {
  const fade = smoothstep(0.08, 0.42, frame.outroProgress);
  if (fade <= 0.001) return;

  drawBottomScrim(ctx, width, height, fade * 0.95);

  const stats = computeOutroStats(stops, frame);
  const ease = easeOutCubic(fade);
  const slideY = (1 - ease) * 18 * s;

  const cardWidth = Math.max(120 * s, Math.min(width - 40 * s, 328 * s));
  const cardHeight = 108 * s;
  const cardLeft = (width - cardWidth) / 2;
  const cardBottom = height * (1 - REELS_SAFE_BOTTOM) - 3.2 * s;
  const cardTop = cardBottom - cardHeight + slideY;
  const radius = 24 * s;

  const isNight = theme === "night";
  const valueColor = isNight ? "#FFFFFF" : "#0F172A";
  const labelColor = isNight ? "rgba(203, 213, 225, 0.86)" : "rgba(51, 65, 85, 0.9)";
  const unitColor = isNight ? "rgba(226, 232, 240, 0.72)" : "rgba(51, 65, 85, 0.82)";
  const kickerColor = isNight ? "#FDE68A" : "#B45309";
  const dividerColor = isNight ? "rgba(255, 255, 255, 0.1)" : "rgba(15, 23, 42, 0.1)";
  const borderColor = isNight ? "rgba(255, 255, 255, 0.14)" : "rgba(255, 255, 255, 0.72)";

  ctx.save();
  ctx.globalAlpha = clamp(fade, 0, 1);

  // Card backdrop.
  ctx.save();
  ctx.shadowColor = "rgba(2, 6, 23, 0.36)";
  ctx.shadowBlur = 28 * s;
  ctx.shadowOffsetY = 14 * s;
  const cardGradient = ctx.createLinearGradient(0, cardTop, 0, cardTop + cardHeight);
  if (isNight) {
    cardGradient.addColorStop(0, "rgba(20, 31, 54, 0.95)");
    cardGradient.addColorStop(1, "rgba(7, 13, 27, 0.96)");
  } else {
    cardGradient.addColorStop(0, "rgba(255, 255, 255, 0.97)");
    cardGradient.addColorStop(1, "rgba(241, 245, 249, 0.95)");
  }
  ctx.fillStyle = cardGradient;
  roundedRectPath(ctx, cardLeft, cardTop, cardWidth, cardHeight, radius);
  ctx.fill();
  ctx.restore();

  // Soft top sheen.
  if (isNight) {
    const sheen = ctx.createLinearGradient(0, cardTop, 0, cardTop + cardHeight * 0.55);
    sheen.addColorStop(0, "rgba(255, 255, 255, 0.08)");
    sheen.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = sheen;
    roundedRectPath(ctx, cardLeft, cardTop, cardWidth, cardHeight, radius);
    ctx.fill();
  }

  ctx.strokeStyle = borderColor;
  ctx.lineWidth = Math.max(1, 1.2 * s);
  roundedRectPath(ctx, cardLeft, cardTop, cardWidth, cardHeight, radius);
  ctx.stroke();

  // Kicker: accent bar + "TRIP SUMMARY".
  const kickerBaseline = cardTop + 25 * s;
  const kickerBarWidth = 15 * s;
  const kickerBarHeight = 2.6 * s;
  const kickerBarX = cardLeft + 20 * s;
  const kickerBarY = kickerBaseline - kickerBarHeight / 2 - 0.5 * s;
  const kickerGradient = ctx.createLinearGradient(kickerBarX, 0, kickerBarX + kickerBarWidth, 0);
  kickerGradient.addColorStop(0, isNight ? "#FDE68A" : "#D97706");
  kickerGradient.addColorStop(1, isNight ? "#F59E0B" : "#92400E");
  ctx.fillStyle = kickerGradient;
  roundedRectPath(
    ctx,
    kickerBarX,
    kickerBarY,
    kickerBarWidth,
    kickerBarHeight,
    kickerBarHeight / 2,
  );
  ctx.fill();

  ctx.save();
  ctx.font = fontString(800, 9.5 * s);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = kickerColor;
  setLetterSpacing(ctx, `${(1.6 * s).toFixed(2)}px`);
  ctx.fillText("TRIP SUMMARY", kickerBarX + kickerBarWidth + 8 * s, kickerBaseline);
  ctx.restore();

  // Column dividers.
  ctx.strokeStyle = dividerColor;
  ctx.lineWidth = Math.max(1, 1 * s);
  ctx.beginPath();
  const dividerTop = cardTop + 40 * s;
  const dividerBottom = cardTop + 89 * s;
  const dividerA = cardLeft + cardWidth * 0.32;
  const dividerB = cardLeft + cardWidth * 0.58;
  ctx.moveTo(dividerA, dividerTop);
  ctx.lineTo(dividerA, dividerBottom);
  ctx.moveTo(dividerB, dividerTop);
  ctx.lineTo(dividerB, dividerBottom);
  ctx.stroke();

  const valueBaseline = cardTop + 61 * s;
  const labelBaseline = cardTop + 88 * s;
  const colCountries = cardLeft + cardWidth * 0.2;
  const colFlights = cardLeft + cardWidth * 0.445;
  const colDistance = cardLeft + cardWidth * 0.745;

  // Stat values.
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = valueColor;
  ctx.font = fontString(800, 28 * s);
  ctx.fillText(String(stats.countries), colCountries, valueBaseline);
  ctx.fillText(String(stats.flights), colFlights, valueBaseline);

  const distanceNumber = formatDistanceKm(stats.distanceKm);
  const fallbackNumberWidth = distanceNumber.length * 14.5 * s;
  const distanceColumnWidth = cardWidth * 0.4;
  const distanceFit = Math.min(1, distanceColumnWidth / Math.max(1, fallbackNumberWidth));
  const distanceFontSize = 23 * s * distanceFit;
  const unitFontSize = 12 * s * distanceFit;
  ctx.font = fontString(800, distanceFontSize);
  const numberWidth = ctx.measureText(distanceNumber).width;
  ctx.font = fontString(700, unitFontSize);
  const unitWidth = ctx.measureText(" km").width;
  const gapWidth = 2 * s;
  const totalWidth = numberWidth + gapWidth + unitWidth;
  const distanceStartX = colDistance - totalWidth / 2;

  ctx.font = fontString(800, distanceFontSize);
  ctx.textAlign = "left";
  ctx.fillStyle = valueColor;
  ctx.fillText(distanceNumber, distanceStartX, valueBaseline);

  ctx.font = fontString(700, unitFontSize);
  ctx.fillStyle = unitColor;
  ctx.fillText(" km", distanceStartX + numberWidth + gapWidth, valueBaseline - 1 * s);

  // Stat labels.
  ctx.save();
  ctx.font = fontString(700, 8.8 * s);
  ctx.textAlign = "center";
  ctx.fillStyle = labelColor;
  setLetterSpacing(ctx, `${(0.9 * s).toFixed(2)}px`);
  ctx.fillText("COUNTRIES", colCountries, labelBaseline);
  ctx.fillText("FLIGHTS", colFlights, labelBaseline);
  ctx.fillText("TOTAL DISTANCE", colDistance, labelBaseline);
  ctx.restore();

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

  // 1. Backdrop scrims + top title.
  drawTopScrim(ctx, width, height, theme);
  drawTitle(ctx, width, height, s, title);

  // 2. Stop phase: lower country badge + floating on-map pill.
  if (frame.phase === "stop" && activeStop) {
    const hasIncomingFlight = frame.legIndex >= 0;
    const fadeOut = 1 - smoothstep(0.88, 1, frame.pauseProgress);
    const fadeIn = hasIncomingFlight ? 1 : smoothstep(0, 0.16, frame.pauseProgress);
    const stopAlpha = fadeIn * fadeOut;

    drawStopBadge(ctx, width, height, s, activeStop, stopAlpha);

    const anchor = projectToScreen(activeStop.lat, activeStop.lng, 0.01);
    drawMapCallout(ctx, width, height, s, activeStop, anchor, stopAlpha, frame.activeLegDistanceKm);
  }

  // 3. Flight phase: destination pill eases in as the plane arrives.
  if (frame.phase === "flight" && activeStop && frame.legProgress > 0.88) {
    const arrivalAlpha = smoothstep(0.88, 0.965, frame.legProgress);
    if (arrivalAlpha > 0.001) {
      const anchor = projectToScreen(activeStop.lat, activeStop.lng, 0.01);
      drawMapCallout(
        ctx,
        width,
        height,
        s,
        activeStop,
        anchor,
        arrivalAlpha,
        frame.activeLegDistanceKm,
      );
    }
  }

  // 4. Outro: frosted summary card.
  if (frame.phase === "outro") {
    drawOutroCard(ctx, width, height, s, stops, frame, theme);
  }

  // 5. Reels safe-zone guides (never shown in export).
  if (showSafeZones) {
    drawSafeZones(ctx, width, height, s);
  }

  ctx.restore();
}
