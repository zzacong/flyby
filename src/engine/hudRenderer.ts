import type { StopTransport, ThemeMode, TimelineFrameState, TripStop } from "@/types";
import { formatStopTime, stopTransport } from "@/types";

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

const LEG_TRANSPORT_COPY: Readonly<Record<StopTransport, { singular: string; plural: string }>> = {
  plane: { singular: "flight", plural: "flights" },
  car: { singular: "drive", plural: "drives" },
  train: { singular: "train ride", plural: "train rides" },
};

interface LegCountSummary {
  value: number;
  label: string;
}

function summarizeLegs(stops: readonly TripStop[], completedLegs: number): LegCountSummary {
  const maxLegs = Math.max(0, stops.length - 1);
  const legCount = clamp(
    Number.isFinite(completedLegs) ? Math.floor(completedLegs) : 0,
    0,
    maxLegs,
  );
  if (legCount === 0) return { value: 0, label: "legs" };

  const counts: Record<StopTransport, number> = { plane: 0, car: 0, train: 0 };
  for (let legIndex = 0; legIndex < legCount; legIndex++) {
    const destination = stops[legIndex + 1];
    if (destination) counts[stopTransport(destination)] += 1;
  }

  const present = (Object.keys(counts) as StopTransport[]).filter((mode) => counts[mode] > 0);
  if (present.length === 1) {
    const mode = present[0];
    if (mode) {
      const copy = LEG_TRANSPORT_COPY[mode];
      return { value: legCount, label: legCount === 1 ? copy.singular : copy.plural };
    }
  }
  return { value: legCount, label: legCount === 1 ? "leg" : "legs" };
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

function buildStopModel(
  stop: TripStop,
  stops: readonly TripStop[],
  completedLegs: number,
  distanceKm: number,
): DetailStackModel {
  const name = stop.name.trim();
  const country = stop.country.trim();

  const isCityStop = stop.isCity && name.length > 0 && country.length > 0 && name !== country;
  const headline = isCityStop ? name : country || name;
  const countryLine = isCityStop ? country : "";
  const legs = summarizeLegs(stops, completedLegs);

  return {
    flag: stop.flag.trim(),
    headline,
    countryLine,
    dateLabel: formatStopTime(stop),
    statsText: `${legs.value} ${legs.label} · ${formatDistanceKm(distanceKm)} km`.toUpperCase(),
  };
}

interface OutroStats {
  countries: number;
  legs: LegCountSummary;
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
    legs: summarizeLegs(stops, stops.length - 1),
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
  legValue: string;
  legLabel: string;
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
    legValue: String(stats.legs.value),
    legLabel: stats.legs.label,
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

const META_FLAG_SCALE = 1.22;
const META_FLAG_GAP = 0.45;
const META_SEP_PAD = 0.32;
const META_DATE_TRACKING = 0.02;

function metaLineTotalWidth(
  ctx: CanvasRenderingContext2D,
  model: DetailStackModel,
  fontSize: number,
  flagSize: number,
  gap: number,
): number {
  const flag = model.flag.trim();
  const country = model.countryLine.trim();
  const date = model.dateLabel.trim();

  ctx.save();
  let total = 0;
  if (flag) {
    ctx.font = fontString(400, flagSize, EMOJI_FONT_STACK);
    setLetterSpacing(ctx, "0px");
    total += ctx.measureText(flag).width;
    if (country || date) total += gap;
  }
  if (country) {
    ctx.font = fontString(500, fontSize);
    setLetterSpacing(ctx, "0px");
    total += ctx.measureText(country).width;
  }
  if (date) {
    if (country) {
      const sepPad = fontSize * META_SEP_PAD;
      ctx.font = fontString(500, fontSize);
      setLetterSpacing(ctx, "0px");
      total += sepPad * 2 + ctx.measureText("·").width;
    }
    ctx.font = fontString(500, fontSize);
    setLetterSpacing(ctx, `${(fontSize * META_DATE_TRACKING).toFixed(2)}px`);
    total += ctx.measureText(date).width;
  }
  ctx.restore();
  return total;
}

function drawMetaLine(
  ctx: CanvasRenderingContext2D,
  s: number,
  model: DetailStackModel,
  x: number,
  centerY: number,
  fontSize: number,
  flagSize: number,
  gap: number,
  maxWidth: number,
): void {
  const flag = model.flag.trim();
  const country = model.countryLine.trim();
  const date = model.dateLabel.trim();

  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  applyTextShadow(ctx, s);

  let cursorX = x;
  if (flag) {
    ctx.font = fontString(400, flagSize, EMOJI_FONT_STACK);
    setLetterSpacing(ctx, "0px");
    ctx.fillStyle = "#FFFFFF";
    ctx.fillText(flag, cursorX, centerY + 0.5 * s);
    cursorX += ctx.measureText(flag).width;
    if (country || date) cursorX += gap;
  }
  if (country) {
    ctx.font = fontString(500, fontSize);
    setLetterSpacing(ctx, "0px");
    ctx.fillStyle = "rgba(226, 232, 240, 0.82)";
    ctx.fillText(country, cursorX, centerY + 0.5 * s);
    cursorX += ctx.measureText(country).width;
  }
  if (date) {
    if (country) {
      const sepPad = fontSize * META_SEP_PAD;
      cursorX += sepPad;
      ctx.font = fontString(500, fontSize);
      setLetterSpacing(ctx, "0px");
      ctx.fillStyle = "rgba(203, 213, 225, 0.4)";
      ctx.fillText("·", cursorX, centerY + 0.5 * s);
      cursorX += ctx.measureText("·").width + sepPad;
    }
    ctx.font = fontString(500, fontSize);
    setLetterSpacing(ctx, `${(fontSize * META_DATE_TRACKING).toFixed(2)}px`);
    ctx.fillStyle = "rgba(203, 213, 225, 0.58)";
    ctx.fillText(date, cursorX, centerY + 0.5 * s, Math.max(1, x + maxWidth - cursorX));
  }
  ctx.restore();
}

function drawStatsLine(
  ctx: CanvasRenderingContext2D,
  s: number,
  x: number,
  top: number,
  height: number,
  fontSize: number,
  maxWidth: number,
  text: string,
): void {
  const centerY = top + height / 2;
  const hairlineWidth = 24 * s;
  const hairlineHeight = Math.max(1, 1 * s);

  ctx.save();
  ctx.shadowBlur = 0;
  ctx.shadowColor = "transparent";
  ctx.shadowOffsetY = 0;
  ctx.fillStyle = "rgba(255, 255, 255, 0.28)";
  ctx.fillRect(x, top, hairlineWidth, hairlineHeight);

  setLetterSpacing(ctx, `${(0.08 * fontSize).toFixed(2)}px`);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = fontString(500, fontSize, MONO_FONT_STACK);
  ctx.fillStyle = "rgba(226, 232, 240, 0.64)";
  applyTextShadow(ctx, s);
  ctx.fillText(text, x, centerY + 0.5 * s, maxWidth);
  ctx.restore();
}

interface DetailStackLayout {
  marginX: number;
  statsHeight: number;
  statsFontSize: number;
  statsTop: number;
  fullDetailsTop: number;
  detailHeight: number;
  headlineFontSize: number;
  headlineHeight: number;
  metaFontSize: number;
  metaHeight: number;
  flagSize: number;
  metaGap: number;
  gapHeadlineMeta: number;
  gapDetailsStats: number;
  gapTop: number;
  maxContentWidth: number;
  hasHeadline: boolean;
  hasMeta: boolean;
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
  const statsFontSize = 13 * s;
  const headlineBase = 40 * s;
  const headlineMin = 26 * s;
  const metaBase = 15.5 * s;
  const metaMin = 11.5 * s;
  const gapHeadlineMeta = 6 * s;
  const gapDetailsStats = 22 * s;
  const gapTop = 14 * s;
  const maxContentWidth = width - marginX * 2;

  const hasHeadline = model.headline.trim().length > 0;
  const hasMeta =
    model.flag.trim().length > 0 ||
    model.countryLine.trim().length > 0 ||
    model.dateLabel.trim().length > 0;

  const headlineFontSize = fitFontSize(
    ctx,
    model.headline,
    800,
    headlineBase,
    headlineMin,
    maxContentWidth,
  );
  const headlineHeight = Math.max(headlineFontSize * 1.16, 10 * s);

  let metaFontSize = metaBase;
  let flagSize = metaFontSize * META_FLAG_SCALE;
  let metaGap = metaFontSize * META_FLAG_GAP;
  const naturalMetaWidth = metaLineTotalWidth(ctx, model, metaFontSize, flagSize, metaGap);
  if (naturalMetaWidth > maxContentWidth && naturalMetaWidth > 0) {
    const scale = Math.max(metaMin / metaBase, maxContentWidth / naturalMetaWidth);
    metaFontSize = metaBase * scale;
    flagSize = metaFontSize * META_FLAG_SCALE;
    metaGap = metaFontSize * META_FLAG_GAP;
  }
  const metaHeight = hasMeta ? Math.max(metaFontSize * 1.3, 10 * s) : 0;

  const detailHeight =
    (hasHeadline ? headlineHeight : 0) +
    (hasMeta ? (hasHeadline ? gapHeadlineMeta : 0) + metaHeight : 0);

  const statsTop = height - bottomPad - statsHeight;
  const fullDetailsTop = statsTop - gapDetailsStats - detailHeight;

  return {
    marginX,
    statsHeight,
    statsFontSize,
    statsTop,
    fullDetailsTop,
    detailHeight,
    headlineFontSize,
    headlineHeight,
    metaFontSize,
    metaHeight,
    flagSize,
    metaGap,
    gapHeadlineMeta,
    gapDetailsStats,
    gapTop,
    maxContentWidth,
    hasHeadline,
    hasMeta,
  };
}

function detailStackTopLimit(layout: DetailStackLayout): number {
  return layout.fullDetailsTop - layout.gapTop;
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
    headlineFontSize,
    headlineHeight,
    metaFontSize,
    metaHeight,
    flagSize,
    metaGap,
    gapHeadlineMeta,
    gapDetailsStats,
    maxContentWidth,
    hasHeadline,
    hasMeta,
  } = layout;

  const detailShift = (1 - reveal) * (detailHeight + gapDetailsStats);

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(0, options.slideY);

  if (detailHeight > 0 && detailAlpha > 0.001) {
    ctx.save();
    // Clip above the stats hairline so collapsed details slide out from behind it.
    ctx.beginPath();
    ctx.rect(0, -height, width, statsTop + height);
    ctx.clip();
    ctx.globalAlpha = clamp(alpha * detailAlpha, 0, 1);
    ctx.translate(0, detailShift);

    let cursorY = fullDetailsTop;
    if (hasHeadline) {
      drawHeadline(
        ctx,
        s,
        model.headline,
        marginX,
        cursorY + headlineHeight / 2,
        headlineFontSize,
        maxContentWidth,
      );
      cursorY += headlineHeight;
    }

    if (hasMeta) {
      const metaTop = cursorY + (hasHeadline ? gapHeadlineMeta : 0);
      drawMetaLine(
        ctx,
        s,
        model,
        marginX,
        metaTop + metaHeight / 2,
        metaFontSize,
        flagSize,
        metaGap,
        maxContentWidth,
      );
    }
    ctx.restore();
  }

  drawStatsLine(
    ctx,
    s,
    marginX,
    statsTop,
    statsHeight,
    statsFontSize,
    maxContentWidth,
    model.statsText,
  );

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

const TALL_SCRIPT_TITLE_RE =
  /[\u1100-\u11ff\u2e80-\u2fff\u3000-\u303f\u3040-\u30ff\u3130-\u318f\u31f0-\u31ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uf900-\ufaff\ufe30-\ufe4f\uff00-\uffef]|[\u{20000}-\u{2fa1f}]/u;

const OUTRO_TITLE_LINE_HEIGHT = 1.16;

interface OutroTitleLayout {
  lines: string[];
  fontSize: number;
  lineHeight: number;
}

interface OutroTitleToken {
  text: string;
  kind: "word" | "cjk" | "space";
}

let graphemeSegmenter: Intl.Segmenter | null | undefined;

function splitGraphemes(text: string): string[] {
  if (graphemeSegmenter === undefined) {
    graphemeSegmenter =
      typeof Intl !== "undefined" && "Segmenter" in Intl
        ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
        : null;
  }
  if (graphemeSegmenter) {
    return Array.from(graphemeSegmenter.segment(text), (part) => part.segment);
  }
  return Array.from(text);
}

function tokenizeOutroTitle(text: string): OutroTitleToken[] {
  const tokens: OutroTitleToken[] = [];
  let word = "";
  const flushWord = () => {
    if (!word) return;
    tokens.push({ text: word, kind: "word" });
    word = "";
  };

  for (const grapheme of splitGraphemes(text)) {
    if (/\s/u.test(grapheme)) {
      flushWord();
      const previous = tokens[tokens.length - 1];
      if (previous?.kind === "space") previous.text += grapheme;
      else tokens.push({ text: grapheme, kind: "space" });
    } else if (TALL_SCRIPT_TITLE_RE.test(grapheme)) {
      flushWord();
      tokens.push({ text: grapheme, kind: "cjk" });
    } else {
      word += grapheme;
    }
  }
  flushWord();
  return tokens;
}

function wrapOutroTitleLines(
  ctx: CanvasRenderingContext2D,
  tokens: readonly OutroTitleToken[],
  maxWidth: number,
): string[] {
  const measure = (value: string) => ctx.measureText(value).width;
  const lines: string[] = [];
  let current = "";
  let currentWidth = 0;

  const flush = () => {
    const trimmed = current.trimEnd();
    if (trimmed) lines.push(trimmed);
    current = "";
    currentWidth = 0;
  };

  const breakLongToken = (text: string) => {
    let chunk = "";
    let chunkWidth = 0;
    for (const grapheme of splitGraphemes(text)) {
      const graphemeWidth = measure(grapheme);
      if (chunk && chunkWidth + graphemeWidth > maxWidth) {
        lines.push(chunk);
        chunk = grapheme;
        chunkWidth = graphemeWidth;
      } else {
        chunk += grapheme;
        chunkWidth += graphemeWidth;
      }
    }
    current = chunk;
    currentWidth = chunkWidth;
  };

  for (const token of tokens) {
    const tokenWidth = measure(token.text);
    if (token.kind === "space") {
      if (!current) continue;
      if (currentWidth + tokenWidth <= maxWidth) {
        current += token.text;
        currentWidth += tokenWidth;
      } else {
        flush();
      }
      continue;
    }

    if (current && currentWidth + tokenWidth > maxWidth) flush();

    if (currentWidth + tokenWidth <= maxWidth) {
      current += token.text;
      currentWidth += tokenWidth;
      continue;
    }

    flush();
    breakLongToken(token.text);
  }

  flush();
  return lines.length > 0 ? lines : [""];
}

function layoutOutroTitle(
  ctx: CanvasRenderingContext2D,
  title: string,
  s: number,
  maxWidth: number,
  titleCenterY: number,
  maxBottom: number,
  hasFlags: boolean,
): OutroTitleLayout {
  const baseSize = 30 * s;
  const softMinSize = 18 * s;
  const hardMinSize = Math.min(softMinSize, Math.max(9 * s, 6));
  const flagGap = 10 * s;
  const flagHeight = 18 * s;
  const titleTop = titleCenterY - baseSize / 2;

  ctx.save();
  setLetterSpacing(ctx, "0px");

  ctx.font = fontString(800, baseSize);
  if (ctx.measureText(title).width <= maxWidth) {
    ctx.restore();
    return {
      lines: [title],
      fontSize: baseSize,
      lineHeight: baseSize * OUTRO_TITLE_LINE_HEIGHT,
    };
  }

  const tokens = tokenizeOutroTitle(title);

  const evaluate = (size: number) => {
    ctx.font = fontString(800, size);
    const lines = wrapOutroTitleLines(ctx, tokens, maxWidth);
    const lineHeight = size * OUTRO_TITLE_LINE_HEIGHT;
    const firstLineCenterY = titleTop + lineHeight / 2;
    const lastLineCenterY = firstLineCenterY + (lines.length - 1) * lineHeight;
    const titleBottom = lastLineCenterY + size * 0.5;
    const contentBottom = hasFlags ? titleBottom + flagGap + flagHeight : titleBottom;
    return { lines, fontSize: size, lineHeight, fits: contentBottom <= maxBottom };
  };

  let layout = evaluate(baseSize);
  if (!layout.fits) {
    for (let size = baseSize - s; size >= softMinSize - 1e-6; size -= s) {
      layout = evaluate(size);
      if (layout.fits) break;
    }
    if (!layout.fits) {
      for (let size = softMinSize - 0.5 * s; size >= hardMinSize; size -= 0.5 * s) {
        layout = evaluate(size);
        if (layout.fits) break;
      }
    }
  }

  ctx.restore();
  return { lines: layout.lines, fontSize: layout.fontSize, lineHeight: layout.lineHeight };
}

interface OutroTitleLayoutCacheEntry {
  key: string;
  layout: OutroTitleLayout;
}

const outroTitleLayoutCaches = new WeakMap<CanvasRenderingContext2D, OutroTitleLayoutCacheEntry>();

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
  const maxBottom = height * 0.82 - 36 * s;
  const hasFlags = model.flags.length > 0 || model.overflowFlags > 0;
  const cacheKey = `${model.title}\u0000${s}\u0000${maxWidth}\u0000${titleCenterY}\u0000${maxBottom}\u0000${hasFlags ? 1 : 0}`;
  const cached = outroTitleLayoutCaches.get(ctx);
  let titleLayout: OutroTitleLayout;
  if (cached?.key === cacheKey) {
    titleLayout = cached.layout;
  } else {
    titleLayout = layoutOutroTitle(
      ctx,
      model.title,
      s,
      maxWidth,
      titleCenterY,
      maxBottom,
      hasFlags,
    );
    outroTitleLayoutCaches.set(ctx, { key: cacheKey, layout: titleLayout });
  }
  const { lines, fontSize: titleSize, lineHeight: titleLineHeight } = titleLayout;
  const isSingleLine = lines.length === 1;
  const titleBlockTop = titleCenterY - 15 * s;
  const firstLineCenterY = isSingleLine ? titleCenterY : titleBlockTop + titleLineHeight / 2;
  const lastLineCenterY = firstLineCenterY + (lines.length - 1) * titleLineHeight;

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
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line) continue;
      ctx.fillText(line, centerX, firstLineCenterY + i * titleLineHeight);
    }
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

  const flagCenterY = lastLineCenterY + titleSize * 0.5 + 10 * s + flagSize * 0.5;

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
    { value: model.distanceText, label: "km traveled" },
    { value: model.countryValue, label: model.countryLabel },
    { value: model.legValue, label: model.legLabel },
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

  drawTopScrim(ctx, width, height, theme);

  if (frame.phase === "stop" && activeStop) {
    const hasIncomingFlight = frame.legIndex >= 0;
    const fadeOut = 1 - smoothstep(0.88, 1, frame.pauseProgress);
    const fadeIn = hasIncomingFlight ? 1 : smoothstep(0, 0.16, frame.pauseProgress);
    const stopAlpha = fadeIn * fadeOut;

    drawBottomScrim(ctx, width, height, stopAlpha);

    const model = buildStopModel(
      activeStop,
      stops,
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
      stops,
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
