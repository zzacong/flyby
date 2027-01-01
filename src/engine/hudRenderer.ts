import type { ThemeMode, TimelineFrameState, TripStop } from "@/types";
import { formatStopTime } from "@/types";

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
  '"Bricolage Grotesque Variable", "Bricolage Grotesque", ui-sans-serif, system-ui, -apple-system, "Segoe UI", "PingFang SC", "Hiragino Sans GB", sans-serif';
const MONO_FONT_STACK = '"DM Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
const EMOJI_FONT_STACK = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

const REELS_SAFE_TOP = 0.14;
const REELS_SAFE_BOTTOM = 0.24;
const REELS_SAFE_RIGHT = 0.16;

const TEXT_SHADOW_COLOR = "rgba(2, 6, 23, 0.55)";
const FLOAT_HALO_COLOR = "rgba(2, 6, 23, 0.58)";

function applyTextShadow(ctx: CanvasRenderingContext2D, s: number): void {
  ctx.shadowBlur = 0;
  ctx.shadowColor = TEXT_SHADOW_COLOR;
  ctx.shadowOffsetY = 1.5 * s;
}

function drawWarmDot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
  glowColor: string,
): void {
  ctx.save();
  ctx.shadowBlur = 0;
  ctx.shadowColor = "transparent";
  ctx.fillStyle = glowColor;
  ctx.beginPath();
  ctx.arc(x, y, radius * 1.9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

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
  const start = height * 0.52;
  const gradient = ctx.createLinearGradient(0, start, 0, height);
  gradient.addColorStop(0, "rgba(4, 8, 18, 0)");
  gradient.addColorStop(0.6, `rgba(4, 8, 18, ${(0.74 * alpha).toFixed(4)})`);
  gradient.addColorStop(1, `rgba(4, 8, 18, ${(0.92 * alpha).toFixed(4)})`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, start, width, height - start);
}

// ── Detail stack model ──────────────────────────────────────────────────────

interface DetailStackModel {
  eyebrowLeft: string;
  eyebrowRight: string;
  flag: string;
  headline: string;
  countryLine: string;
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

  const isCityStop = stop.isCity && name.length > 0 && country.length > 0 && name !== country;
  const headline = isCityStop ? name : country || name;
  const countryLine = isCityStop ? country : "";

  return {
    eyebrowLeft: `${padStopNumber(stopNumber)} / ${padStopNumber(totalStops)}`,
    eyebrowRight: normalizedTitle(title, "TRIP"),
    flag: stop.flag.trim(),
    headline,
    countryLine,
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

function drawHeadline(
  ctx: CanvasRenderingContext2D,
  s: number,
  text: string,
  x: number,
  centerY: number,
  fontSize: number,
  maxWidth: number,
): void {
  ctx.save();
  setLetterSpacing(ctx, "0px");
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = fontString(800, fontSize);
  ctx.fillStyle = "#FFFFFF";
  applyTextShadow(ctx, s);
  ctx.fillText(text, x, centerY, maxWidth);
  ctx.restore();
}

function drawCountryLine(
  ctx: CanvasRenderingContext2D,
  s: number,
  text: string,
  x: number,
  centerY: number,
  fontSize: number,
  maxWidth: number,
): void {
  ctx.save();
  setLetterSpacing(ctx, "0px");
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = fontString(500, fontSize);
  ctx.fillStyle = "rgba(226, 232, 240, 0.82)";
  applyTextShadow(ctx, s);
  ctx.fillText(text, x, centerY, maxWidth);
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
  ctx.fillStyle = "rgba(203, 213, 225, 0.78)";
  applyTextShadow(ctx, s);
  ctx.fillText(label, x, top + height / 2 + 0.5 * s);
  ctx.restore();
}

function drawStatsLine(
  ctx: CanvasRenderingContext2D,
  s: number,
  width: number,
  x: number,
  top: number,
  height: number,
  fontSize: number,
  text: string,
): void {
  const dotSize = 7 * s;
  const dotGap = 10 * s;
  const centerY = top + height / 2;
  const dotCenterX = x + dotSize / 2;
  const textX = x + dotSize + dotGap;
  const textMaxWidth = Math.max(1, width - x - textX);

  ctx.save();
  setLetterSpacing(ctx, "0px");
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";

  drawWarmDot(ctx, dotCenterX, centerY, dotSize / 2, "#F97316", "rgba(249, 115, 22, 0.25)");

  ctx.font = fontString(500, fontSize);
  ctx.fillStyle = "rgba(226, 232, 240, 0.84)";
  applyTextShadow(ctx, s);
  ctx.fillText(text, textX, centerY + 0.5 * s, textMaxWidth);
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
  applyTextShadow(ctx, s);

  let cursorX = x;
  ctx.font = fontString(500, fontSize, MONO_FONT_STACK);
  setLetterSpacing(ctx, `${(0.35 * s).toFixed(2)}px`);
  ctx.fillStyle = "rgba(255, 255, 255, 0.94)";
  const leftWidth = ctx.measureText(leftText).width;
  ctx.fillText(leftText, cursorX, centerY + 0.5 * s);
  cursorX += leftWidth;

  const dotRadius = 3 * s;
  const dotGap = 8 * s;
  const dotCenterX = cursorX + dotGap + dotRadius;
  drawWarmDot(ctx, dotCenterX, centerY, dotRadius, "#F59E0B", "rgba(245, 158, 11, 0.25)");
  cursorX = dotCenterX + dotRadius + dotGap;

  // Letter-spacing is wide, so budget one trailing tracking step of slack.
  const tracking = 1.1 * s;
  const available = Math.max(0, rightLimit - cursorX - tracking);
  const right = rightText.trim();
  if (right && available > 1) {
    let size = fontSize;
    ctx.save();
    applyTextShadow(ctx, s);
    ctx.font = fontString(500, size, MONO_FONT_STACK);
    setLetterSpacing(ctx, `${tracking.toFixed(2)}px`);
    const measured = ctx.measureText(right).width;
    if (measured > available && measured > 0) {
      size = Math.max(fontSize * 0.8, size * (available / measured));
      ctx.font = fontString(500, size, MONO_FONT_STACK);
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
  countryFontSize: number;
  countryHeight: number;
  flagSize: number;
  flagHeight: number;
  eyebrowFontSize: number;
  eyebrowHeight: number;
  gapStats: number;
  gapCityCountry: number;
  gapHeadlineDate: number;
  gapFlagHeadline: number;
  gapEyebrow: number;
  maxContentWidth: number;
  hasFlag: boolean;
  hasDate: boolean;
  hasHeadline: boolean;
  hasCountry: boolean;
}

function measureDetailStack(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  s: number,
  model: DetailStackModel,
): DetailStackLayout {
  const marginX = 24 * s;
  const bottomPad = 28 * s;
  const statsHeight = 38 * s;
  const statsFontSize = 15.5 * s;
  const dateHeight = 20 * s;
  const dateFontSize = 15.5 * s;
  const headlineBase = 40 * s;
  const headlineMin = 26 * s;
  const countryBase = 20 * s;
  const countryMin = 15 * s;
  const flagSize = 38 * s;
  const flagHeight = flagSize * 1.08;
  const eyebrowFontSize = 13 * s;
  const eyebrowHeight = 17 * s;
  const gapStats = 10 * s;
  const gapCityCountry = 5 * s;
  const gapHeadlineDate = 5 * s;
  const gapFlagHeadline = 4 * s;
  const gapEyebrow = 10 * s;
  const maxContentWidth = width - marginX * 2;

  const hasFlag = model.flag.trim().length > 0;
  const hasDate = model.dateLabel.trim().length > 0;
  const hasHeadline = model.headline.trim().length > 0;
  const hasCountry = model.countryLine.trim().length > 0;

  const headlineFontSize = fitFontSize(
    ctx,
    model.headline,
    800,
    headlineBase,
    headlineMin,
    maxContentWidth,
  );
  const headlineHeight = Math.max(headlineFontSize * 1.16, 10 * s);
  const countryFontSize = hasCountry
    ? fitFontSize(ctx, model.countryLine, 500, countryBase, countryMin, maxContentWidth)
    : countryBase;
  const countryHeight = hasCountry ? Math.max(countryFontSize * 1.16, 10 * s) : 0;

  const detailHeight =
    (hasFlag ? flagHeight + gapFlagHeadline : 0) +
    (hasHeadline ? headlineHeight : 0) +
    (hasCountry ? gapCityCountry + countryHeight : 0) +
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
    countryFontSize,
    countryHeight,
    flagSize,
    flagHeight,
    eyebrowFontSize,
    eyebrowHeight,
    gapStats,
    gapCityCountry,
    gapHeadlineDate,
    gapFlagHeadline,
    gapEyebrow,
    maxContentWidth,
    hasFlag,
    hasDate,
    hasHeadline,
    hasCountry,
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
    countryFontSize,
    countryHeight,
    flagSize,
    flagHeight,
    eyebrowFontSize,
    eyebrowHeight,
    gapStats,
    gapCityCountry,
    gapHeadlineDate,
    gapFlagHeadline,
    gapEyebrow,
    maxContentWidth,
    hasFlag,
    hasDate,
    hasHeadline,
    hasCountry,
  } = layout;

  const detailShift = (1 - reveal) * (detailHeight + gapStats);
  const currentDetailsTop = fullDetailsTop + detailShift;
  const eyebrowBottom = currentDetailsTop - gapEyebrow;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(0, options.slideY);

  if (detailHeight > 0 && detailAlpha > 0.001) {
    ctx.save();
    // Clip above the stats line so collapsed details slide out from behind it.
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
      applyTextShadow(ctx, s);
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

    if (hasCountry) {
      const countryTop = cursorY + gapCityCountry;
      drawCountryLine(
        ctx,
        s,
        model.countryLine,
        marginX,
        countryTop + countryHeight / 2,
        countryFontSize,
        maxContentWidth,
      );
      cursorY = countryTop + countryHeight;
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

  drawStatsLine(ctx, s, width, marginX, statsTop, statsHeight, statsFontSize, model.statsText);

  ctx.restore();
}

// ── On-map floating labels ──────────────────────────────────────────────────

const digitWidthCache = new Map<string, number>();
const glyphWidthCache = new Map<string, number>();
const MAX_GLYPH_WIDTH_CACHE = 512;

interface LastHudRender {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  params: HudRenderParams;
  transform: DOMMatrix;
}

const lastHudRenders = new Map<HTMLCanvasElement, LastHudRender>();

if (typeof document !== "undefined") {
  // Canvas text does not wait for webfonts, so request the HUD faces up front
  // and redraw any paused preview that was painted with fallback metrics.
  void document.fonts.load('800 16px "Bricolage Grotesque Variable"');
  void document.fonts.load('500 16px "DM Mono"');
  document.fonts.addEventListener("loadingdone", () => {
    digitWidthCache.clear();
    glyphWidthCache.clear();
    const pending = [...lastHudRenders.values()];
    lastHudRenders.clear();
    for (const { ctx, width, height, params, transform } of pending) {
      if (!ctx.canvas.isConnected) continue;
      ctx.save();
      ctx.setTransform(transform);
      renderHudOverlay(ctx, width, height, params);
      ctx.restore();
    }
  });
}

function cachedDigitWidth(ctx: CanvasRenderingContext2D, font: string): number {
  const cached = digitWidthCache.get(font);
  if (cached !== undefined) return cached;
  ctx.font = font;
  let width = 0;
  for (const digit of "0123456789") {
    width = Math.max(width, ctx.measureText(digit).width);
  }
  if (digitWidthCache.size >= 128) digitWidthCache.clear();
  digitWidthCache.set(font, width);
  return width;
}

function cachedGlyphWidth(ctx: CanvasRenderingContext2D, font: string, char: string): number {
  const key = `${font}\u0000${char}`;
  const cached = glyphWidthCache.get(key);
  if (cached !== undefined) return cached;
  ctx.font = font;
  const width = ctx.measureText(char).width;
  if (glyphWidthCache.size >= MAX_GLYPH_WIDTH_CACHE) glyphWidthCache.clear();
  glyphWidthCache.set(key, width);
  return width;
}

function tabularAdvanceWidth(ctx: CanvasRenderingContext2D, text: string): number {
  const font = ctx.font;
  const digitWidth = cachedDigitWidth(ctx, font);
  let total = 0;
  for (const char of text) {
    total += char >= "0" && char <= "9" ? digitWidth : cachedGlyphWidth(ctx, font, char);
  }
  return total;
}

function drawFloatingText(
  ctx: CanvasRenderingContext2D,
  s: number,
  text: string,
  centerX: number,
  centerY: number,
  font: string,
  tabularDigits: boolean,
): void {
  ctx.save();
  setLetterSpacing(ctx, "0px");
  ctx.font = font;
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#FFFFFF";
  ctx.strokeStyle = FLOAT_HALO_COLOR;
  ctx.lineWidth = 3.5 * s;
  ctx.lineJoin = "round";
  ctx.shadowBlur = 0;
  ctx.shadowColor = "transparent";
  ctx.shadowOffsetY = 0;

  if (tabularDigits) {
    ctx.textAlign = "left";
    const digitWidth = cachedDigitWidth(ctx, font);
    const glyphs: Array<{ char: string; x: number }> = [];
    let totalWidth = 0;
    for (const char of text) {
      glyphs.push({ char, x: totalWidth });
      totalWidth += char >= "0" && char <= "9" ? digitWidth : cachedGlyphWidth(ctx, font, char);
    }
    const startX = centerX - totalWidth / 2;
    for (const glyph of glyphs) {
      ctx.strokeText(glyph.char, startX + glyph.x, centerY);
    }
    applyTextShadow(ctx, s);
    for (const glyph of glyphs) {
      ctx.fillText(glyph.char, startX + glyph.x, centerY);
    }
    ctx.restore();
    return;
  }

  ctx.textAlign = "center";
  ctx.strokeText(text, centerX, centerY);
  applyTextShadow(ctx, s);
  ctx.fillText(text, centerX, centerY);
  ctx.restore();
}

function drawCityLabel(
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
  const maxWidth = Math.max(20 * s, width - margin * 2);
  const fontSize = fitFontSize(ctx, text, 700, 18 * s, 12 * s, maxWidth);
  const font = fontString(700, fontSize);

  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);
  setLetterSpacing(ctx, "0px");
  ctx.font = font;
  const halfWidth = Math.min(maxWidth, ctx.measureText(text).width) / 2;
  const halfHeight = fontSize * 0.62;
  const centerX = clamp(
    anchor.x,
    Math.min(margin + halfWidth, width - margin - halfWidth),
    Math.max(margin + halfWidth, width - margin - halfWidth),
  );
  const minCenterY = height * 0.205 + halfHeight;
  const maxCenterY = Math.min(height * 0.56, bottomLimit - halfHeight - 8 * s);
  const centerY = clamp(
    anchor.y - 28 * s - halfHeight,
    Math.min(minCenterY, maxCenterY),
    Math.max(minCenterY, maxCenterY),
  );
  drawFloatingText(ctx, s, text, centerX, centerY, font, false);
  ctx.restore();
}

function drawDistanceLabel(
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
  const margin = 14 * s;
  const maxWidth = Math.max(20 * s, width - margin * 2);
  const fontSize = fitFontSize(ctx, text, 700, 16.5 * s, 11.5 * s, maxWidth);
  const font = fontString(700, fontSize);

  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);
  setLetterSpacing(ctx, "0px");
  ctx.font = font;
  const halfWidth = Math.min(maxWidth, tabularAdvanceWidth(ctx, text)) / 2;
  const halfHeight = fontSize * 0.62;
  const centerX = clamp(
    anchor.x,
    Math.min(margin + halfWidth, width - margin - halfWidth),
    Math.max(margin + halfWidth, width - margin - halfWidth),
  );
  const minCenterY = height * 0.2 + halfHeight;
  const maxCenterY = Math.min(height * 0.62, bottomLimit - halfHeight - 8 * s);
  const centerY = clamp(
    anchor.y + 28 * s + halfHeight,
    Math.min(minCenterY, maxCenterY),
    Math.max(minCenterY, maxCenterY),
  );
  drawFloatingText(ctx, s, text, centerX, centerY, font, true);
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

  const strokeGuides = () => {
    ctx.beginPath();
    ctx.moveTo(0, topY);
    ctx.lineTo(width, topY);
    ctx.moveTo(0, bottomY);
    ctx.lineTo(width, bottomY);
    ctx.moveTo(rightX, 0);
    ctx.lineTo(rightX, height);
    ctx.stroke();
  };
  ctx.lineWidth = Math.max(1, 1 * s);
  ctx.setLineDash([6 * s, 5 * s]);
  ctx.shadowBlur = 0;
  ctx.shadowColor = "transparent";
  ctx.save();
  ctx.translate(0, 1.5 * s);
  ctx.strokeStyle = "rgba(2, 6, 23, 0.6)";
  strokeGuides();
  ctx.restore();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.68)";
  strokeGuides();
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
    applyTextShadow(ctx, s);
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
  applyTextShadow(ctx, s);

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
    applyTextShadow(ctx, s);
    ctx.fillText(column.value, columnX, valueCenterY, columnTextWidth);
    ctx.restore();

    ctx.save();
    setLetterSpacing(ctx, `${effectiveLabelTracking.toFixed(2)}px`);
    ctx.font = fontString(600, labelSize);
    ctx.fillStyle = "rgba(226, 232, 240, 0.68)";
    applyTextShadow(ctx, s);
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

  if (typeof document !== "undefined" && ctx.canvas.isConnected) {
    lastHudRenders.set(ctx.canvas, {
      ctx,
      width,
      height,
      params,
      transform: ctx.getTransform(),
    });
  }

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
      drawCityLabel(ctx, width, height, s, activeStop, anchor, stopAlpha, bottomLimit);
      drawDistanceLabel(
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
        drawCityLabel(ctx, width, height, s, activeStop, anchor, arrivalAlpha, bottomLimit);
        drawDistanceLabel(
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
