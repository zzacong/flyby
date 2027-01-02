import * as THREE from "three";
import { feature } from "topojson-client";
import worldCountries from "world-atlas/countries-50m.json";

import { detectDeviceInfo } from "@/lib/exportDelivery";
import {
  stopTransport,
  type StopTransport,
  type ThemeMode,
  type TimelineFrameState,
  type TripStop,
} from "@/types";

import {
  haversineDistanceKm,
  latLngToVec3,
  peakAltitudeForLeg,
  peakCameraDistanceForLeg,
  SHORT_LEG_CAMERA_DISTANCE,
  slerpLatLng,
  STOP_CAMERA_DISTANCE,
} from "./timeline";

export interface ProjectedPoint {
  x: number;
  y: number;
  visible: boolean;
}

// ── Constants ───────────────────────────────────────────────────────────────

const DEG2RAD = Math.PI / 180;
const CAMERA_FOV_DEG = 74;
const CAMERA_NEAR = 0.01;
const CAMERA_FAR = 300;
const EARTH_SPHERE_WIDTH_SEGMENTS = 256;
const EARTH_SPHERE_HEIGHT_SEGMENTS = 128;

const HIGHLIGHT_RADIUS = 1.0018;
const ATMOSPHERE_RADIUS = 1.032;
const HAZE_RADIUS = 1.065;
const SHADOW_RADIUS = 1.0032;
const RIPPLE_RADIUS = 1.0105;
const PIN_SPRITE_RADIUS = 1.011;
const PIN_CORE_RADIUS = 1.01;
// World size per unit of camera-to-vehicle depth keeps the sprite's screen footprint constant.
const VEHICLE_ICON_APPARENT_SCALE = 0.075;
const VEHICLE_DEPTH_FLOOR = 0.06;
const VEHICLE_ICON_ANCHOR_OFFSET = 0.34;
const VEHICLE_ICON_MIN_SCALE = 0.0022;
const VEHICLE_ICON_MAX_SCALE = 0.16;
const PLANE_MIN_SCALE = 0.0016;

const ARC_BASE_LIFT = 0.0015;
const ARC_CORE_RADIUS = 0.0022;
const ARC_GLOW_RADIUS = 0.0048;
const ARC_HALO_RADIUS = 0.0098;
const ARC_TUBE_SCALE_MIN = 0.06;
const ARC_SAMPLES = 80;
const ARC_TUBULAR_SEGMENTS = 140;
const ARC_LENGTH_SAMPLES = 160;

const PIN_DEPTH_SCALE_MIN = 0.04;
const STOP_DEPTH = STOP_CAMERA_DISTANCE - 1;

// World-length per unit of camera distance, tuned for ~73px at 1080×1920.
const PLANE_APPARENT_SCALE = 0.053;

const HIGHLIGHT_WIDTH = 4096;
const HIGHLIGHT_HEIGHT = 2048;
const HIGHLIGHT_PREVIEW_WIDTH = 2048;
const HIGHLIGHT_PREVIEW_HEIGHT = 1024;
const HIGHLIGHT_PREVIEW_MAX_WIDTH = 600;
const HIGHLIGHT_LINE_WIDTH = 2.2;
const HIGHLIGHT_GLOW_WIDTH_MULTIPLIER = 2.6;

export type EarthTextureQuality = "loading" | "low" | "sharp";

export interface EarthTextureStatus {
  quality: EarthTextureQuality;
  pendingSharp: boolean;
}

interface EarthTextureSource {
  url: string;
  width: number;
  height: number;
}

interface EarthThemeTextureSet {
  low: EarthTextureSource;
  previewSharp: readonly EarthTextureSource[];
  exportSharp: readonly EarthTextureSource[];
}

// Preview starts from the 2K map and upgrades to the sharpest tier the GPU can hold.
// Exports request the 8K tier directly instead of starting low.
const EARTH_THEME_TEXTURES: Readonly<Record<ThemeMode, EarthThemeTextureSet>> = {
  daylight: {
    low: { url: "/textures/earth-day-2k.webp", width: 2048, height: 1024 },
    previewSharp: [
      { url: "/textures/earth-day-8k.webp", width: 8192, height: 4096 },
      { url: "/textures/earth-day-4k.webp", width: 4096, height: 2048 },
    ],
    exportSharp: [
      { url: "/textures/earth-day-8k.webp", width: 8192, height: 4096 },
      { url: "/textures/earth-day-4k.webp", width: 4096, height: 2048 },
    ],
  },
  night: {
    low: { url: "/textures/earth-night-2k.webp", width: 2048, height: 1024 },
    previewSharp: [
      { url: "/textures/earth-night-8k.webp", width: 8192, height: 4096 },
      { url: "/textures/earth-night-4k.webp", width: 4096, height: 2048 },
    ],
    exportSharp: [
      { url: "/textures/earth-night-8k.webp", width: 8192, height: 4096 },
      { url: "/textures/earth-night-4k.webp", width: 4096, height: 2048 },
    ],
  },
};

const EARTH_TEXTURE_LOAD_ATTEMPTS = 3;
const EARTH_TEXTURE_RETRY_DELAY_MS = 300;

// ── Small math helpers ──────────────────────────────────────────────────────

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

function arcTubeScaleForCameraDistance(cameraDistance: number): number {
  if (!Number.isFinite(cameraDistance)) return 1;
  return clamp((cameraDistance - 1) / STOP_DEPTH, ARC_TUBE_SCALE_MIN, 1);
}

function sampleArcPoint(
  from: TripStop,
  to: TripStop,
  peakAltitude: number,
  u: number,
  target: THREE.Vector3,
): THREE.Vector3 {
  const t = clamp(u, 0, 1);
  const point = slerpLatLng(from, to, t);
  const altitude = Math.sin(Math.PI * t) * peakAltitude;
  const [x, y, z] = latLngToVec3(point.lat, point.lng, 1 + ARC_BASE_LIFT + altitude);
  return target.set(x, y, z);
}

function buildArcFractions(from: TripStop, to: TripStop, peakAltitude: number): number[] {
  const fractions: number[] = [0];
  const previous = new THREE.Vector3();
  const current = new THREE.Vector3();
  sampleArcPoint(from, to, peakAltitude, 0, previous);
  let total = 0;
  for (let i = 1; i <= ARC_LENGTH_SAMPLES; i++) {
    sampleArcPoint(from, to, peakAltitude, i / ARC_LENGTH_SAMPLES, current);
    total += previous.distanceTo(current);
    fractions.push(total);
    previous.copy(current);
  }
  if (total <= 0) {
    return fractions.map((_, index) => index / ARC_LENGTH_SAMPLES);
  }
  return fractions.map((value) => value / total);
}

function arcFractionAt(fractions: readonly number[], u: number): number {
  const samples = fractions.length - 1;
  if (samples <= 0) return clamp(u, 0, 1);
  const scaled = clamp(u, 0, 1) * samples;
  const index = Math.min(samples - 1, Math.floor(scaled));
  const t = scaled - index;
  const a = fractions[index] ?? 0;
  const b = fractions[index + 1] ?? 1;
  return a + (b - a) * t;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── Country lookup (world-atlas TopoJSON → GeoJSON features) ────────────────

interface PolygonGeometry {
  type: "Polygon";
  coordinates: number[][][];
}

interface MultiPolygonGeometry {
  type: "MultiPolygon";
  coordinates: number[][][][];
}

type CountryGeometry = PolygonGeometry | MultiPolygonGeometry;

interface CountryFeature {
  type: "Feature";
  id?: string | number | null;
  properties: { name?: string } | null;
  geometry: CountryGeometry | null;
}

interface CountryFeatureCollection {
  type: "FeatureCollection";
  features: CountryFeature[];
}

type TopologyArgument = Parameters<typeof feature>[0];
type TopologyObjectArgument = Parameters<typeof feature>[1];

let countryFeatures: CountryFeature[] | null = null;
let countryLookup: Map<string, CountryFeature> | null = null;

function normalizeIsoNumeric(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const raw = typeof value === "number" ? String(Math.trunc(value)) : value.trim();
  if (!/^\d{1,3}$/.test(raw)) return null;
  return raw.padStart(3, "0");
}

function getCountryFeatures(): CountryFeature[] {
  if (!countryFeatures) {
    const features: CountryFeature[] = [];
    const map = new Map<string, CountryFeature>();
    try {
      const topology = worldCountries as unknown as TopologyArgument;
      const countries = topology.objects.countries as TopologyObjectArgument;
      const collection = feature(topology, countries) as unknown as CountryFeatureCollection;
      for (const country of collection.features) {
        features.push(country);
        const id = normalizeIsoNumeric(country.id);
        if (id && !map.has(id)) map.set(id, country);
      }
    } catch (error) {
      console.warn("Flyby: country highlight lookup unavailable.", error);
    }
    countryFeatures = features;
    countryLookup = map;
  }
  return countryFeatures;
}

function getCountryFeature(isoNumeric: string): CountryFeature | undefined {
  getCountryFeatures();
  const key = normalizeIsoNumeric(isoNumeric);
  return key && countryLookup ? countryLookup.get(key) : undefined;
}

// ── Close-up vector map detail (10m Natural Earth land + borders) ───────────

const LOCAL_DETAIL_CANVAS_SIZE = 3072;
const LOCAL_DETAIL_SPAN_DEG = 12;
const LOCAL_DETAIL_HALF_SPAN_DEG = LOCAL_DETAIL_SPAN_DEG / 2;
// The 12° vector tile only covers the viewport until the camera pulls back
// past ~1.15 Earth radii, so it fades out while the wide-range map sharpening
// and highlight fade continue smoothly over the whole zoom range.
const LOCAL_DETAIL_FADE_START = SHORT_LEG_CAMERA_DISTANCE + 0.05;
const LOCAL_DETAIL_FADE_END = SHORT_LEG_CAMERA_DISTANCE + 0.11;

interface DetailRing {
  points: number[][];
  minLng: number;
  minLat: number;
  maxLng: number;
  maxLat: number;
}

interface DetailPolygon {
  rings: DetailRing[];
  minLng: number;
  minLat: number;
  maxLng: number;
  maxLat: number;
  isoNumeric: string | null;
}

let localDetailPolygons: DetailPolygon[] | null = null;
let localDetailPromise: Promise<void> | null = null;
let fallbackDetailPolygons: DetailPolygon[] | null = null;

function toDetailPolygons(collection: CountryFeatureCollection): DetailPolygon[] {
  const polygons: DetailPolygon[] = [];
  for (const country of collection.features) {
    const geometry = country.geometry;
    if (!geometry) continue;
    const isoNumeric = normalizeIsoNumeric(country.id);
    const polygonCoordinates =
      geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
    for (const polygonCoordinatesRings of polygonCoordinates) {
      const rings: DetailRing[] = [];
      let minLng = Infinity;
      let minLat = Infinity;
      let maxLng = -Infinity;
      let maxLat = -Infinity;
      for (const ringPoints of polygonCoordinatesRings) {
        if (!Array.isArray(ringPoints) || ringPoints.length < 3) continue;
        let rMinLng = Infinity;
        let rMinLat = Infinity;
        let rMaxLng = -Infinity;
        let rMaxLat = -Infinity;
        const points: number[][] = [];
        for (const point of ringPoints) {
          const lng = point[0];
          const lat = point[1];
          if (
            lng === undefined ||
            lat === undefined ||
            !Number.isFinite(lng) ||
            !Number.isFinite(lat)
          ) {
            continue;
          }
          points.push([lng, lat]);
          if (lng < rMinLng) rMinLng = lng;
          if (lng > rMaxLng) rMaxLng = lng;
          if (lat < rMinLat) rMinLat = lat;
          if (lat > rMaxLat) rMaxLat = lat;
        }
        if (points.length < 3) continue;
        rings.push({ points, minLng: rMinLng, minLat: rMinLat, maxLng: rMaxLng, maxLat: rMaxLat });
        if (rMinLng < minLng) minLng = rMinLng;
        if (rMaxLng > maxLng) maxLng = rMaxLng;
        if (rMinLat < minLat) minLat = rMinLat;
        if (rMaxLat > maxLat) maxLat = rMaxLat;
      }
      if (rings.length === 0) continue;
      polygons.push({ rings, minLng, minLat, maxLng, maxLat, isoNumeric });
    }
  }
  return polygons;
}

function loadLocalDetailPolygons(): Promise<void> {
  if (!localDetailPromise) {
    localDetailPromise = import("world-atlas/countries-10m.json")
      .then((module) => {
        const topology = module.default as unknown as TopologyArgument;
        const countries = feature(
          topology,
          topology.objects.countries as TopologyObjectArgument,
        ) as unknown as CountryFeatureCollection;
        localDetailPolygons = toDetailPolygons(countries);
      })
      .catch((error: unknown) => {
        console.warn("Flyby: close-up vector map detail unavailable.", error);
        localDetailPolygons = [];
      });
  }
  return localDetailPromise;
}

function getLocalDetailPolygons(): DetailPolygon[] | null {
  return localDetailPolygons && localDetailPolygons.length > 0 ? localDetailPolygons : null;
}

// The 50m countries are already in the main bundle for highlights and land
// masks, so preview close-ups can render crisp vector coastlines immediately
// while the detailed 10m tile downloads in the background; exports await it.
function getFallbackDetailPolygons(): DetailPolygon[] {
  if (!fallbackDetailPolygons) {
    fallbackDetailPolygons = toDetailPolygons({
      type: "FeatureCollection",
      features: getCountryFeatures(),
    });
  }
  return fallbackDetailPolygons;
}

function traceDetailRing(
  ctx: CanvasRenderingContext2D,
  ring: DetailRing,
  minLng: number,
  maxLat: number,
  size: number,
  spanLng: number,
  spanLat: number,
  centerLng: number,
): void {
  let previousLng = centerLng;
  let started = false;
  for (const point of ring.points) {
    const rawLng = point[0];
    const lat = point[1];
    if (rawLng === undefined || lat === undefined) continue;
    let lng = rawLng;
    if (!started) {
      lng = centerLng + ((((rawLng - centerLng + 180) % 360) + 360) % 360) - 180;
    } else {
      while (lng - previousLng > 180) lng -= 360;
      while (lng - previousLng < -180) lng += 360;
    }
    previousLng = lng;
    const x = ((lng - minLng) / spanLng) * size;
    const y = ((maxLat - lat) / spanLat) * size;
    if (!started) {
      ctx.moveTo(x, y);
      started = true;
    } else {
      ctx.lineTo(x, y);
    }
  }
  if (started) ctx.closePath();
}

function drawLocalDetailCanvas(
  canvas: HTMLCanvasElement,
  centerLng: number,
  centerLat: number,
  highlightedIsos: ReadonlySet<string>,
): boolean {
  const size = canvas.width;
  const minLng = centerLng - LOCAL_DETAIL_HALF_SPAN_DEG;
  const minLat = centerLat - LOCAL_DETAIL_HALF_SPAN_DEG;
  const maxLat = centerLat + LOCAL_DETAIL_HALF_SPAN_DEG;
  if (minLng < -180 || minLng + LOCAL_DETAIL_SPAN_DEG > 180) return false;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  const polygons = getLocalDetailPolygons() ?? getFallbackDetailPolygons();

  const margin = 0.25;
  const visible = polygons.filter(
    (polygon) =>
      polygon.maxLng >= minLng - margin &&
      polygon.minLng <= minLng + LOCAL_DETAIL_SPAN_DEG + margin &&
      polygon.maxLat >= minLat - margin &&
      polygon.minLat <= maxLat + margin,
  );
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = "rgb(255, 0, 0)";
  ctx.beginPath();
  for (const polygon of visible) {
    for (const ring of polygon.rings) {
      traceDetailRing(
        ctx,
        ring,
        minLng,
        maxLat,
        size,
        LOCAL_DETAIL_SPAN_DEG,
        LOCAL_DETAIL_SPAN_DEG,
        centerLng,
      );
    }
  }
  ctx.fill("evenodd");

  // Blue channel marks visited countries so close-ups can tint them crisply
  // with the 10m vector tile instead of the coarse global highlight canvas.
  ctx.globalCompositeOperation = "lighter";
  if (highlightedIsos.size > 0) {
    ctx.fillStyle = "rgb(0, 0, 255)";
    ctx.beginPath();
    for (const polygon of visible) {
      if (!polygon.isoNumeric || !highlightedIsos.has(polygon.isoNumeric)) continue;
      for (const ring of polygon.rings) {
        traceDetailRing(
          ctx,
          ring,
          minLng,
          maxLat,
          size,
          LOCAL_DETAIL_SPAN_DEG,
          LOCAL_DETAIL_SPAN_DEG,
          centerLng,
        );
      }
    }
    ctx.fill("evenodd");
  }

  // Add borders in the green channel so land coverage (red) stays intact.
  ctx.strokeStyle = "rgb(0, 255, 0)";
  ctx.lineWidth = Math.max(1.4, size / 1100);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  for (const polygon of visible) {
    for (const ring of polygon.rings) {
      traceDetailRing(
        ctx,
        ring,
        minLng,
        maxLat,
        size,
        LOCAL_DETAIL_SPAN_DEG,
        LOCAL_DETAIL_SPAN_DEG,
        centerLng,
      );
    }
  }
  ctx.stroke();
  ctx.globalCompositeOperation = "source-over";
  return true;
}

// ── Theme palette ───────────────────────────────────────────────────────────

interface ArcColorSwatch {
  core: number;
  glow: number;
  halo: number;
}

const LEG_ARC_PALETTE: readonly ArcColorSwatch[] = [
  { core: 0xfff5d6, glow: 0xf59e0b, halo: 0xfbbf24 }, // Amber Gold
  { core: 0xe0faff, glow: 0x06b6d4, halo: 0x38bdf8 }, // Sky Cyan
  { core: 0xffe4ec, glow: 0xf43f5e, halo: 0xfb7185 }, // Coral Rose
  { core: 0xdcfef2, glow: 0x10b981, halo: 0x34d399 }, // Emerald Mint
  { core: 0xf3e8ff, glow: 0xa855f7, halo: 0xc084fc }, // Violet Orchid
  { core: 0xffedd5, glow: 0xf97316, halo: 0xfb923c }, // Sunset Orange
  { core: 0xe0e7ff, glow: 0x6366f1, halo: 0x818cf8 }, // Periwinkle Indigo
  { core: 0xfce7f3, glow: 0xec4899, halo: 0xf472b6 }, // Fuchsia Pink
];

interface ArcMaterialSet {
  core: THREE.MeshBasicMaterial;
  glow: THREE.MeshBasicMaterial;
  halo: THREE.MeshBasicMaterial;
}

interface PinMaterialSet {
  glowVisited: THREE.SpriteMaterial;
  glowActive: THREE.SpriteMaterial;
  coreVisited: THREE.MeshBasicMaterial;
  coreActive: THREE.MeshBasicMaterial;
}

function stopSwatchIndex(stopIndex: number): number {
  // Stop 0 (origin) uses leg 0's color; every destination stop i >= 1 matches its incoming leg (i - 1).
  const legIndex = Math.max(0, stopIndex - 1);
  return legIndex % LEG_ARC_PALETTE.length;
}

interface ThemePalette {
  background: number;
  domeTop: number;
  domeBottom: number;
  exposure: number;
  starOpacity: number;
  atmosphereInner: number;
  atmosphereOuter: number;
  atmosphereIntensity: number;
  hazeInner: number;
  hazeOuter: number;
  hazeIntensity: number;
  ambientColor: number;
  ambientIntensity: number;
  sunColor: number;
  sunIntensity: number;
  earthEmissive: number;
  earthEmissiveIntensity: number;
  arcGlowOpacity: number;
  arcHaloOpacity: number;
  pinGlowVisitedOpacity: number;
  pinGlowActiveOpacity: number;
  planeWhiteEmissive: number;
  planeGreyEmissive: number;
  planeAccentEmissive: number;
  shadowOpacity: number;
  highlightFill: string;
  highlightStroke: string;
  highlightGlow: string;
}

const THEME_PALETTES: Record<ThemeMode, ThemePalette> = {
  night: {
    background: 0x040b16,
    domeTop: 0x081729,
    domeBottom: 0x02060e,
    exposure: 1.0,
    starOpacity: 0.95,
    atmosphereInner: 0x2a5282,
    atmosphereOuter: 0x17335a,
    atmosphereIntensity: 0.48,
    hazeInner: 0x2a5282,
    hazeOuter: 0x1a375f,
    hazeIntensity: 0.11,
    ambientColor: 0xa9c0ff,
    ambientIntensity: 1.1,
    sunColor: 0xbcd2ff,
    sunIntensity: 0.55,
    earthEmissive: 0x0b1a2e,
    earthEmissiveIntensity: 0.18,
    arcGlowOpacity: 0.72,
    arcHaloOpacity: 0.24,
    pinGlowVisitedOpacity: 0.82,
    pinGlowActiveOpacity: 1,
    planeWhiteEmissive: 0.5,
    planeGreyEmissive: 0.42,
    planeAccentEmissive: 0.95,
    shadowOpacity: 0.34,
    highlightFill: "rgba(184, 107, 67, 0.72)",
    highlightStroke: "#F8B878",
    highlightGlow: "rgba(248, 184, 120, 0.28)",
  },
  daylight: {
    background: 0x0c1f3a,
    domeTop: 0x163663,
    domeBottom: 0x0d2240,
    exposure: 1.06,
    starOpacity: 0.36,
    atmosphereInner: 0x5a8ec8,
    atmosphereOuter: 0x2f5f96,
    atmosphereIntensity: 0.7,
    hazeInner: 0x5a8ec8,
    hazeOuter: 0x3a6ea5,
    hazeIntensity: 0.12,
    ambientColor: 0xdbeafe,
    ambientIntensity: 1.45,
    sunColor: 0xfff6e8,
    sunIntensity: 2.6,
    earthEmissive: 0x0b1a2e,
    earthEmissiveIntensity: 0.18,
    arcGlowOpacity: 0.76,
    arcHaloOpacity: 0.26,
    pinGlowVisitedOpacity: 0.78,
    pinGlowActiveOpacity: 1,
    planeWhiteEmissive: 0.22,
    planeGreyEmissive: 0.18,
    planeAccentEmissive: 0.7,
    shadowOpacity: 0.24,
    highlightFill: "rgba(251, 191, 36, 0.34)",
    highlightStroke: "#FDE68A",
    highlightGlow: "rgba(253, 230, 138, 0.28)",
  },
};

// ── Country highlight canvas ────────────────────────────────────────────────

function traceRing(
  ctx: CanvasRenderingContext2D,
  ring: readonly number[][],
  scaleX: number,
  scaleY: number,
): void {
  let started = false;
  let continuous = true;
  let previousLng = 0;

  for (const coordinate of ring) {
    const lng = coordinate[0];
    const lat = coordinate[1];
    if (lng === undefined || lat === undefined || !Number.isFinite(lng) || !Number.isFinite(lat)) {
      continue;
    }
    const x = (lng + 180) * scaleX;
    const y = (90 - lat) * scaleY;

    if (started && Math.abs(lng - previousLng) > 180) {
      // Antimeridian jump: break the stroke and start a fresh subpath.
      continuous = false;
      ctx.moveTo(x, y);
      previousLng = lng;
      continue;
    }

    if (started) {
      ctx.lineTo(x, y);
    } else {
      ctx.moveTo(x, y);
      started = true;
    }
    previousLng = lng;
  }

  if (started && continuous) ctx.closePath();
}

function drawCountryFeature(
  ctx: CanvasRenderingContext2D,
  feature: CountryFeature,
  width: number,
  height: number,
): void {
  const geometry = feature.geometry;
  if (!geometry) return;
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  const scaleX = width / 360;
  const scaleY = height / 180;

  for (const polygon of polygons) {
    ctx.beginPath();
    for (const ring of polygon) traceRing(ctx, ring, scaleX, scaleY);
    ctx.fill("evenodd");
    ctx.stroke();
  }
}

function paintCountryHighlights(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  visitedIsoNumerics: readonly string[],
  theme: ThemeMode,
): void {
  if (visitedIsoNumerics.length === 0) return;

  const palette = THEME_PALETTES[theme];
  const baseLineWidth = HIGHLIGHT_LINE_WIDTH * (canvas.width / HIGHLIGHT_WIDTH);
  const seen = new Set<string>();

  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.shadowBlur = 0;
  ctx.shadowColor = "transparent";

  for (const isoNumeric of visitedIsoNumerics) {
    const key = normalizeIsoNumeric(isoNumeric);
    if (!key || seen.has(key)) continue;
    seen.add(key);

    const feature = getCountryFeature(key);
    if (!feature) continue;

    // Two-pass strokes avoid Gaussian shadowBlur, which stalls iOS Safari CoreGraphics.
    ctx.fillStyle = palette.highlightFill;
    ctx.strokeStyle = palette.highlightGlow;
    ctx.lineWidth = baseLineWidth * HIGHLIGHT_GLOW_WIDTH_MULTIPLIER;
    drawCountryFeature(ctx, feature, canvas.width, canvas.height);

    ctx.fillStyle = "transparent";
    ctx.strokeStyle = palette.highlightStroke;
    ctx.lineWidth = baseLineWidth;
    drawCountryFeature(ctx, feature, canvas.width, canvas.height);
  }
}

function createLandMaskTexture(): THREE.CanvasTexture {
  const width = 2048;
  const height = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    for (const country of getCountryFeatures()) {
      drawCountryFeature(ctx, country, width, height);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = THREE.NoColorSpace;
  return texture;
}

function drawCountryHighlight(
  canvas: HTMLCanvasElement,
  visitedIsoNumerics: readonly string[],
  theme: ThemeMode,
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  paintCountryHighlights(ctx, canvas, visitedIsoNumerics, theme);
}

// ── Procedural airliner geometry ────────────────────────────────────────────

interface AirlinerGeometries {
  fuselage: THREE.BufferGeometry;
  wing: THREE.BufferGeometry;
  stabilizer: THREE.BufferGeometry;
  fin: THREE.BufferGeometry;
  winglet: THREE.BufferGeometry;
  nacelle: THREE.BufferGeometry;
  intake: THREE.BufferGeometry;
  pylon: THREE.BufferGeometry;
  cockpit: THREE.BufferGeometry;
  accent: THREE.BufferGeometry;
  all: THREE.BufferGeometry[];
}

function buildFuselageProfile(): THREE.Vector2[] {
  const control = [
    new THREE.Vector2(0.012, -0.5),
    new THREE.Vector2(0.034, -0.462),
    new THREE.Vector2(0.06, -0.39),
    new THREE.Vector2(0.082, -0.28),
    new THREE.Vector2(0.095, -0.15),
    new THREE.Vector2(0.101, 0.0),
    new THREE.Vector2(0.102, 0.15),
    new THREE.Vector2(0.096, 0.28),
    new THREE.Vector2(0.082, 0.38),
    new THREE.Vector2(0.06, 0.448),
    new THREE.Vector2(0.034, 0.486),
    new THREE.Vector2(0.01, 0.5),
  ];
  const curve = new THREE.SplineCurve(control);
  return curve
    .getPoints(44)
    .map((point) => new THREE.Vector2(Math.max(0.004, point.x), clamp(point.y, -0.5, 0.5)));
}

function buildWingGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  // Shape space: x = span, y = forward (+Z after rotating).
  shape.moveTo(0.05, 0.18);
  shape.lineTo(0.545, -0.085);
  shape.quadraticCurveTo(0.572, -0.12, 0.552, -0.175);
  shape.lineTo(0.058, -0.14);
  shape.closePath();

  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.036,
    bevelEnabled: true,
    bevelThickness: 0.009,
    bevelSize: 0.009,
    bevelSegments: 2,
    curveSegments: 8,
    steps: 1,
  });
  geometry.rotateX(Math.PI / 2);
  geometry.translate(0, 0.018, 0);
  return geometry;
}

function buildStabilizerGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0.025, -0.3);
  shape.lineTo(0.215, -0.415);
  shape.lineTo(0.205, -0.468);
  shape.lineTo(0.03, -0.432);
  shape.closePath();

  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.024,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.006,
    bevelSegments: 2,
    curveSegments: 4,
    steps: 1,
  });
  geometry.rotateX(Math.PI / 2);
  geometry.translate(0, 0.012, 0);
  return geometry;
}

function buildFinGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  // Shape space: x = forward (+Z world), y = up. Extruded across X.
  shape.moveTo(-0.205, 0.06);
  shape.lineTo(-0.34, 0.25);
  shape.quadraticCurveTo(-0.365, 0.262, -0.4, 0.258);
  shape.lineTo(-0.475, 0.06);
  shape.closePath();

  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.03,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.006,
    bevelSegments: 2,
    curveSegments: 6,
    steps: 1,
  });
  geometry.rotateY(-Math.PI / 2);
  geometry.translate(0.015, 0, 0);
  return geometry;
}

function buildNacelleGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.CylinderGeometry(0.037, 0.027, 0.13, 18, 1, false);
  geometry.rotateX(Math.PI / 2);
  return geometry;
}

function buildAirlinerGeometries(): AirlinerGeometries {
  const fuselage = new THREE.LatheGeometry(buildFuselageProfile(), 28);
  fuselage.rotateX(Math.PI / 2);

  const wing = buildWingGeometry();
  const stabilizer = buildStabilizerGeometry();
  const fin = buildFinGeometry();
  const winglet = new THREE.BoxGeometry(0.014, 0.078, 0.105);
  const nacelle = buildNacelleGeometry();
  const intake = new THREE.CircleGeometry(0.031, 18);
  const pylon = new THREE.BoxGeometry(0.018, 0.05, 0.085);
  const cockpit = new THREE.SphereGeometry(1, 16, 12);
  cockpit.scale(0.05, 0.026, 0.062);
  const accent = new THREE.BoxGeometry(0.034, 0.028, 0.088);

  return {
    fuselage,
    wing,
    stabilizer,
    fin,
    winglet,
    nacelle,
    intake,
    pylon,
    cockpit,
    accent,
    all: [fuselage, wing, stabilizer, fin, winglet, nacelle, intake, pylon, cockpit, accent],
  };
}

// ── Shaders ─────────────────────────────────────────────────────────────────

const ATMOSPHERE_VERTEX_SHADER = /* glsl */ `
varying vec3 vViewNormal;
varying vec3 vViewDirection;

void main() {
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  vViewNormal = normalize(normalMatrix * normal);
  vViewDirection = normalize(-mvPosition.xyz);
  gl_Position = projectionMatrix * mvPosition;
}
`;

const ATMOSPHERE_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uInnerColor;
uniform vec3 uOuterColor;
uniform float uIntensity;
uniform float uRange;
uniform float uPower;

varying vec3 vViewNormal;
varying vec3 vViewDirection;

void main() {
  // BackSide shell: facing grows from 0 at the outer silhouette to uRange at Earth's limb.
  float facing = max(0.0, -dot(normalize(vViewNormal), normalize(vViewDirection)));
  float t = clamp(facing / uRange, 0.0, 1.0);
  float glow = pow(t, uPower) * 0.9 + pow(t, 2.2) * 0.1;
  vec3 color = mix(uOuterColor, uInnerColor, pow(t, 1.8));
  gl_FragColor = vec4(color * glow * uIntensity, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const EARTH_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorldNormal;
varying vec3 vWorldPosition;

void main() {
  vUv = uv;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vWorldPosition = worldPosition.xyz;
  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}
`;

// Shared blue-dominant / low-luminance test that separates Blue Marble water
// from land, snow and cloud without a separate land mask.
const EARTH_OCEAN_MASK_GLSL = /* glsl */ `
const vec3 LUMA_WEIGHTS = vec3(0.2126, 0.7152, 0.0722);

float earthOceanMask(vec3 color) {
  float luma = dot(color, LUMA_WEIGHTS);
  float maxRG = max(color.r, color.g);
  float blueRatio = (color.b - maxRG) / max(color.b + maxRG, 1e-4);
  float ocean = smoothstep(0.1, 0.45, blueRatio) * (1.0 - smoothstep(0.45, 0.8, luma));
  // Dark tropical rainforest reads nearly as blue as hazy water in Blue Marble,
  // so reclaim any bright-enough pixel whose green/red channels rival blue as land.
  float greenBias = color.g - color.b * 0.92;
  float warmBias = color.r + color.g - color.b * 1.45;
  float greenLand = smoothstep(0.0, 0.015, greenBias);
  float warmLand = smoothstep(0.0, 0.05, warmBias);
  float relief = smoothstep(0.002, 0.012, maxRG);
  return ocean * (1.0 - max(greenLand, warmLand) * relief);
}
`;

// Seamless object-space micro-detail that fades in at close zoom, where the
// global equirectangular map is magnified far beyond its native texel size.
const EARTH_DETAIL_GLSL = /* glsl */ `
float earthHash(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float earthNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n000 = earthHash(i);
  float n100 = earthHash(i + vec3(1.0, 0.0, 0.0));
  float n010 = earthHash(i + vec3(0.0, 1.0, 0.0));
  float n110 = earthHash(i + vec3(1.0, 1.0, 0.0));
  float n001 = earthHash(i + vec3(0.0, 0.0, 1.0));
  float n101 = earthHash(i + vec3(1.0, 0.0, 1.0));
  float n011 = earthHash(i + vec3(0.0, 1.0, 1.0));
  float n111 = earthHash(i + vec3(1.0, 1.0, 1.0));
  float nx00 = mix(n000, n100, f.x);
  float nx10 = mix(n010, n110, f.x);
  float nx01 = mix(n001, n101, f.x);
  float nx11 = mix(n011, n111, f.x);
  float nxy0 = mix(nx00, nx10, f.y);
  float nxy1 = mix(nx01, nx11, f.y);
  return mix(nxy0, nxy1, f.z);
}

float earthDetailNoise(vec3 dir) {
  float detail = earthNoise(dir * 900.0) * 0.42;
  detail += earthNoise(dir * 2300.0 + 17.0) * 0.30;
  detail += earthNoise(dir * 5600.0 + 43.0) * 0.20;
  detail += earthNoise(dir * 12500.0 + 71.0) * 0.08;
  return detail;
}
`;

const DAY_EARTH_FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D uDayMap;
uniform sampler2D uLocalMap;
uniform vec4 uLocalBounds;
uniform float uDetailAmount;
uniform float uLocalAmount;
uniform vec2 uDetailTexel;
uniform vec3 uSunColor;
uniform float uSunIntensity;
uniform vec3 uAmbientColor;
uniform float uAmbientIntensity;
uniform vec3 uEmissive;
uniform float uEmissiveIntensity;
uniform vec3 uSunDirection;
uniform vec3 uOceanDeep;
uniform vec3 uOceanShallow;
uniform vec3 uAtmosphereInner;
uniform float uRimIntensity;

varying vec2 vUv;
varying vec3 vWorldNormal;
varying vec3 vWorldPosition;

${EARTH_OCEAN_MASK_GLSL}
${EARTH_DETAIL_GLSL}

void main() {
  vec3 day = texture2D(uDayMap, vUv).rgb;
  float detailAmount = clamp(uDetailAmount, 0.0, 1.0);
  float localAmount = clamp(uLocalAmount, 0.0, 1.0);
  if (detailAmount > 0.001) {
    vec2 texel = uDetailTexel * 1.4;
    vec3 blur = texture2D(uDayMap, vUv + vec2(texel.x, 0.0)).rgb;
    blur += texture2D(uDayMap, vUv - vec2(texel.x, 0.0)).rgb;
    blur += texture2D(uDayMap, vUv + vec2(0.0, texel.y)).rgb;
    blur += texture2D(uDayMap, vUv - vec2(0.0, texel.y)).rgb;
    day = max(day + (day - blur * 0.25) * (1.15 * detailAmount), 0.0);
  }
  float luma = max(dot(day, LUMA_WEIGHTS), 1e-4);
  float ocean = earthOceanMask(day);
  float grain = 0.0;
  float localBorder = 0.0;
  float localHighlight = 0.0;
  if (detailAmount > 0.001) {
    vec3 surfaceDir = normalize(vWorldPosition);
    grain = earthDetailNoise(surfaceDir) - 0.5;
    if (localAmount > 0.001 && uLocalBounds.z > 0.0) {
      float lat = degrees(asin(clamp(surfaceDir.y, -1.0, 1.0)));
      float lng = mod(degrees(atan(surfaceDir.z, -surfaceDir.x)) - 180.0 + 540.0, 360.0) - 180.0;
      vec2 localUv = vec2(
        (lng - uLocalBounds.x) / uLocalBounds.z,
        (lat - uLocalBounds.y) / uLocalBounds.w
      );
      if (all(greaterThanEqual(localUv, vec2(0.0))) && all(lessThanEqual(localUv, vec2(1.0)))) {
        vec3 local = texture2D(uLocalMap, localUv).rgb;
        float edge = smoothstep(
          0.0,
          0.03,
          min(min(localUv.x, 1.0 - localUv.x), min(localUv.y, 1.0 - localUv.y))
        );
        float localWeight = localAmount * edge;
        ocean = mix(ocean, 1.0 - max(local.r, local.g), localWeight);
        localBorder = local.g * localWeight;
        localHighlight = local.b * localWeight;
      }
    }
  }

  // Land: lift saturation and exposure so continents read sunlit and verdant.
  vec3 land = mix(vec3(luma), day, 1.32) * 1.55;
  land = mix(land, vec3(1.1), smoothstep(0.55, 0.9, luma) * 0.35);
  land *= 1.0 + grain * (0.85 * detailAmount);
  land = clamp(land, 0.0, 1.2);

  // Ocean: rebuild the near-black Blue Marble water as vivid sapphire, using
  // the texture's own bathymetry to vary deep basins and shallow ridges.
  float bathymetry = pow(smoothstep(0.0012, 0.055, luma), 0.65);
  vec3 sea = mix(uOceanDeep, uOceanShallow, bathymetry);
  sea *= (0.9 + 0.18 * smoothstep(0.001, 0.03, luma)) * (1.0 + grain * (0.3 * detailAmount));

  vec3 albedo = mix(land, sea, ocean);
  albedo = mix(albedo, vec3(0.984, 0.749, 0.141), localHighlight * 0.24);
  albedo = mix(albedo, vec3(1.0, 0.94, 0.8), localBorder * 0.3);

  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition - vWorldPosition);
  vec3 L = normalize(uSunDirection);
  float diffuse = clamp(dot(N, L) * 0.82 + 0.18, 0.0, 1.0);
  float hemisphere = 0.5 + 0.5 * N.y;
  vec3 light = uAmbientColor * uAmbientIntensity * (0.24 + 0.1 * hemisphere)
    + uSunColor * uSunIntensity * diffuse * 0.235;

  vec3 color = albedo * light;
  color += uEmissive * uEmissiveIntensity;
  float rim = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.0);
  color += uAtmosphereInner * rim * uRimIntensity;

  gl_FragColor = vec4(max(color, 0.0), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const NIGHT_EARTH_FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D uNightMap;
uniform sampler2D uLandMask;
uniform sampler2D uLocalMap;
uniform vec4 uLocalBounds;
uniform float uDetailAmount;
uniform float uLocalAmount;
uniform vec2 uDetailTexel;
uniform vec3 uSunDirection;
uniform vec3 uOceanDeep;
uniform vec3 uOceanShallow;
uniform vec3 uLandLow;
uniform vec3 uLandHigh;
uniform vec3 uCityColor;
uniform vec3 uCityCore;
uniform vec3 uRimColor;
uniform float uRimIntensity;

varying vec2 vUv;
varying vec3 vWorldNormal;
varying vec3 vWorldPosition;

${EARTH_OCEAN_MASK_GLSL}
${EARTH_DETAIL_GLSL}

void main() {
  vec3 night = texture2D(uNightMap, vUv).rgb;
  float detailAmount = clamp(uDetailAmount, 0.0, 1.0);
  float localAmount = clamp(uLocalAmount, 0.0, 1.0);
  float nightLuma = max(dot(night, LUMA_WEIGHTS), 1e-4);
  float grain = 0.0;
  float localBorder = 0.0;
  float localHighlight = 0.0;
  // Black Marble's unlit land is as blue as its water, so classify using the
  // country-polygon land mask while keeping bathymetry from the texture.
  float rawLandMask = texture2D(uLandMask, vUv).r;
  float crispLandMask = smoothstep(0.35, 0.65, rawLandMask);
  float landMask = mix(rawLandMask, crispLandMask, detailAmount);
  float ocean = 1.0 - landMask;
  if (detailAmount > 0.001) {
    vec3 surfaceDir = normalize(vWorldPosition);
    grain = earthDetailNoise(surfaceDir) - 0.5;
    if (localAmount > 0.001 && uLocalBounds.z > 0.0) {
      float lat = degrees(asin(clamp(surfaceDir.y, -1.0, 1.0)));
      float lng = mod(degrees(atan(surfaceDir.z, -surfaceDir.x)) - 180.0 + 540.0, 360.0) - 180.0;
      vec2 localUv = vec2(
        (lng - uLocalBounds.x) / uLocalBounds.z,
        (lat - uLocalBounds.y) / uLocalBounds.w
      );
      if (all(greaterThanEqual(localUv, vec2(0.0))) && all(lessThanEqual(localUv, vec2(1.0)))) {
        vec3 local = texture2D(uLocalMap, localUv).rgb;
        float edge = smoothstep(
          0.0,
          0.03,
          min(min(localUv.x, 1.0 - localUv.x), min(localUv.y, 1.0 - localUv.y))
        );
        float localWeight = localAmount * edge;
        ocean = mix(ocean, 1.0 - max(local.r, local.g), localWeight);
        localBorder = local.g * localWeight;
        localHighlight = local.b * localWeight;
      }
    }
  }

  // Deep midnight navy-teal oceans with bathymetry streaks from the night map.
  float bathymetry = pow(smoothstep(0.0012, 0.055, nightLuma), 0.65);
  vec3 sea = mix(uOceanDeep, uOceanShallow, bathymetry);
  sea *= (0.9 + 0.2 * smoothstep(0.001, 0.03, nightLuma)) * (1.0 + grain * (0.1 * detailAmount));

  // Unvisited continents stay a touch lighter than the midnight ocean.
  float terrain = smoothstep(0.0, 0.09, nightLuma);
  vec3 land = mix(uLandLow, uLandHigh, terrain);
  land += (night - vec3(nightLuma)) * 0.18;
  land *= 1.0 + grain * (0.14 * detailAmount);

  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition - vWorldPosition);
  vec3 L = normalize(uSunDirection);
  float facing = max(dot(N, V), 0.0);
  float volume = mix(0.6, 1.0, pow(facing, 0.45));
  float directional = 0.72 + 0.36 * clamp(dot(N, L) * 0.78 + 0.36, 0.0, 1.0);

  vec3 base = mix(land, sea, ocean);
  base = mix(base, vec3(0.722, 0.42, 0.263), localHighlight * 0.32);
  base = mix(base, vec3(0.45, 0.58, 0.82), localBorder * 0.26);
  vec3 color = base * volume * directional;

  // City lights: Black Marble is blue-tinted everywhere, so isolate warm
  // neutral/bright pixels (red and green outrunning blue) and boost to gold.
  float citySignal = max(0.0, night.r - night.b * 0.45 + (night.g - night.b) * 0.25);
  float cityIntensity = pow(clamp(citySignal * 20.0, 0.0, 1.0), 1.15);
  // Close-ups magnify dense metro clusters; keep only their bright cores so
  // the map reads as city lights instead of a washed-out white landmass.
  float closeCityIntensity =
    smoothstep(0.55, 0.85, citySignal) * smoothstep(0.08, 0.28, nightLuma) * 0.45;
  cityIntensity = mix(cityIntensity, closeCityIntensity, detailAmount);
  vec3 cityLight = mix(uCityColor, uCityCore, pow(cityIntensity, 2.0));
  color += cityLight * cityIntensity * (0.7 + 0.3 * volume) * (0.78 + 0.22 * directional);

  float rim = pow(1.0 - facing, 2.6);
  color += uRimColor * rim * uRimIntensity;

  gl_FragColor = vec4(max(color, 0.0), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const STAR_VERTEX_SHADER = /* glsl */ `
attribute vec3 aColor;
attribute float aSize;
attribute float aPhase;

uniform float uPixelRatio;
uniform float uTime;
uniform float uOpacity;

varying vec3 vColor;
varying float vAlpha;

void main() {
  vColor = aColor;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  float twinkle = 0.72 + 0.28 * sin(uTime * (0.7 + aPhase * 1.6) + aPhase * 37.0);
  float depthScale = clamp(42.0 / max(1.0, -mvPosition.z), 0.65, 1.5);
  gl_PointSize = aSize * depthScale * uPixelRatio;
  vAlpha = uOpacity * twinkle;
}
`;

const STAR_FRAGMENT_SHADER = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;

void main() {
  float d = length(gl_PointCoord - vec2(0.5));
  float core = smoothstep(0.5, 0.0, d);
  float alpha = core * core * vAlpha;
  gl_FragColor = vec4(vColor * alpha, 1.0);
}
`;

const INCOMING_HIGHLIGHT_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
varying vec3 vUnitPos;
void main() {
  vUv = uv;
  vUnitPos = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const INCOMING_HIGHLIGHT_FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uOrigin;
uniform float uProgress;
uniform float uOpacity;
varying vec2 vUv;
varying vec3 vUnitPos;
void main() {
  vec4 tex = texture2D(uMap, vUv);
  if (tex.a <= 0.001) discard;
  float dist = acos(clamp(dot(normalize(vUnitPos), normalize(uOrigin)), -1.0, 1.0));
  float radius = mix(-0.10, 0.92, uProgress);
  float feather = 0.22;
  float radial = 1.0 - smoothstep(radius - feather, radius + feather, dist);
  float globalFill = smoothstep(0.62, 1.0, uProgress);
  float mask = max(radial, globalFill) * smoothstep(0.0, 0.14, uProgress);
  float crestDist = (dist - radius) / 0.10;
  float crest = exp(-crestDist * crestDist)
    * (1.0 - smoothstep(0.75, 1.0, uProgress))
    * smoothstep(0.0, 0.15, uProgress);
  vec3 color = tex.rgb + vec3(1.0, 0.94, 0.82) * (crest * 0.32);
  gl_FragColor = vec4(color, tex.a * mask * uOpacity);
  #include <colorspace_fragment>
}
`;

// ── Internal rig types ──────────────────────────────────────────────────────

interface IncomingHighlightUniforms {
  [uniform: string]: THREE.IUniform;
  uMap: THREE.IUniform<THREE.Texture>;
  uOrigin: THREE.IUniform<THREE.Vector3>;
  uProgress: THREE.IUniform<number>;
  uOpacity: THREE.IUniform<number>;
}

interface DayEarthUniforms {
  [uniform: string]: THREE.IUniform;
  uDayMap: THREE.IUniform<THREE.Texture | null>;
  uLocalMap: THREE.IUniform<THREE.Texture>;
  uLocalBounds: THREE.IUniform<THREE.Vector4>;
  uDetailAmount: THREE.IUniform<number>;
  uLocalAmount: THREE.IUniform<number>;
  uDetailTexel: THREE.IUniform<THREE.Vector2>;
  uSunColor: THREE.IUniform<THREE.Color>;
  uSunIntensity: THREE.IUniform<number>;
  uAmbientColor: THREE.IUniform<THREE.Color>;
  uAmbientIntensity: THREE.IUniform<number>;
  uEmissive: THREE.IUniform<THREE.Color>;
  uEmissiveIntensity: THREE.IUniform<number>;
  uSunDirection: THREE.IUniform<THREE.Vector3>;
  uOceanDeep: THREE.IUniform<THREE.Color>;
  uOceanShallow: THREE.IUniform<THREE.Color>;
  uAtmosphereInner: THREE.IUniform<THREE.Color>;
  uRimIntensity: THREE.IUniform<number>;
}

interface NightEarthUniforms {
  [uniform: string]: THREE.IUniform;
  uNightMap: THREE.IUniform<THREE.Texture | null>;
  uLandMask: THREE.IUniform<THREE.Texture>;
  uLocalMap: THREE.IUniform<THREE.Texture>;
  uLocalBounds: THREE.IUniform<THREE.Vector4>;
  uDetailAmount: THREE.IUniform<number>;
  uLocalAmount: THREE.IUniform<number>;
  uDetailTexel: THREE.IUniform<THREE.Vector2>;
  uSunDirection: THREE.IUniform<THREE.Vector3>;
  uOceanDeep: THREE.IUniform<THREE.Color>;
  uOceanShallow: THREE.IUniform<THREE.Color>;
  uLandLow: THREE.IUniform<THREE.Color>;
  uLandHigh: THREE.IUniform<THREE.Color>;
  uCityColor: THREE.IUniform<THREE.Color>;
  uCityCore: THREE.IUniform<THREE.Color>;
  uRimColor: THREE.IUniform<THREE.Color>;
  uRimIntensity: THREE.IUniform<number>;
}

interface AtmosphereRig {
  nearMesh: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  hazeMesh: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  innerColor: THREE.Color;
  outerColor: THREE.Color;
  intensity: { value: number };
  hazeInnerColor: THREE.Color;
  hazeOuterColor: THREE.Color;
  hazeIntensity: { value: number };
}

interface SkyRig {
  dome: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  domeColorAttribute: THREE.BufferAttribute;
  domeFactors: Float32Array;
  domeColors: Float32Array;
  stars: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  starOpacity: { value: number };
  starTime: { value: number };
  starPixelRatio: { value: number };
}

interface ScaledTube {
  geometry: THREE.TubeGeometry;
}

interface LegRig {
  group: THREE.Group;
  tubes: ScaledTube[];
  arcFractions: number[];
}

interface PinRig {
  up: THREE.Vector3;
  sprite: THREE.Sprite;
  core: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
}

const FACE_Z = new THREE.Vector3(0, 0, 1);

function createPinGlowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    gradient.addColorStop(0, "rgba(255, 255, 255, 1)");
    gradient.addColorStop(0.18, "rgba(255, 255, 255, 0.95)");
    gradient.addColorStop(0.42, "rgba(255, 255, 255, 0.55)");
    gradient.addColorStop(0.75, "rgba(255, 255, 255, 0.14)");
    gradient.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

const VEHICLE_ICON_INK = "#06101f";
const VEHICLE_ICON_DETAIL = "#12203c";
const VEHICLE_ICON_WHITE = "#f8fafc";
const VEHICLE_ICON_HUB = "#cbd5e1";
const VEHICLE_ICON_OUTLINE = 18;

// Mirrors the airliner's white body over a dark underlay silhouette, but as a flat sprite.
function paintVehicleSilhouette(ctx: CanvasRenderingContext2D, tracePath: () => void): void {
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = VEHICLE_ICON_INK;
  ctx.lineWidth = VEHICLE_ICON_OUTLINE;
  tracePath();
  ctx.stroke();
  ctx.fillStyle = VEHICLE_ICON_INK;
  ctx.fill();
  tracePath();
  ctx.fillStyle = VEHICLE_ICON_WHITE;
  ctx.fill();
  ctx.restore();
}

function traceCarBody(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  ctx.moveTo(30, 158);
  ctx.lineTo(28, 138);
  ctx.quadraticCurveTo(28, 126, 44, 122);
  ctx.lineTo(66, 118);
  ctx.lineTo(84, 88);
  ctx.quadraticCurveTo(90, 78, 104, 78);
  ctx.lineTo(154, 78);
  ctx.quadraticCurveTo(168, 78, 176, 88);
  ctx.lineTo(198, 118);
  ctx.lineTo(220, 124);
  ctx.quadraticCurveTo(238, 128, 238, 144);
  ctx.lineTo(238, 154);
  ctx.quadraticCurveTo(238, 162, 230, 162);
  ctx.lineTo(38, 162);
  ctx.quadraticCurveTo(30, 162, 30, 158);
  ctx.closePath();
}

function drawCarIcon(ctx: CanvasRenderingContext2D): void {
  paintVehicleSilhouette(ctx, () => traceCarBody(ctx));

  for (const x of [74, 190]) {
    ctx.beginPath();
    ctx.arc(x, 166, 23, 0, Math.PI * 2);
    ctx.fillStyle = VEHICLE_ICON_INK;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, 166, 8.5, 0, Math.PI * 2);
    ctx.fillStyle = VEHICLE_ICON_HUB;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, 166, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = VEHICLE_ICON_INK;
    ctx.fill();
  }

  traceCarBody(ctx);
  ctx.fillStyle = VEHICLE_ICON_WHITE;
  ctx.fill();

  ctx.save();
  ctx.fillStyle = VEHICLE_ICON_DETAIL;
  ctx.strokeStyle = VEHICLE_ICON_DETAIL;
  ctx.lineJoin = "round";
  ctx.lineWidth = 4;

  ctx.beginPath();
  ctx.moveTo(89, 115);
  ctx.lineTo(102, 90);
  ctx.quadraticCurveTo(104, 87, 108, 87);
  ctx.lineTo(122, 87);
  ctx.lineTo(122, 115);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(132, 87);
  ctx.lineTo(153, 87);
  ctx.quadraticCurveTo(160, 87, 164, 94);
  ctx.lineTo(179, 115);
  ctx.lineTo(132, 115);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.globalAlpha = 0.35;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(128, 122);
  ctx.lineTo(128, 156);
  ctx.stroke();
  ctx.restore();
}

function traceTrainBody(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  ctx.moveTo(22, 160);
  ctx.lineTo(20, 108);
  ctx.quadraticCurveTo(20, 96, 36, 94);
  ctx.lineTo(166, 82);
  ctx.quadraticCurveTo(186, 80, 202, 92);
  ctx.lineTo(234, 126);
  ctx.quadraticCurveTo(244, 136, 242, 150);
  ctx.quadraticCurveTo(241, 160, 230, 160);
  ctx.lineTo(30, 160);
  ctx.quadraticCurveTo(22, 160, 22, 152);
  ctx.closePath();
}

function drawTrainIcon(ctx: CanvasRenderingContext2D): void {
  paintVehicleSilhouette(ctx, () => traceTrainBody(ctx));

  for (const x of [48, 146]) {
    roundedRectPath(ctx, x, 154, 66, 26, 9);
    ctx.fillStyle = VEHICLE_ICON_INK;
    ctx.fill();
    for (const hubX of [x + 18, x + 48]) {
      ctx.beginPath();
      ctx.arc(hubX, 168, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = VEHICLE_ICON_HUB;
      ctx.fill();
    }
  }

  traceTrainBody(ctx);
  ctx.fillStyle = VEHICLE_ICON_WHITE;
  ctx.fill();

  ctx.save();
  ctx.fillStyle = VEHICLE_ICON_DETAIL;
  ctx.strokeStyle = VEHICLE_ICON_DETAIL;
  ctx.lineJoin = "round";
  ctx.lineWidth = 4;

  for (const x of [42, 74, 106, 138]) {
    roundedRectPath(ctx, x, 104, 24, 20, 5);
    ctx.fill();
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.moveTo(182, 124);
  ctx.lineTo(202, 100);
  ctx.quadraticCurveTo(206, 96, 211, 101);
  ctx.lineTo(226, 124);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  roundedRectPath(ctx, 34, 138, 190, 8, 4);
  ctx.fill();
  ctx.restore();
}

function createVehicleIconTexture(transport: Exclude<StopTransport, "plane">): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, 256, 256);
    if (transport === "car") drawCarIcon(ctx);
    else drawTrainIcon(ctx);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// ── GlobeRenderer ───────────────────────────────────────────────────────────

export class GlobeRenderer {
  readonly canvas: HTMLCanvasElement;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private whenReadyPromise: Promise<void> | null = null;
  private readonly maxTextureSize: number;
  private readonly maxAnisotropy: number;
  private readonly selfManagedCanvas: boolean;
  private readonly previewSharpMaxEdge: number;
  private readonly onEarthStatus?: (status: EarthTextureStatus) => void;

  private cssWidth: number;
  private cssHeight: number;
  private pixelRatio: number;
  private disposed = false;
  private loadAbortController = new AbortController();
  private currentTheme: ThemeMode | null = null;
  private highlightKey: string | null = null;
  private lastHighlightTheme: ThemeMode | null = null;
  private lastPaintedIsos: string[] = [];
  private lastIncomingHighlightKey = "";

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];

  // Only one theme's Earth texture is kept alive on the GPU at a time.
  private activeEarthTexture: THREE.Texture | null = null;
  private activeEarthTheme: ThemeMode | null = null;
  private requestedEarthTheme: ThemeMode = "daylight";
  private earthLoadSeq = 0;
  private pendingEarthPromise: Promise<void> | null = null;
  private pendingEarthTheme: ThemeMode | null = null;
  private pendingSharpPromise: Promise<void> | null = null;
  private pendingSharpTheme: ThemeMode | null = null;
  private activeEarthQuality: "low" | "sharp" | null = null;
  private failedEarthTheme: ThemeMode | null = null;
  private failedSharpTheme: ThemeMode | null = null;
  private readonly preloadedEarthTextures = new Map<ThemeMode, THREE.Texture>();
  private hasRendered = false;
  private explicitAssetsRequested = false;

  // Earth + highlight
  private readonly highlightCanvas: HTMLCanvasElement;
  private readonly highlightTexture: THREE.CanvasTexture;
  private readonly dayMesh: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private readonly nightMesh: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private readonly dayUniforms: DayEarthUniforms;
  private readonly nightUniforms: NightEarthUniforms;
  private readonly sunDirection = new THREE.Vector3(0, 0, 1);
  private readonly highlightMesh: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  private readonly incomingHighlightCanvas: HTMLCanvasElement;
  private readonly incomingHighlightTexture: THREE.CanvasTexture;
  private readonly incomingHighlightUniforms: IncomingHighlightUniforms;
  private readonly incomingHighlightMesh: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private readonly atmosphere: AtmosphereRig;
  private readonly sky: SkyRig;
  private readonly ambientLight: THREE.AmbientLight;
  private readonly sunLight: THREE.DirectionalLight;

  // Flight arcs & pins
  private readonly legsRoot = new THREE.Group();
  private readonly pinsRoot = new THREE.Group();
  private readonly arcMaterialSets: ArcMaterialSet[];
  private readonly pinGlowTexture: THREE.CanvasTexture;
  private readonly pinMaterialSets: PinMaterialSet[];
  private readonly pinSphereGeometry: THREE.SphereGeometry;
  private readonly rippleGeometry: THREE.RingGeometry;
  private readonly rippleMaterials: [THREE.MeshBasicMaterial, THREE.MeshBasicMaterial];
  private readonly rippleMeshes: [
    THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>,
    THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>,
  ];
  private readonly vehicleIconTextures = new Map<string, THREE.CanvasTexture>();
  private readonly vehicleIconMaterials = new Map<string, THREE.SpriteMaterial>();
  private legs: LegRig[] = [];
  private pins: PinRig[] = [];
  private pinIndexByStopIndex: number[] = [];
  private pinSwatchByPinIndex: number[] = [];
  private stopsSignature = "";
  private arcTubeScale = 1;
  private readonly arcTubeScaleUniform = { value: 1 };

  // Airliner
  private readonly airliner: AirlinerGeometries;
  private readonly planeWhiteMaterial: THREE.MeshStandardMaterial;
  private readonly planeGreyMaterial: THREE.MeshStandardMaterial;
  private readonly planeDarkMaterial: THREE.MeshStandardMaterial;
  private readonly planeAccentMaterial: THREE.MeshStandardMaterial;
  private readonly planeUnderlayMaterial: THREE.MeshBasicMaterial;
  private readonly shadowMaterial: THREE.MeshBasicMaterial;
  private readonly planeGroup: THREE.Group;
  private readonly shadowGroup: THREE.Group;
  private readonly vehicleSprite: THREE.Sprite;

  // Reusable scratch objects
  private readonly tmpA = new THREE.Vector3();
  private readonly tmpB = new THREE.Vector3();
  private readonly tmpC = new THREE.Vector3();
  private readonly tmpD = new THREE.Vector3();
  private readonly tmpProjected = new THREE.Vector3();
  private readonly tmpMatrix = new THREE.Matrix4();
  private readonly tmpColor = new THREE.Color();
  private readonly tmpBottomColor = new THREE.Color();
  private readonly tmpTopColor = new THREE.Color();

  private readonly basisVecA = new THREE.Vector3();
  private readonly basisVecB = new THREE.Vector3();
  private readonly basisVecC = new THREE.Vector3();
  private readonly orientVecA = new THREE.Vector3();
  private readonly orientVecB = new THREE.Vector3();
  private readonly orientVecC = new THREE.Vector3();

  private localDetailCanvas: HTMLCanvasElement | null;
  private localDetailTexture: THREE.CanvasTexture;
  private readonly localDetailBounds = new THREE.Vector4(0, 0, 0, 0);
  private localDetailCenterLat = Number.NaN;
  private localDetailCenterLng = Number.NaN;
  private localDetailReady = false;
  private localDetailRequested = false;
  private localDetailHighlightKey = "";
  private lastCameraLat = Number.NaN;
  private lastCameraLng = Number.NaN;
  private lastCameraDistance = 2.5;
  private lastLocalAmount = 0;
  private lastVisitedIsoNumerics: readonly string[] = [];

  constructor(options: {
    canvas?: HTMLCanvasElement;
    width: number;
    height: number;
    pixelRatio?: number;
    onEarthStatus?: (status: EarthTextureStatus) => void;
  }) {
    const width = Math.max(1, Math.round(Number.isFinite(options.width) ? options.width : 1));
    const height = Math.max(1, Math.round(Number.isFinite(options.height) ? options.height : 1));
    this.cssWidth = width;
    this.cssHeight = height;

    const fallbackRatio =
      typeof window === "undefined" ? 1 : Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    const ratio =
      options.pixelRatio !== undefined && Number.isFinite(options.pixelRatio)
        ? options.pixelRatio
        : fallbackRatio;
    this.pixelRatio = clamp(ratio, 0.25, 4);
    this.selfManagedCanvas = options.canvas === undefined;
    this.onEarthStatus = options.onEarthStatus;

    this.canvas = options.canvas ?? document.createElement("canvas");
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(width, height, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = false;

    this.camera = new THREE.PerspectiveCamera(
      CAMERA_FOV_DEG,
      width / height,
      CAMERA_NEAR,
      CAMERA_FAR,
    );
    this.camera.position.set(0, 0, 2.75);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateMatrixWorld();

    const maxAnisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.maxAnisotropy = maxAnisotropy;
    const capabilityMaxTextureSize = this.renderer.capabilities.maxTextureSize;
    this.maxTextureSize =
      Number.isFinite(capabilityMaxTextureSize) && capabilityMaxTextureSize > 0
        ? Math.floor(capabilityMaxTextureSize)
        : 4096;

    const navigatorHints =
      typeof navigator === "undefined"
        ? undefined
        : (navigator as Navigator & {
            connection?: { saveData?: boolean };
            deviceMemory?: number;
          });
    const saveData = navigatorHints?.connection?.saveData === true;
    const lowMemory =
      typeof navigatorHints?.deviceMemory === "number" && navigatorHints.deviceMemory <= 2;
    // Safari does not expose deviceMemory, so treat phones/tablets as capped too.
    const mobileDevice = detectDeviceInfo().platform !== null;
    // Exports always load their sharp tier directly; previews stay at 2K when the
    // user saves data and cap at 4K on mobile or very low-memory devices.
    this.previewSharpMaxEdge =
      this.selfManagedCanvas || saveData
        ? 0
        : lowMemory || mobileDevice
          ? Math.min(this.maxTextureSize, 4096)
          : this.maxTextureSize;

    // Keep the detail texture tiny until a close-up actually needs the vector tile.
    this.localDetailCanvas = null;
    const placeholderCanvas = document.createElement("canvas");
    placeholderCanvas.width = 1;
    placeholderCanvas.height = 1;
    this.localDetailTexture = this.createLocalDetailTexture(placeholderCanvas);

    // Earth: one shared sphere, day + night materials toggled by theme.
    const earthGeometry = this.trackGeometry(
      new THREE.SphereGeometry(1, EARTH_SPHERE_WIDTH_SEGMENTS, EARTH_SPHERE_HEIGHT_SEGMENTS),
    );

    const dayUniforms: DayEarthUniforms = {
      uDayMap: { value: null },
      uLocalMap: { value: this.localDetailTexture },
      uLocalBounds: { value: this.localDetailBounds },
      uDetailAmount: { value: 0 },
      uLocalAmount: { value: 0 },
      uDetailTexel: { value: new THREE.Vector2(1 / 12288, 1 / 6144) },
      uSunColor: { value: new THREE.Color(0xfff6e8) },
      uSunIntensity: { value: 2.6 },
      uAmbientColor: { value: new THREE.Color(0xdbeafe) },
      uAmbientIntensity: { value: 1.45 },
      uEmissive: { value: new THREE.Color(0x0b1a2e) },
      uEmissiveIntensity: { value: 0.18 },
      uSunDirection: { value: this.sunDirection },
      uOceanDeep: { value: new THREE.Color(0x0a3560) },
      uOceanShallow: { value: new THREE.Color(0x1b70b4) },
      uAtmosphereInner: { value: new THREE.Color(0x5a8ec8) },
      uRimIntensity: { value: 0.12 },
    };
    this.dayUniforms = dayUniforms;
    const dayMaterial = this.trackMaterial(
      new THREE.ShaderMaterial({
        uniforms: dayUniforms,
        vertexShader: EARTH_VERTEX_SHADER,
        fragmentShader: DAY_EARTH_FRAGMENT_SHADER,
        toneMapped: false,
      }),
    );
    this.dayMesh = new THREE.Mesh(earthGeometry, dayMaterial);
    this.dayMesh.renderOrder = 0;

    const nightUniforms: NightEarthUniforms = {
      uNightMap: { value: null },
      uLandMask: { value: this.trackTexture(createLandMaskTexture()) },
      uLocalMap: { value: this.localDetailTexture },
      uLocalBounds: { value: this.localDetailBounds },
      uDetailAmount: { value: 0 },
      uLocalAmount: { value: 0 },
      uDetailTexel: { value: new THREE.Vector2(1 / 12288, 1 / 6144) },
      uSunDirection: { value: this.sunDirection },
      uOceanDeep: { value: new THREE.Color(0x061629) },
      uOceanShallow: { value: new THREE.Color(0x0a213b) },
      uLandLow: { value: new THREE.Color(0x162d47) },
      uLandHigh: { value: new THREE.Color(0x214062) },
      uCityColor: { value: new THREE.Color(0xffc46b) },
      uCityCore: { value: new THREE.Color(0xfff3d4) },
      uRimColor: { value: new THREE.Color(0x2a5282) },
      uRimIntensity: { value: 0.16 },
    };
    this.nightUniforms = nightUniforms;
    const nightMaterial = this.trackMaterial(
      new THREE.ShaderMaterial({
        uniforms: nightUniforms,
        vertexShader: EARTH_VERTEX_SHADER,
        fragmentShader: NIGHT_EARTH_FRAGMENT_SHADER,
        toneMapped: false,
      }),
    );
    this.nightMesh = new THREE.Mesh(earthGeometry, nightMaterial);
    this.nightMesh.renderOrder = 0;
    this.nightMesh.visible = false;

    this.scene.add(this.dayMesh, this.nightMesh);

    // Visited-country overlay sphere.
    this.highlightCanvas = document.createElement("canvas");
    const hdHighlight = width > HIGHLIGHT_PREVIEW_MAX_WIDTH;
    this.highlightCanvas.width = hdHighlight ? HIGHLIGHT_WIDTH : HIGHLIGHT_PREVIEW_WIDTH;
    this.highlightCanvas.height = hdHighlight ? HIGHLIGHT_HEIGHT : HIGHLIGHT_PREVIEW_HEIGHT;
    this.highlightTexture = this.trackTexture(new THREE.CanvasTexture(this.highlightCanvas));
    this.highlightTexture.colorSpace = THREE.SRGBColorSpace;
    this.highlightTexture.anisotropy = maxAnisotropy;
    const highlightMaterial = this.trackMaterial(
      new THREE.MeshBasicMaterial({
        map: this.highlightTexture,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        side: THREE.FrontSide,
      }),
    );
    this.highlightMesh = new THREE.Mesh(
      this.trackGeometry(
        new THREE.SphereGeometry(
          HIGHLIGHT_RADIUS,
          EARTH_SPHERE_WIDTH_SEGMENTS,
          EARTH_SPHERE_HEIGHT_SEGMENTS,
        ),
      ),
      highlightMaterial,
    );
    this.highlightMesh.renderOrder = 1;
    this.scene.add(this.highlightMesh);

    // Incoming-country overlay sphere for GPU radial illumination bloom.
    this.incomingHighlightCanvas = document.createElement("canvas");
    this.incomingHighlightCanvas.width = hdHighlight ? HIGHLIGHT_WIDTH : HIGHLIGHT_PREVIEW_WIDTH;
    this.incomingHighlightCanvas.height = hdHighlight ? HIGHLIGHT_HEIGHT : HIGHLIGHT_PREVIEW_HEIGHT;
    this.incomingHighlightTexture = this.trackTexture(
      new THREE.CanvasTexture(this.incomingHighlightCanvas),
    );
    this.incomingHighlightTexture.colorSpace = THREE.SRGBColorSpace;
    this.incomingHighlightTexture.anisotropy = maxAnisotropy;
    const incomingHighlightUniforms: IncomingHighlightUniforms = {
      uMap: { value: this.incomingHighlightTexture },
      uOrigin: { value: new THREE.Vector3(0, 1, 0) },
      uProgress: { value: 0 },
      uOpacity: { value: 1 },
    };
    this.incomingHighlightUniforms = incomingHighlightUniforms;
    const incomingHighlightMaterial = this.trackMaterial(
      new THREE.ShaderMaterial({
        uniforms: incomingHighlightUniforms,
        vertexShader: INCOMING_HIGHLIGHT_VERTEX_SHADER,
        fragmentShader: INCOMING_HIGHLIGHT_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        side: THREE.FrontSide,
      }),
    );
    this.incomingHighlightMesh = new THREE.Mesh(
      this.trackGeometry(
        new THREE.SphereGeometry(
          HIGHLIGHT_RADIUS + 0.0003,
          EARTH_SPHERE_WIDTH_SEGMENTS,
          EARTH_SPHERE_HEIGHT_SEGMENTS,
        ),
      ),
      incomingHighlightMaterial,
    );
    this.incomingHighlightMesh.renderOrder = 1;
    this.incomingHighlightMesh.visible = false;
    this.scene.add(this.incomingHighlightMesh);

    // Atmosphere shells.
    const atmosphereRange = Math.sqrt(1 - (1 / ATMOSPHERE_RADIUS) ** 2);
    const hazeRange = Math.sqrt(1 - (1 / HAZE_RADIUS) ** 2);
    const atmosphereInner = new THREE.Color();
    const atmosphereOuter = new THREE.Color();
    const atmosphereIntensity = { value: 1 };
    const hazeInner = new THREE.Color();
    const hazeOuter = new THREE.Color();
    const hazeIntensity = { value: 1 };

    const nearMaterial = this.trackMaterial(
      new THREE.ShaderMaterial({
        uniforms: {
          uInnerColor: { value: atmosphereInner },
          uOuterColor: { value: atmosphereOuter },
          uIntensity: atmosphereIntensity,
          uRange: { value: atmosphereRange },
          uPower: { value: 4.2 },
        },
        vertexShader: ATMOSPHERE_VERTEX_SHADER,
        fragmentShader: ATMOSPHERE_FRAGMENT_SHADER,
        side: THREE.BackSide,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    const hazeMaterial = this.trackMaterial(
      new THREE.ShaderMaterial({
        uniforms: {
          uInnerColor: { value: hazeInner },
          uOuterColor: { value: hazeOuter },
          uIntensity: hazeIntensity,
          uRange: { value: hazeRange },
          uPower: { value: 2.6 },
        },
        vertexShader: ATMOSPHERE_VERTEX_SHADER,
        fragmentShader: ATMOSPHERE_FRAGMENT_SHADER,
        side: THREE.BackSide,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );

    const nearAtmosphere = new THREE.Mesh(
      this.trackGeometry(new THREE.SphereGeometry(ATMOSPHERE_RADIUS, 72, 48)),
      nearMaterial,
    );
    nearAtmosphere.renderOrder = 3;
    const hazeAtmosphere = new THREE.Mesh(
      this.trackGeometry(new THREE.SphereGeometry(HAZE_RADIUS, 48, 32)),
      hazeMaterial,
    );
    hazeAtmosphere.renderOrder = 4;
    this.scene.add(nearAtmosphere, hazeAtmosphere);

    this.atmosphere = {
      nearMesh: nearAtmosphere,
      hazeMesh: hazeAtmosphere,
      innerColor: atmosphereInner,
      outerColor: atmosphereOuter,
      intensity: atmosphereIntensity,
      hazeInnerColor: hazeInner,
      hazeOuterColor: hazeOuter,
      hazeIntensity,
    };

    // Background gradient dome + starfield.
    this.sky = this.buildSky();

    // Lights. The sun follows the camera every frame so the viewed side is always lit.
    this.ambientLight = new THREE.AmbientLight(0xffffff, 1);
    this.sunLight = new THREE.DirectionalLight(0xffffff, 2);
    this.scene.add(this.ambientLight, this.sunLight, this.sunLight.target);

    // Arc radius is scaled in the vertex shader so zooming never rewrites tube buffers.
    const scaleArcTube = <T extends THREE.MeshBasicMaterial>(material: T, radius: number): T => {
      material.onBeforeCompile = (shader) => {
        shader.uniforms.uArcTubeScale = this.arcTubeScaleUniform;
        shader.uniforms.uArcTubeRadius = { value: radius };
        shader.vertexShader = shader.vertexShader
          .replace(
            "#include <common>",
            "#include <common>\nuniform float uArcTubeScale;\nuniform float uArcTubeRadius;",
          )
          .replace(
            "#include <begin_vertex>",
            "#include <begin_vertex>\ntransformed += normal * (uArcTubeRadius * (uArcTubeScale - 1.0));",
          );
      };
      material.customProgramCacheKey = () => "flyby-arc-tube-scale";
      return material;
    };
    // Flight arcs: one pre-allocated material set per palette colour.
    this.arcMaterialSets = LEG_ARC_PALETTE.map((swatch) => ({
      core: scaleArcTube(
        this.trackMaterial(new THREE.MeshBasicMaterial({ color: swatch.core, toneMapped: false })),
        ARC_CORE_RADIUS,
      ),
      glow: scaleArcTube(
        this.trackMaterial(
          new THREE.MeshBasicMaterial({
            color: swatch.glow,
            transparent: true,
            opacity: 0.72,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            toneMapped: false,
          }),
        ),
        ARC_GLOW_RADIUS,
      ),
      halo: scaleArcTube(
        this.trackMaterial(
          new THREE.MeshBasicMaterial({
            color: swatch.halo,
            transparent: true,
            opacity: 0.24,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            toneMapped: false,
          }),
        ),
        ARC_HALO_RADIUS,
      ),
    }));
    this.scene.add(this.legsRoot);

    // Stop pins + ripples: one pre-allocated material set per palette colour.
    this.pinGlowTexture = this.trackTexture(createPinGlowTexture());
    this.pinMaterialSets = LEG_ARC_PALETTE.map((swatch) => ({
      glowVisited: this.trackMaterial(
        new THREE.SpriteMaterial({
          map: this.pinGlowTexture,
          color: swatch.halo,
          transparent: true,
          opacity: 0.82,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        }),
      ),
      glowActive: this.trackMaterial(
        new THREE.SpriteMaterial({
          map: this.pinGlowTexture,
          color: swatch.glow,
          transparent: true,
          opacity: 1,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        }),
      ),
      coreVisited: this.trackMaterial(
        new THREE.MeshBasicMaterial({ color: swatch.halo, toneMapped: false }),
      ),
      coreActive: this.trackMaterial(
        new THREE.MeshBasicMaterial({ color: swatch.core, toneMapped: false }),
      ),
    }));
    this.pinSphereGeometry = this.trackGeometry(new THREE.SphereGeometry(0.0044, 14, 10));
    this.scene.add(this.pinsRoot);

    this.rippleGeometry = this.trackGeometry(new THREE.RingGeometry(0.86, 1, 56));
    const rippleMaterialA = this.trackMaterial(
      new THREE.MeshBasicMaterial({
        color: 0xf8b878,
        transparent: true,
        opacity: 0.7,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
    );
    const rippleMaterialB = this.trackMaterial(
      new THREE.MeshBasicMaterial({
        color: 0xf8b878,
        transparent: true,
        opacity: 0.7,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
    );
    const rippleA = new THREE.Mesh(this.rippleGeometry, rippleMaterialA);
    const rippleB = new THREE.Mesh(this.rippleGeometry, rippleMaterialB);
    rippleA.renderOrder = 7;
    rippleB.renderOrder = 7;
    rippleA.visible = false;
    rippleB.visible = false;
    this.rippleMaterials = [rippleMaterialA, rippleMaterialB];
    this.rippleMeshes = [rippleA, rippleB];
    this.scene.add(rippleA, rippleB);

    // Airliner + its surface shadow.
    this.airliner = buildAirlinerGeometries();
    for (const geometry of this.airliner.all) this.trackGeometry(geometry);

    this.planeWhiteMaterial = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        roughness: 0.34,
        metalness: 0.08,
        emissive: 0xdfe9f5,
        emissiveIntensity: 0.24,
      }),
    );
    this.planeGreyMaterial = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xcbd5e1,
        roughness: 0.4,
        metalness: 0.2,
        emissive: 0xb9c7da,
        emissiveIntensity: 0.2,
      }),
    );
    this.planeDarkMaterial = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x0f1c33,
        roughness: 0.18,
        metalness: 0.55,
        emissive: 0x102544,
        emissiveIntensity: 0.65,
      }),
    );
    this.planeAccentMaterial = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        roughness: 0.35,
        metalness: 0.1,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.8,
      }),
    );
    // Opaque silhouette layer sits just beneath and around the white plane so
    // it stays legible over bright snow/clouds and glowing country fills.
    this.planeUnderlayMaterial = this.trackMaterial(
      new THREE.MeshBasicMaterial({
        color: 0x06101f,
        toneMapped: false,
      }),
    );
    this.shadowMaterial = this.trackMaterial(
      new THREE.MeshBasicMaterial({
        color: 0x020617,
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
    );

    this.planeGroup = this.buildAirlinerModel("plane");
    this.planeGroup.visible = false;
    const underlayGroup = this.buildAirlinerModel("underlay");
    underlayGroup.scale.setScalar(1.075);
    underlayGroup.position.y = -0.055;
    this.planeGroup.add(underlayGroup);

    this.shadowGroup = this.buildAirlinerModel("shadow");
    this.shadowGroup.visible = false;
    this.shadowGroup.traverse((node) => {
      node.renderOrder = 2;
    });
    this.scene.add(this.planeGroup, this.shadowGroup);

    this.vehicleSprite = new THREE.Sprite(this.getVehicleIconMaterial("car"));
    this.vehicleSprite.visible = false;
    this.vehicleSprite.renderOrder = 9;
    this.scene.add(this.vehicleSprite);

    this.applyTheme("daylight", false);
  }

  // ── Public API ────────────────────────────────────────────────────────────

  whenReady(theme?: ThemeMode): Promise<void> {
    if (theme !== undefined) return this.loadAssets(theme);
    if (!this.whenReadyPromise) {
      const ready = this.loadInitialAssets();
      this.whenReadyPromise = !this.selfManagedCanvas
        ? ready
        : ready.then(async () => {
            if (this.disposed || this.explicitAssetsRequested) return;
            const activeTheme = this.activeEarthTheme;
            if (!activeTheme) return;
            const otherTheme: ThemeMode = activeTheme === "daylight" ? "night" : "daylight";
            if (
              this.activeEarthTheme === otherTheme ||
              this.preloadedEarthTextures.has(otherTheme) ||
              this.pendingEarthTheme === otherTheme ||
              this.pendingSharpTheme === otherTheme
            ) {
              return;
            }
            // Offline exporters construct a self-managed renderer and only reveal
            // the requested theme on their first frame. Preload the other theme's
            // source without binding/uploading it so that frame is never untextured.
            const source = this.earthSharpSource(otherTheme);
            if (!source) return;
            const texture = await this.loadImageTexture(source.url, THREE.SRGBColorSpace, source);
            if (!texture) return;
            if (
              this.disposed ||
              this.activeEarthTheme === otherTheme ||
              this.preloadedEarthTextures.has(otherTheme)
            ) {
              texture.dispose();
              return;
            }
            this.preloadedEarthTextures.set(otherTheme, texture);
          });
    }
    return this.whenReadyPromise;
  }

  loadAssets(initialTheme?: ThemeMode): Promise<void> {
    this.explicitAssetsRequested = true;
    this.failedEarthTheme = null;
    this.failedSharpTheme = null;
    if (this.disposed) return Promise.resolve();
    const theme = initialTheme ?? this.currentTheme ?? "daylight";
    if (theme !== this.currentTheme) this.applyTheme(theme);
    const tasks: Promise<unknown>[] = [this.waitForEarthTheme(theme)];
    // Exports need the full close-up vector tile before capturing; previews load
    // it lazily once the camera actually approaches a close-up.
    if (this.selfManagedCanvas) tasks.push(loadLocalDetailPolygons());
    return Promise.all(tasks).then(() => {
      if (this.disposed) return;
      const activeTheme = this.requestedEarthTheme;
      if (!this.activeEarthTexture || this.activeEarthTheme !== activeTheme) {
        throw new Error(
          this.selfManagedCanvas
            ? "Could not load the Earth imagery for this export. Check your connection and try again."
            : "Could not load the Earth imagery. Check your connection and try again.",
        );
      }
      this.releasePreloadedExcept(activeTheme);
    });
  }

  private async waitForEarthTheme(initialTheme: ThemeMode): Promise<void> {
    let theme = initialTheme;
    for (;;) {
      await this.requestEarthTexture(theme);
      if (this.disposed) return;
      if (this.activeEarthTexture && this.activeEarthTheme === theme) return;
      if (this.failedEarthTheme === theme) return;
      const latestTheme = this.requestedEarthTheme;
      if (latestTheme === theme) return;
      // The user switched themes while the preview was still loading; follow the
      // latest theme rather than failing the initial ready promise.
      theme = latestTheme;
    }
  }

  setTheme(theme: ThemeMode): Promise<void> {
    this.failedEarthTheme = null;
    this.applyTheme(theme);
    return this.requestEarthTexture(theme);
  }

  resize(width: number, height: number, pixelRatio?: number): void {
    if (this.disposed) return;
    const nextWidth = Math.max(1, Math.round(Number.isFinite(width) ? width : this.cssWidth));
    const nextHeight = Math.max(1, Math.round(Number.isFinite(height) ? height : this.cssHeight));
    this.cssWidth = nextWidth;
    this.cssHeight = nextHeight;

    if (pixelRatio !== undefined && Number.isFinite(pixelRatio) && pixelRatio > 0) {
      this.pixelRatio = clamp(pixelRatio, 0.25, 4);
      this.renderer.setPixelRatio(this.pixelRatio);
    }
    this.sky.starPixelRatio.value = this.pixelRatio;
    this.renderer.setSize(nextWidth, nextHeight, false);
    this.camera.aspect = nextWidth / nextHeight;
    this.camera.updateProjectionMatrix();
  }

  render(params: { stops: TripStop[]; frame: TimelineFrameState; theme: ThemeMode }): void {
    if (this.disposed) return;
    const { stops, frame, theme } = params;

    this.applyTheme(theme);
    this.releasePreloadedExcept(theme);
    this.updateHighlight(
      frame.visitedIsoNumerics,
      frame.incomingIsoNumeric,
      frame.incomingHighlightAlpha,
      frame.incomingHighlightOrigin,
      theme,
    );
    this.rebuildStops(stops);
    this.updateCamera(frame);
    this.updateEarthDetail(frame);
    this.updateSky(frame);
    this.updateLegs(frame);
    this.updatePins(frame, stops);
    this.updatePlane(frame, stops);

    this.renderer.render(this.scene, this.camera);
    this.hasRendered = true;
  }

  projectToScreen(lat: number, lng: number, altitude = 0.004): ProjectedPoint {
    const safeAltitude = Number.isFinite(altitude) ? altitude : 0.004;
    const radius = 1 + safeAltitude;
    const [x, y, z] = latLngToVec3(lat, lng, radius);

    this.camera.updateMatrixWorld();
    this.camera.matrixWorldInverse.copy(this.camera.matrixWorld).invert();

    const projected = this.tmpProjected.set(x, y, z).project(this.camera);
    const screenX = (projected.x * 0.5 + 0.5) * this.cssWidth;
    const screenY = (-projected.y * 0.5 + 0.5) * this.cssHeight;

    const cameraDistance = this.camera.position.length();
    let visible: boolean;
    if (cameraDistance <= radius + 1e-6) {
      visible = true;
    } else {
      const camX = this.camera.position.x / cameraDistance;
      const camY = this.camera.position.y / cameraDistance;
      const camZ = this.camera.position.z / cameraDistance;
      const dot = (x * camX + y * camY + z * camZ) / radius;
      visible = dot > radius / cameraDistance && projected.z < 1;
    }

    return { x: screenX, y: screenY, visible };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.loadAbortController.abort();

    this.earthLoadSeq += 1;
    this.pendingEarthPromise = null;
    this.pendingEarthTheme = null;
    this.pendingSharpPromise = null;
    this.pendingSharpTheme = null;
    this.activeEarthQuality = null;
    this.failedEarthTheme = null;
    this.failedSharpTheme = null;
    this.whenReadyPromise = null;

    if (this.activeEarthTexture) {
      this.dayUniforms.uDayMap.value = null;
      this.nightUniforms.uNightMap.value = null;
      this.activeEarthTexture.dispose();
      this.activeEarthTexture = null;
      this.activeEarthTheme = null;
    }
    for (const texture of this.preloadedEarthTextures.values()) texture.dispose();
    this.preloadedEarthTextures.clear();

    this.clearLegs();
    this.pins = [];
    this.pinIndexByStopIndex = [];
    this.pinSwatchByPinIndex = [];
    this.vehicleIconTextures.clear();
    this.vehicleIconMaterials.clear();
    this.scene.clear();

    for (const geometry of this.ownedGeometries) geometry.dispose();
    for (const material of this.ownedMaterials) material.dispose();
    for (const texture of this.ownedTextures) texture.dispose();
    this.ownedGeometries.length = 0;
    this.ownedMaterials.length = 0;
    this.ownedTextures.length = 0;

    this.renderer.dispose();
    // Explicitly drop the context so mobile browsers reclaim the GPU backing
    // store before another renderer (e.g. export) allocates its textures.
    this.renderer.forceContextLoss();
  }

  // ── Setup helpers ─────────────────────────────────────────────────────────

  private loadInitialAssets(): Promise<void> {
    const tasks: Promise<unknown>[] = [this.requestEarthTexture(this.currentTheme ?? "daylight")];
    // Exports need the full close-up vector tile before capturing; previews load
    // it lazily once the camera actually approaches a close-up.
    if (this.selfManagedCanvas) tasks.push(loadLocalDetailPolygons());
    return Promise.all(tasks).then(() => undefined);
  }

  private async loadImageTexture(
    url: string,
    colorSpace: THREE.ColorSpace,
    source?: { width: number; height: number },
  ): Promise<THREE.Texture | null> {
    const signal = this.loadAbortController.signal;
    for (let attempt = 1; attempt <= EARTH_TEXTURE_LOAD_ATTEMPTS; attempt += 1) {
      if (this.disposed || signal.aborted) return null;
      try {
        return await this.loadImageTextureOnce(url, colorSpace, source, signal);
      } catch (error: unknown) {
        if (this.disposed || signal.aborted) return null;
        if (attempt === EARTH_TEXTURE_LOAD_ATTEMPTS) {
          console.warn(`Flyby: could not load texture ${url}.`, error);
          return null;
        }
        await this.waitForRetry(EARTH_TEXTURE_RETRY_DELAY_MS * attempt, signal);
      }
    }
    return null;
  }

  private waitForRetry(ms: number, signal: AbortSignal): Promise<void> {
    if (signal.aborted) return Promise.resolve();
    return new Promise((resolve) => {
      let timer: ReturnType<typeof setTimeout>;
      const finish = (): void => {
        clearTimeout(timer);
        signal.removeEventListener("abort", finish);
        resolve();
      };
      timer = setTimeout(finish, ms);
      signal.addEventListener("abort", finish, { once: true });
    });
  }

  private async loadImageTextureOnce(
    url: string,
    colorSpace: THREE.ColorSpace,
    source: { width: number; height: number } | undefined,
    signal: AbortSignal,
  ): Promise<THREE.Texture | null> {
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    if (this.disposed || signal.aborted) return null;
    const blob = await response.blob();
    if (this.disposed || signal.aborted) return null;
    let texture: THREE.Texture | null = null;
    if (typeof createImageBitmap === "function") {
      try {
        const bitmap = await this.decodeImageBitmap(blob, source);
        if (this.disposed || signal.aborted) {
          bitmap.close();
          return null;
        }
        texture = new THREE.Texture(bitmap);
        texture.addEventListener("dispose", () => bitmap.close());
      } catch {
        // Engines without imageOrientation support fall back to an image element.
      }
    }
    if (!texture) {
      const image = await this.loadImageElement(blob);
      if (this.disposed || signal.aborted) return null;
      const clampedCanvas = this.clampImageToMaxTextureSize(image);
      texture = clampedCanvas ? new THREE.CanvasTexture(clampedCanvas) : new THREE.Texture(image);
    }
    if (this.disposed || signal.aborted) {
      texture.dispose();
      return null;
    }
    texture.colorSpace = colorSpace;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = this.maxAnisotropy;
    texture.needsUpdate = true;
    return texture;
  }

  private async decodeImageBitmap(
    blob: Blob,
    source?: { width: number; height: number },
  ): Promise<ImageBitmap> {
    if (source && (source.width > this.maxTextureSize || source.height > this.maxTextureSize)) {
      const scale = Math.min(
        this.maxTextureSize / source.width,
        this.maxTextureSize / source.height,
      );
      try {
        return await createImageBitmap(blob, {
          resizeWidth: Math.max(1, Math.floor(source.width * scale)),
          resizeHeight: Math.max(1, Math.floor(source.height * scale)),
          resizeQuality: "high",
          // Three.js skips UNPACK_FLIP_Y_WEBGL for ImageBitmap sources, so bake
          // the vertical flip expected by the globe/equirectangular textures here.
          imageOrientation: "flipY",
        });
      } catch {
        // Older engines reject resize options; decode fully and clamp via canvas below.
      }
    }
    const bitmap = await createImageBitmap(blob, { imageOrientation: "flipY" });
    if (bitmap.width <= this.maxTextureSize && bitmap.height <= this.maxTextureSize) {
      return bitmap;
    }
    const scale = Math.min(this.maxTextureSize / bitmap.width, this.maxTextureSize / bitmap.height);
    const width = Math.max(1, Math.floor(bitmap.width * scale));
    const height = Math.max(1, Math.floor(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return bitmap;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    return createImageBitmap(canvas);
  }

  private loadImageElement(blob: Blob): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const image = new Image();
      image.decoding = "async";
      image.onload = () => {
        URL.revokeObjectURL(url);
        resolve(image);
      };
      image.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("Image decode failed"));
      };
      image.src = url;
    });
  }

  private clampImageToMaxTextureSize(image: HTMLImageElement): HTMLCanvasElement | null {
    const sourceWidth = image.naturalWidth || image.width;
    const sourceHeight = image.naturalHeight || image.height;
    const maxSize = this.maxTextureSize;
    if (sourceWidth <= 0 || sourceHeight <= 0) return null;
    if (sourceWidth <= maxSize && sourceHeight <= maxSize) return null;

    const scale = Math.min(maxSize / sourceWidth, maxSize / sourceHeight);
    const width = Math.max(1, Math.floor(sourceWidth * scale));
    const height = Math.max(1, Math.floor(sourceHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, 0, 0, width, height);
    return canvas;
  }

  private earthSharpSource(theme: ThemeMode): EarthTextureSource | null {
    const set = EARTH_THEME_TEXTURES[theme];
    if (this.selfManagedCanvas) {
      return (
        set.exportSharp.find(
          (source) => Math.max(source.width, source.height) <= this.maxTextureSize,
        ) ?? null
      );
    }
    if (this.previewSharpMaxEdge <= 0) return null;
    return (
      set.previewSharp.find(
        (source) => Math.max(source.width, source.height) <= this.previewSharpMaxEdge,
      ) ?? null
    );
  }

  private requestEarthTexture(theme: ThemeMode): Promise<void> {
    this.requestedEarthTheme = theme;
    if (this.failedEarthTheme === theme) return Promise.resolve();
    if (this.failedEarthTheme !== null && this.failedEarthTheme !== theme) {
      this.failedEarthTheme = null;
    }
    if (this.failedSharpTheme !== null && this.failedSharpTheme !== theme) {
      this.failedSharpTheme = null;
    }

    const preloaded = this.preloadedEarthTextures.get(theme);
    if (preloaded) {
      this.preloadedEarthTextures.delete(theme);
      this.cancelPendingEarthLoad();
      if (this.disposed) {
        preloaded.dispose();
        return Promise.resolve();
      }
      this.activateEarthTexture(theme, preloaded, "sharp");
      this.notifyEarthStatus(theme);
      return Promise.resolve();
    }

    const sharpSource = this.earthSharpSource(theme);

    if (this.activeEarthTexture && this.activeEarthTheme === theme) {
      if (
        this.selfManagedCanvas ||
        !sharpSource ||
        this.activeEarthQuality === "sharp" ||
        this.failedSharpTheme === theme
      ) {
        this.syncEarthMeshVisibility();
        return Promise.resolve();
      }
      if (this.pendingSharpPromise && this.pendingSharpTheme === theme) {
        this.syncEarthMeshVisibility();
        return Promise.resolve();
      }
      this.cancelPendingEarthLoad();
      this.startSharpUpgrade(theme, sharpSource);
      this.syncEarthMeshVisibility();
      return Promise.resolve();
    }

    if (this.pendingEarthPromise && this.pendingEarthTheme === theme) {
      return this.pendingEarthPromise;
    }

    this.cancelPendingEarthLoad();
    if (this.selfManagedCanvas) {
      const source = sharpSource ?? EARTH_THEME_TEXTURES[theme].low;
      return this.startThemeLoad(theme, source, sharpSource ? "sharp" : "low", null);
    }
    return this.startThemeLoad(theme, EARTH_THEME_TEXTURES[theme].low, "low", sharpSource);
  }

  private startThemeLoad(
    theme: ThemeMode,
    source: EarthTextureSource,
    quality: "low" | "sharp",
    sharpSource: EarthTextureSource | null,
  ): Promise<void> {
    const seq = this.earthLoadSeq;
    const promise = this.loadImageTexture(source.url, THREE.SRGBColorSpace, source)
      .then((texture) => {
        if (!texture) {
          if (!this.disposed && seq === this.earthLoadSeq && this.requestedEarthTheme === theme) {
            this.failedEarthTheme = theme;
            this.notifyEarthStatus(theme);
          }
          return;
        }
        if (this.disposed || seq !== this.earthLoadSeq || this.requestedEarthTheme !== theme) {
          texture.dispose();
          return;
        }
        this.failedEarthTheme = null;
        this.activateEarthTexture(theme, texture, quality);
        if (quality === "low" && sharpSource) {
          this.startSharpUpgrade(theme, sharpSource, seq);
        } else {
          this.notifyEarthStatus(theme);
        }
      })
      .finally(() => {
        if (seq === this.earthLoadSeq && this.pendingEarthTheme === theme) {
          this.pendingEarthPromise = null;
          this.pendingEarthTheme = null;
        }
      });
    this.pendingEarthPromise = promise;
    this.pendingEarthTheme = theme;
    return promise;
  }

  private startSharpUpgrade(
    theme: ThemeMode,
    source: EarthTextureSource,
    seq = this.earthLoadSeq,
  ): void {
    const promise = this.loadImageTexture(source.url, THREE.SRGBColorSpace, source)
      .then((texture) => {
        if (!texture) {
          if (!this.disposed && seq === this.earthLoadSeq && this.requestedEarthTheme === theme) {
            this.failedSharpTheme = theme;
          }
          return;
        }
        if (this.disposed || seq !== this.earthLoadSeq || this.requestedEarthTheme !== theme) {
          texture.dispose();
          return;
        }
        if (this.activeEarthTheme !== theme) {
          texture.dispose();
          return;
        }
        this.activateEarthTexture(theme, texture, "sharp");
      })
      .finally(() => {
        if (seq === this.earthLoadSeq && this.pendingSharpTheme === theme) {
          this.pendingSharpPromise = null;
          this.pendingSharpTheme = null;
          this.notifyEarthStatus(theme);
        }
      });
    this.pendingSharpPromise = promise;
    this.pendingSharpTheme = theme;
    this.notifyEarthStatus(theme);
  }

  private cancelPendingEarthLoad(): void {
    this.earthLoadSeq += 1;
    if (!this.disposed) {
      this.loadAbortController.abort();
      this.loadAbortController = new AbortController();
    }
    this.pendingEarthPromise = null;
    this.pendingEarthTheme = null;
    this.pendingSharpPromise = null;
    this.pendingSharpTheme = null;
  }

  private notifyEarthStatus(theme: ThemeMode = this.requestedEarthTheme): void {
    if (!this.onEarthStatus) return;
    const quality: EarthTextureQuality =
      this.activeEarthTexture && this.activeEarthTheme === theme && this.activeEarthQuality
        ? this.activeEarthQuality
        : "loading";
    this.onEarthStatus({ quality, pendingSharp: this.pendingSharpTheme === theme });
  }

  private activateEarthTexture(
    theme: ThemeMode,
    texture: THREE.Texture,
    quality: "low" | "sharp",
  ): void {
    const previous = this.activeEarthTexture;
    this.activeEarthTexture = texture;
    this.activeEarthTheme = theme;
    this.activeEarthQuality = quality;
    this.dayUniforms.uDayMap.value = texture;
    this.nightUniforms.uNightMap.value = texture;
    const image = texture.image as
      | { naturalWidth?: number; naturalHeight?: number; width?: number; height?: number }
      | undefined;
    const width = image?.naturalWidth ?? image?.width ?? 0;
    const height = image?.naturalHeight ?? image?.height ?? 0;
    if (width > 0 && height > 0) {
      this.dayUniforms.uDetailTexel.value.set(1 / width, 1 / height);
      this.nightUniforms.uDetailTexel.value.set(1 / width, 1 / height);
    }
    if (previous && previous !== texture) previous.dispose();
    this.syncEarthMeshVisibility();
    this.refreshAfterTextureChange();
  }

  private releasePreloadedExcept(theme?: ThemeMode): void {
    for (const [key, texture] of this.preloadedEarthTextures) {
      if (key === theme) continue;
      this.preloadedEarthTextures.delete(key);
      texture.dispose();
    }
  }

  private syncEarthMeshVisibility(): void {
    const displayedTheme = this.activeEarthTexture ? this.activeEarthTheme : this.currentTheme;
    this.dayMesh.visible = displayedTheme === "daylight";
    this.nightMesh.visible = displayedTheme === "night";
  }

  private refreshAfterTextureChange(): void {
    if (this.disposed || !this.hasRendered) return;
    this.renderer.render(this.scene, this.camera);
  }

  private trackGeometry<T extends THREE.BufferGeometry>(geometry: T): T {
    this.ownedGeometries.push(geometry);
    return geometry;
  }

  private trackMaterial<T extends THREE.Material>(material: T): T {
    this.ownedMaterials.push(material);
    return material;
  }

  private trackTexture<T extends THREE.Texture>(texture: T): T {
    this.ownedTextures.push(texture);
    return texture;
  }

  private getVehicleIconMaterial(transport: Exclude<StopTransport, "plane">): THREE.SpriteMaterial {
    const existing = this.vehicleIconMaterials.get(transport);
    if (existing) return existing;

    let texture = this.vehicleIconTextures.get(transport);
    if (!texture) {
      texture = this.trackTexture(createVehicleIconTexture(transport));
      texture.anisotropy = this.maxAnisotropy;
      this.vehicleIconTextures.set(transport, texture);
    }

    const material = this.trackMaterial(
      new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.vehicleIconMaterials.set(transport, material);
    return material;
  }

  private buildSky(): SkyRig {
    const domeGeometry = this.trackGeometry(new THREE.SphereGeometry(120, 32, 20));
    const position = domeGeometry.getAttribute("position");
    const factors = new Float32Array(position.count);
    const colors = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
      factors[i] = smoothstep(-0.55, 0.7, position.getY(i) / 120);
    }
    const domeColorAttribute = new THREE.BufferAttribute(colors, 3);
    domeGeometry.setAttribute("color", domeColorAttribute);
    const domeMaterial = this.trackMaterial(
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        side: THREE.BackSide,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        fog: false,
      }),
    );
    const dome = new THREE.Mesh(domeGeometry, domeMaterial);
    dome.renderOrder = -20;
    dome.frustumCulled = false;
    this.scene.add(dome);

    // Deterministic starfield: dense faint dust + a few brighter beacons.
    const random = mulberry32(0x5eed1e);
    const starCount = 560;
    const positions = new Float32Array(starCount * 3);
    const starColors = new Float32Array(starCount * 3);
    const sizes = new Float32Array(starCount);
    const phases = new Float32Array(starCount);

    for (let i = 0; i < starCount; i++) {
      const z = random() * 2 - 1;
      const angle = random() * Math.PI * 2;
      const radial = Math.sqrt(Math.max(0, 1 - z * z));
      const radius = 30 + random() * 26;
      positions[i * 3] = Math.cos(angle) * radial * radius;
      positions[i * 3 + 1] = z * radius;
      positions[i * 3 + 2] = Math.sin(angle) * radial * radius;

      const tone = random();
      const brightness = 0.55 + random() * 0.45;
      if (tone < 0.18) {
        starColors[i * 3] = brightness;
        starColors[i * 3 + 1] = brightness * 0.86;
        starColors[i * 3 + 2] = brightness * 0.68;
      } else if (tone < 0.52) {
        starColors[i * 3] = brightness * 0.74;
        starColors[i * 3 + 1] = brightness * 0.86;
        starColors[i * 3 + 2] = brightness;
      } else {
        starColors[i * 3] = brightness * 0.94;
        starColors[i * 3 + 1] = brightness * 0.96;
        starColors[i * 3 + 2] = brightness;
      }

      const beacon = random() > 0.9;
      sizes[i] = beacon ? 1.8 + random() * 0.9 : 0.8 + random() * 0.8;
      phases[i] = random();
    }

    const starGeometry = this.trackGeometry(new THREE.BufferGeometry());
    starGeometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    starGeometry.setAttribute("aColor", new THREE.BufferAttribute(starColors, 3));
    starGeometry.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    starGeometry.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));

    const starOpacity = { value: 0.9 };
    const starTime = { value: 0 };
    const starPixelRatio = { value: this.pixelRatio };
    const starMaterial = this.trackMaterial(
      new THREE.ShaderMaterial({
        uniforms: {
          uPixelRatio: starPixelRatio,
          uTime: starTime,
          uOpacity: starOpacity,
        },
        vertexShader: STAR_VERTEX_SHADER,
        fragmentShader: STAR_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
      }),
    );
    const stars = new THREE.Points(starGeometry, starMaterial);
    stars.renderOrder = -10;
    stars.frustumCulled = false;
    this.scene.add(stars);

    return {
      dome,
      domeColorAttribute,
      domeFactors: factors,
      domeColors: colors,
      stars,
      starOpacity,
      starTime,
      starPixelRatio,
    };
  }

  private buildAirlinerModel(mode: "plane" | "underlay" | "shadow"): THREE.Group {
    const group = new THREE.Group();
    const isShadow = mode === "shadow";
    const isUnderlay = mode === "underlay";
    const white = isShadow
      ? this.shadowMaterial
      : isUnderlay
        ? this.planeUnderlayMaterial
        : this.planeWhiteMaterial;
    const grey = isShadow
      ? this.shadowMaterial
      : isUnderlay
        ? this.planeUnderlayMaterial
        : this.planeGreyMaterial;
    const dark = isShadow
      ? this.shadowMaterial
      : isUnderlay
        ? this.planeUnderlayMaterial
        : this.planeDarkMaterial;
    const accent = isShadow
      ? this.shadowMaterial
      : isUnderlay
        ? this.planeUnderlayMaterial
        : this.planeAccentMaterial;
    const geos = this.airliner;

    const add = (
      geometry: THREE.BufferGeometry,
      material: THREE.Material,
      x: number,
      y: number,
      z: number,
      rotationX = 0,
      rotationY = 0,
      rotationZ = 0,
      scaleX = 1,
    ): THREE.Mesh => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.rotation.set(rotationX, rotationY, rotationZ);
      mesh.scale.set(scaleX, 1, 1);
      group.add(mesh);
      return mesh;
    };

    // Fuselage + cockpit visor.
    add(geos.fuselage, white, 0, 0, 0);
    add(geos.cockpit, dark, 0, 0.06, 0.406);

    // Swept wings (left = +X, right = mirrored -X) + winglets.
    add(geos.wing, white, 0, 0.014, 0);
    add(geos.wing, white, 0, 0.014, 0, 0, 0, 0, -1);
    add(geos.winglet, white, 0.556, 0.052, -0.118, 0, 0, -0.32);
    add(geos.winglet, white, -0.556, 0.052, -0.118, 0, 0, 0.32);

    // Tail fin + amber cap.
    add(geos.fin, white, 0, 0, 0);
    add(geos.accent, accent, 0, 0.252, -0.388);

    // Horizontal stabilizers.
    add(geos.stabilizer, white, 0, 0.03, 0);
    add(geos.stabilizer, white, 0, 0.03, 0, 0, 0, 0, -1);

    // Twin underwing engines.
    for (const side of [-1, 1]) {
      add(geos.nacelle, grey, side * 0.185, -0.066, 0.035);
      add(geos.intake, dark, side * 0.185, -0.066, 0.1006);
      add(geos.pylon, grey, side * 0.185, -0.024, 0.02);
    }

    return group;
  }

  // ── Per-frame updates ─────────────────────────────────────────────────────

  private applyTheme(theme: ThemeMode, triggerTextureLoad = true): void {
    if (this.currentTheme === theme) {
      if (triggerTextureLoad) void this.requestEarthTexture(theme);
      return;
    }
    this.currentTheme = theme;
    const palette = THEME_PALETTES[theme];

    this.renderer.setClearColor(palette.background, 1);
    this.renderer.toneMappingExposure = palette.exposure;
    this.syncEarthMeshVisibility();

    const domeBottom = this.tmpBottomColor.setHex(palette.domeBottom);
    const domeTop = this.tmpTopColor.setHex(palette.domeTop);
    for (let i = 0; i < this.sky.domeFactors.length; i++) {
      const factor = this.sky.domeFactors[i] ?? 0;
      this.tmpColor.lerpColors(domeBottom, domeTop, factor);
      this.sky.domeColors[i * 3] = this.tmpColor.r;
      this.sky.domeColors[i * 3 + 1] = this.tmpColor.g;
      this.sky.domeColors[i * 3 + 2] = this.tmpColor.b;
    }
    this.sky.domeColorAttribute.needsUpdate = true;
    this.sky.starOpacity.value = palette.starOpacity;

    this.atmosphere.innerColor.setHex(palette.atmosphereInner);
    this.atmosphere.outerColor.setHex(palette.atmosphereOuter);
    this.atmosphere.intensity.value = palette.atmosphereIntensity;
    this.atmosphere.hazeInnerColor.setHex(palette.hazeInner);
    this.atmosphere.hazeOuterColor.setHex(palette.hazeOuter);
    this.atmosphere.hazeIntensity.value = palette.hazeIntensity;

    this.ambientLight.color.setHex(palette.ambientColor);
    this.ambientLight.intensity = palette.ambientIntensity;
    this.sunLight.color.setHex(palette.sunColor);
    this.sunLight.intensity = palette.sunIntensity;
    this.dayUniforms.uSunColor.value.setHex(palette.sunColor);
    this.dayUniforms.uSunIntensity.value = palette.sunIntensity;
    this.dayUniforms.uAmbientColor.value.setHex(palette.ambientColor);
    this.dayUniforms.uAmbientIntensity.value = palette.ambientIntensity;
    this.dayUniforms.uEmissive.value.setHex(palette.earthEmissive);
    this.dayUniforms.uEmissiveIntensity.value = palette.earthEmissiveIntensity;
    this.dayUniforms.uAtmosphereInner.value.setHex(palette.atmosphereInner);

    for (const materials of this.arcMaterialSets) {
      materials.glow.opacity = palette.arcGlowOpacity;
      materials.halo.opacity = palette.arcHaloOpacity;
    }

    for (const set of this.pinMaterialSets) {
      set.glowVisited.opacity = palette.pinGlowVisitedOpacity;
      set.glowActive.opacity = palette.pinGlowActiveOpacity;
    }

    this.planeWhiteMaterial.emissiveIntensity = palette.planeWhiteEmissive;
    this.planeGreyMaterial.emissiveIntensity = palette.planeGreyEmissive;
    this.planeAccentMaterial.emissiveIntensity = palette.planeAccentEmissive;
    this.shadowMaterial.opacity = palette.shadowOpacity;

    if (triggerTextureLoad) void this.requestEarthTexture(theme);
  }

  private updateHighlight(
    visitedIsoNumerics: readonly string[],
    incomingIsoNumeric: string | null,
    incomingHighlightAlpha: number,
    incomingHighlightOrigin: { lat: number; lng: number } | null,
    theme: ThemeMode,
  ): void {
    const key = `${visitedIsoNumerics.join(",")}:${theme}`;
    if (key !== this.highlightKey) {
      this.highlightKey = key;

      const previous = this.lastPaintedIsos;
      let addedIsos: readonly string[] | null = null;
      if (theme === this.lastHighlightTheme && visitedIsoNumerics.length > previous.length) {
        let sharesPrefix = true;
        for (let i = 0; i < previous.length; i++) {
          if (visitedIsoNumerics[i] !== previous[i]) {
            sharesPrefix = false;
            break;
          }
        }
        if (sharesPrefix) addedIsos = visitedIsoNumerics.slice(previous.length);
      }

      if (addedIsos) {
        const ctx = this.highlightCanvas.getContext("2d");
        if (ctx) paintCountryHighlights(ctx, this.highlightCanvas, addedIsos, theme);
      } else {
        drawCountryHighlight(this.highlightCanvas, visitedIsoNumerics, theme);
      }

      this.lastHighlightTheme = theme;
      this.lastPaintedIsos = [...visitedIsoNumerics];
      this.highlightTexture.needsUpdate = true;
    }

    if (incomingIsoNumeric) {
      const incomingKey = `${incomingIsoNumeric}:${theme}`;
      if (incomingKey !== this.lastIncomingHighlightKey) {
        drawCountryHighlight(this.incomingHighlightCanvas, [incomingIsoNumeric], theme);
        this.incomingHighlightTexture.needsUpdate = true;
        this.lastIncomingHighlightKey = incomingKey;
      }
      const alpha = clamp(incomingHighlightAlpha, 0, 1);
      if (incomingHighlightOrigin) {
        const [ox, oy, oz] = latLngToVec3(
          incomingHighlightOrigin.lat,
          incomingHighlightOrigin.lng,
          1,
        );
        this.incomingHighlightUniforms.uOrigin.value.set(ox, oy, oz);
      }
      this.incomingHighlightUniforms.uProgress.value = alpha;
      this.incomingHighlightMesh.visible = alpha > 0.001;
    } else {
      this.incomingHighlightUniforms.uProgress.value = 0;
      this.incomingHighlightMesh.visible = false;
    }
  }

  private computeSurfaceBasis(
    lat: number,
    lng: number,
    outUp: THREE.Vector3,
    outNorth: THREE.Vector3,
    outEast: THREE.Vector3,
  ): void {
    const [x, y, z] = latLngToVec3(lat, lng, 1);
    outUp.set(x, y, z).normalize();

    const phi = (90 - lat) * DEG2RAD;
    const theta = (lng + 180) * DEG2RAD;
    const sinPhi = Math.sin(phi);
    outNorth
      .set(Math.cos(phi) * Math.cos(theta), Math.sin(phi), -Math.cos(phi) * Math.sin(theta))
      .normalize();
    if (Math.abs(sinPhi) > 1e-4) {
      outEast.set(sinPhi * Math.sin(theta), 0, sinPhi * Math.cos(theta)).normalize();
    } else {
      outEast.set(Math.sin(theta), 0, Math.cos(theta)).normalize();
    }
  }

  private updateEarthDetail(frame: TimelineFrameState): void {
    const distance = Math.max(1.02, frame.cameraDistance);
    const detail = 1 - smoothstep(SHORT_LEG_CAMERA_DISTANCE, STOP_CAMERA_DISTANCE, distance);
    const localAmount = 1 - smoothstep(LOCAL_DETAIL_FADE_START, LOCAL_DETAIL_FADE_END, distance);
    this.lastCameraLat = frame.cameraLat;
    this.lastCameraLng = frame.cameraLng;
    this.lastCameraDistance = distance;
    this.lastLocalAmount = localAmount;
    this.lastVisitedIsoNumerics = frame.visitedIsoNumerics;
    this.updateLocalDetailTile(
      frame.cameraLat,
      frame.cameraLng,
      distance,
      localAmount,
      frame.visitedIsoNumerics,
    );
    this.dayUniforms.uDetailAmount.value = detail;
    this.nightUniforms.uDetailAmount.value = detail;
    this.dayUniforms.uLocalAmount.value = localAmount;
    this.nightUniforms.uLocalAmount.value = localAmount;
    // The coarse highlight canvases fade out during close-ups; the local
    // vector tile paints visited-country tint crisply in its blue channel.
    const highlightFade = 1 - detail;
    this.highlightMesh.material.opacity = highlightFade;
    this.highlightMesh.visible = highlightFade > 0.001;
    this.incomingHighlightUniforms.uOpacity.value = highlightFade;
    if (highlightFade <= 0.001) this.incomingHighlightMesh.visible = false;
  }

  private createLocalDetailTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
    const texture = this.trackTexture(new THREE.CanvasTexture(canvas));
    texture.colorSpace = THREE.NoColorSpace;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;
    texture.anisotropy = this.maxAnisotropy;
    return texture;
  }

  private updateLocalDetailTile(
    cameraLat: number,
    cameraLng: number,
    cameraDistance: number,
    localAmount: number,
    visitedIsoNumerics: readonly string[],
  ): void {
    if (localAmount <= 0.02) return;
    if (!Number.isFinite(cameraLat) || !Number.isFinite(cameraLng)) return;
    const highlightedIsos = new Set<string>();
    for (const isoNumeric of visitedIsoNumerics) {
      const key = normalizeIsoNumeric(isoNumeric);
      if (key) highlightedIsos.add(key);
    }
    const highlightKey = [...highlightedIsos].sort().join(",");
    if (highlightKey !== this.localDetailHighlightKey) {
      this.localDetailHighlightKey = highlightKey;
      this.localDetailReady = false;
    }
    if (!getLocalDetailPolygons()) this.requestLocalDetail();
    if (Math.abs(cameraLat) > 76) {
      this.localDetailBounds.set(0, 0, 0, 0);
      this.localDetailReady = false;
      return;
    }
    const centerLng = ((((cameraLng + 180) % 360) + 360) % 360) - 180;
    if (
      centerLng - LOCAL_DETAIL_HALF_SPAN_DEG < -180 ||
      centerLng + LOCAL_DETAIL_HALF_SPAN_DEG > 180
    ) {
      this.localDetailBounds.set(0, 0, 0, 0);
      this.localDetailReady = false;
      return;
    }
    const lngDelta = Math.abs(((centerLng - this.localDetailCenterLng + 540) % 360) - 180);
    const latDelta = Math.abs(cameraLat - this.localDetailCenterLat);
    const zoomFactor = Math.max(1, (cameraDistance - 1) / (SHORT_LEG_CAMERA_DISTANCE - 1));
    const halfViewLng = (0.971 * zoomFactor) / Math.max(0.25, Math.cos(cameraLat * DEG2RAD));
    const halfViewLat = 1.726 * zoomFactor;
    const recenterThreshold = clamp(
      LOCAL_DETAIL_HALF_SPAN_DEG - Math.max(halfViewLng, halfViewLat) - 0.25,
      0.15,
      2.5,
    );
    if (this.localDetailReady && latDelta < recenterThreshold && lngDelta < recenterThreshold) {
      return;
    }
    let canvas = this.localDetailCanvas;
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.width = LOCAL_DETAIL_CANVAS_SIZE;
      canvas.height = LOCAL_DETAIL_CANVAS_SIZE;
      this.localDetailCanvas = canvas;
      const previous = this.localDetailTexture;
      const texture = this.createLocalDetailTexture(canvas);
      this.localDetailTexture = texture;
      this.dayUniforms.uLocalMap.value = texture;
      this.nightUniforms.uLocalMap.value = texture;
      previous.dispose();
    }
    if (!drawLocalDetailCanvas(canvas, centerLng, cameraLat, highlightedIsos)) {
      this.localDetailBounds.set(0, 0, 0, 0);
      this.localDetailReady = false;
      return;
    }
    this.localDetailCenterLat = cameraLat;
    this.localDetailCenterLng = centerLng;
    this.localDetailReady = true;
    this.localDetailTexture.needsUpdate = true;
    this.localDetailBounds.set(
      centerLng - LOCAL_DETAIL_HALF_SPAN_DEG,
      cameraLat - LOCAL_DETAIL_HALF_SPAN_DEG,
      LOCAL_DETAIL_SPAN_DEG,
      LOCAL_DETAIL_SPAN_DEG,
    );
  }

  private requestLocalDetail(): void {
    if (this.localDetailRequested) return;
    this.localDetailRequested = true;
    void loadLocalDetailPolygons().then(() => {
      if (this.disposed) return;
      this.localDetailCenterLat = Number.NaN;
      this.localDetailCenterLng = Number.NaN;
      this.localDetailReady = false;
      this.updateLocalDetailTile(
        this.lastCameraLat,
        this.lastCameraLng,
        this.lastCameraDistance,
        this.lastLocalAmount,
        this.lastVisitedIsoNumerics,
      );
      this.refreshAfterTextureChange();
    });
  }

  private updateCamera(frame: TimelineFrameState): void {
    const distance = Math.max(1.02, frame.cameraDistance);
    const [x, y, z] = latLngToVec3(frame.cameraLat, frame.cameraLng, distance);
    this.camera.position.set(x, y, z);

    this.computeSurfaceBasis(
      frame.cameraLat,
      frame.cameraLng,
      this.basisVecA,
      this.basisVecB,
      this.basisVecC,
    );
    const polarBlend = smoothstep(76, 89, Math.abs(frame.cameraLat));
    this.camera.up.set(0, 1, 0).lerp(this.basisVecB, polarBlend).normalize();
    this.camera.lookAt(0, 0, 0);
    this.camera.updateMatrixWorld();

    // Slight upper-left sun offset while staying on the camera's side of Earth.
    const elements = this.camera.matrixWorld.elements;
    this.tmpA.set(elements[0] ?? 1, elements[1] ?? 0, elements[2] ?? 0);
    this.tmpB.set(elements[4] ?? 0, elements[5] ?? 1, elements[6] ?? 0);
    this.sunLight.position
      .copy(this.camera.position)
      .addScaledVector(this.tmpA, -0.45)
      .addScaledVector(this.tmpB, 0.38);
    this.sunLight.target.position.set(0, 0, 0);
    this.sunLight.target.updateMatrixWorld();
    this.sunDirection.copy(this.sunLight.position).normalize();
  }

  private updateSky(frame: TimelineFrameState): void {
    this.sky.starTime.value = frame.timeSec;
    this.sky.stars.rotation.y = frame.timeSec * 0.004;
  }

  private clearLegs(): void {
    for (const leg of this.legs) {
      for (const tube of leg.tubes) tube.geometry.dispose();
    }
    this.legs = [];
    this.legsRoot.clear();
    this.arcTubeScale = 1;
    this.arcTubeScaleUniform.value = 1;
  }

  private createScaledTube(
    curve: THREE.CatmullRomCurve3,
    radius: number,
    radialSegments: number,
  ): ScaledTube {
    const geometry = new THREE.TubeGeometry(
      curve,
      ARC_TUBULAR_SEGMENTS,
      radius,
      radialSegments,
      false,
    );
    // Keep full-radius bounds so frustum culling stays valid after shader shrinking.
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    return { geometry };
  }

  private applyArcTubeScale(scale: number): void {
    this.arcTubeScale = scale;
    this.arcTubeScaleUniform.value = scale;
  }

  private rebuildStops(stops: TripStop[]): void {
    const signature = stops.map((stop) => `${stop.id}@${stop.lat},${stop.lng}`).join("|");
    if (signature === this.stopsSignature) return;
    this.stopsSignature = signature;

    // ── Flight arcs ──
    this.clearLegs();
    for (let i = 0; i < stops.length - 1; i++) {
      const from = stops[i];
      const to = stops[i + 1];
      if (!from || !to) continue;

      const distanceKm = haversineDistanceKm(from, to);
      if (peakCameraDistanceForLeg(distanceKm) < LOCAL_DETAIL_FADE_END) {
        void loadLocalDetailPolygons();
      }
      if (distanceKm < 0.5) {
        // Coincident stops would give Catmull-Rom zero-length tangents (NaN tube).
        const emptyGroup = new THREE.Group();
        emptyGroup.visible = false;
        this.legsRoot.add(emptyGroup);
        this.legs.push({ group: emptyGroup, tubes: [], arcFractions: [0, 1] });
        continue;
      }

      const peakAltitude = peakAltitudeForLeg(distanceKm);
      const points: THREE.Vector3[] = [];
      for (let sample = 0; sample <= ARC_SAMPLES; sample++) {
        points.push(
          sampleArcPoint(from, to, peakAltitude, sample / ARC_SAMPLES, new THREE.Vector3()),
        );
      }
      const curve = new THREE.CatmullRomCurve3(points, false, "centripetal", 0.5);
      const coreTube = this.createScaledTube(curve, ARC_CORE_RADIUS, 10);
      const glowTube = this.createScaledTube(curve, ARC_GLOW_RADIUS, 8);
      const haloTube = this.createScaledTube(curve, ARC_HALO_RADIUS, 8);
      const arcMaterials = this.arcMaterialSets[i % this.arcMaterialSets.length]!;
      const group = new THREE.Group();
      const coreMesh = new THREE.Mesh(coreTube.geometry, arcMaterials.core);
      const haloMesh = new THREE.Mesh(haloTube.geometry, arcMaterials.halo);
      const glowMesh = new THREE.Mesh(glowTube.geometry, arcMaterials.glow);
      haloMesh.renderOrder = 5;
      glowMesh.renderOrder = 6;
      group.add(coreMesh, haloMesh, glowMesh);
      group.visible = false;
      this.legsRoot.add(group);

      this.legs.push({
        group,
        tubes: [coreTube, glowTube, haloTube],
        arcFractions: buildArcFractions(from, to, peakAltitude),
      });
    }

    // ── Stop pins ──
    this.pinsRoot.clear();
    this.pins = [];
    this.pinIndexByStopIndex = [];
    this.pinSwatchByPinIndex = [];
    const pinIndexByCoordinate = new Map<string, number>();
    for (let i = 0; i < stops.length; i++) {
      const stop = stops[i];
      if (!stop) {
        this.pinIndexByStopIndex.push(-1);
        continue;
      }
      // Round-trip routes revisit home as a separate stop; share one pin there
      // so repeated home waypoints do not stack overlapping glows.
      const coordinateKey = `${stop.lat},${stop.lng}`;
      const existingPinIndex = pinIndexByCoordinate.get(coordinateKey);
      if (existingPinIndex !== undefined) {
        this.pinIndexByStopIndex.push(existingPinIndex);
        continue;
      }
      const pinIndex = this.pins.length;
      const swatchIndex = stopSwatchIndex(i);
      pinIndexByCoordinate.set(coordinateKey, pinIndex);
      this.pinIndexByStopIndex.push(pinIndex);
      this.pinSwatchByPinIndex.push(swatchIndex);
      const pinMaterials = this.pinMaterialSets[swatchIndex]!;
      const [ux, uy, uz] = latLngToVec3(stop.lat, stop.lng, 1);
      const up = new THREE.Vector3(ux, uy, uz).normalize();

      const sprite = new THREE.Sprite(pinMaterials.glowVisited);
      sprite.position.copy(up).multiplyScalar(PIN_SPRITE_RADIUS);
      sprite.renderOrder = 7;
      sprite.visible = false;

      const core = new THREE.Mesh(this.pinSphereGeometry, pinMaterials.coreVisited);
      core.position.copy(up).multiplyScalar(PIN_CORE_RADIUS);
      core.visible = false;

      this.pinsRoot.add(sprite, core);
      this.pins.push({ up, sprite, core });
    }
  }

  private updateLegs(frame: TimelineFrameState): void {
    // All arcs share one thickness driven by the current camera distance so
    // previous long-haul legs shrink with the active leg in close-up flight.
    this.applyArcTubeScale(arcTubeScaleForCameraDistance(frame.cameraDistance));

    for (let i = 0; i < this.legs.length; i++) {
      const leg = this.legs[i];
      if (!leg) continue;
      if (leg.tubes.length === 0) {
        leg.group.visible = false;
        continue;
      }

      const completed = i < frame.completedLegs;
      const active = !completed && i === frame.legIndex;
      // Each tube has its own index count (different radial segment counts), so
      // progress must be scaled per geometry or the glow layers overshoot the tip.
      const segmentFraction = active
        ? Math.floor(
            ARC_TUBULAR_SEGMENTS * arcFractionAt(leg.arcFractions, frame.legTravelProgress),
          ) / ARC_TUBULAR_SEGMENTS
        : 1;

      if (completed || (active && segmentFraction > 0)) {
        leg.group.visible = true;
        for (const tube of leg.tubes) {
          const geometry = tube.geometry;
          const total = geometry.index ? geometry.index.count : 0;
          geometry.setDrawRange(0, Math.floor(total * segmentFraction));
        }
      } else {
        leg.group.visible = false;
      }
    }
  }

  private updatePins(frame: TimelineFrameState, stops: TripStop[]): void {
    const activeIndex = frame.activeStopIndex;
    const isStopPhase = frame.phase === "stop";

    // While parked, the vehicle itself marks the active stop; a beacon there
    // would sit between the camera and wash the vehicle out.
    const hideActivePin = isStopPhase && frame.planePosition !== null;
    const activePinIndex = activeIndex >= 0 ? (this.pinIndexByStopIndex[activeIndex] ?? -1) : -1;
    const visitedPins = new Set<number>();
    if (activeIndex >= 0) {
      for (let i = 0; i <= activeIndex && i < this.pinIndexByStopIndex.length; i++) {
        const pinIndex = this.pinIndexByStopIndex[i];
        if (pinIndex !== undefined && pinIndex >= 0) visitedPins.add(pinIndex);
      }
    }
    // Keep pins visually constant whenever the camera comes inside the stop
    // distance, including held close-ups between consecutive short stops.
    const pinDepthComp = clamp((frame.cameraDistance - 1) / STOP_DEPTH, PIN_DEPTH_SCALE_MIN, 1);
    // Pins float above the surface at orbital zoom, but their elevation would
    // cause strong parallax against the route endpoints in close-ups.
    const pinCloseLift =
      1 - smoothstep(SHORT_LEG_CAMERA_DISTANCE, STOP_CAMERA_DISTANCE, frame.cameraDistance);
    const pinCoreRadius = PIN_CORE_RADIUS + (1 + ARC_BASE_LIFT - PIN_CORE_RADIUS) * pinCloseLift;
    const pinSpriteRadius =
      PIN_SPRITE_RADIUS + (1 + ARC_BASE_LIFT - PIN_SPRITE_RADIUS) * pinCloseLift;

    for (let i = 0; i < this.pins.length; i++) {
      const pin = this.pins[i];
      if (!pin) continue;
      const isActive = i === activePinIndex;
      const visible = visitedPins.has(i) && !(isActive && hideActivePin);
      pin.sprite.visible = visible;
      pin.core.visible = visible;
      if (!visible) continue;

      const swatchIndex = this.pinSwatchByPinIndex[i] ?? 0;
      const pinMaterials = this.pinMaterialSets[swatchIndex]!;
      pin.sprite.material = isActive ? pinMaterials.glowActive : pinMaterials.glowVisited;
      pin.core.material = isActive ? pinMaterials.coreActive : pinMaterials.coreVisited;
      pin.sprite.position.copy(pin.up).multiplyScalar(pinSpriteRadius);
      pin.core.position.copy(pin.up).multiplyScalar(pinCoreRadius);

      const pulse = isActive ? 1 + 0.1 * Math.sin(frame.pauseProgress * Math.PI * 4) : 1;
      const baseScale = isActive ? 0.046 : 0.034;
      pin.sprite.scale.setScalar(baseScale * pulse * pinDepthComp);
      pin.core.scale.setScalar(pinDepthComp);
    }

    const activeStop = activeIndex >= 0 ? stops[activeIndex] : undefined;
    const showRipples = isStopPhase && activeStop !== undefined;
    const activeSwatch =
      activePinIndex >= 0
        ? LEG_ARC_PALETTE[this.pinSwatchByPinIndex[activePinIndex] ?? 0]
        : undefined;
    for (let k = 0; k < 2; k++) {
      const mesh = this.rippleMeshes[k];
      const material = this.rippleMaterials[k];
      if (!mesh || !material) continue;
      if (!showRipples || !activeStop || !activeSwatch) {
        mesh.visible = false;
        continue;
      }
      material.color.setHex(activeSwatch.halo);
      const rippleRadius = RIPPLE_RADIUS + (1 + ARC_BASE_LIFT - RIPPLE_RADIUS) * pinCloseLift;
      const [x, y, z] = latLngToVec3(activeStop.lat, activeStop.lng, rippleRadius);
      this.tmpA.set(x, y, z);
      this.tmpB.copy(this.tmpA).normalize();
      mesh.position.copy(this.tmpA);
      mesh.quaternion.setFromUnitVectors(FACE_Z, this.tmpB);

      const cycle = (((frame.pauseProgress * 2 + k * 0.5) % 1) + 1) % 1;
      const scale = 0.016 + cycle * 0.052;
      mesh.scale.setScalar(scale * pinDepthComp);
      material.opacity = (1 - cycle) * (1 - cycle) * 0.62;
      mesh.visible = true;
    }
  }

  private orientGroup(group: THREE.Object3D, up: THREE.Vector3, tangent: THREE.Vector3): void {
    const xAxis = this.orientVecA.crossVectors(up, tangent);
    if (xAxis.lengthSq() < 1e-12) {
      xAxis.set(1, 0, 0);
    } else {
      xAxis.normalize();
    }
    const zAxis = this.orientVecB.copy(tangent).addScaledVector(xAxis, -tangent.dot(xAxis));
    if (zAxis.lengthSq() < 1e-12) {
      zAxis.copy(tangent);
    }
    zAxis.normalize();
    const yAxis = this.orientVecC.crossVectors(zAxis, xAxis).normalize();
    this.tmpMatrix.makeBasis(xAxis, yAxis, zAxis);
    group.quaternion.setFromRotationMatrix(this.tmpMatrix);
  }

  private updatePlane(frame: TimelineFrameState, stops: TripStop[]): void {
    const planePosition = frame.planePosition;
    if (!planePosition) {
      this.planeGroup.visible = false;
      this.shadowGroup.visible = false;
      this.vehicleSprite.visible = false;
      return;
    }

    const activeIndex = frame.activeStopIndex;
    const activeStop = activeIndex >= 0 ? stops[activeIndex] : undefined;
    const transport = activeStop ? stopTransport(activeStop) : "plane";

    const up = this.tmpA;
    const north = this.tmpB;
    const east = this.tmpC;
    this.computeSurfaceBasis(planePosition.lat, planePosition.lng, up, north, east);

    const planeAltitude = Math.max(0, planePosition.altitude);
    const apparentDepth = Math.max(VEHICLE_DEPTH_FLOOR, frame.cameraDistance - (1 + planeAltitude));
    const from = frame.legIndex >= 0 ? stops[frame.legIndex] : undefined;
    const to = frame.legIndex >= 0 ? stops[frame.legIndex + 1] : undefined;
    const arcCoreRadius = ARC_CORE_RADIUS * this.arcTubeScale;

    if (transport !== "plane") {
      this.planeGroup.visible = false;
      this.shadowGroup.visible = false;
      this.vehicleSprite.material = this.getVehicleIconMaterial(transport);
      const baseScale = clamp(
        VEHICLE_ICON_APPARENT_SCALE * apparentDepth,
        VEHICLE_ICON_MIN_SCALE,
        VEHICLE_ICON_MAX_SCALE,
      );
      const pulse =
        frame.phase === "stop" ? 1 + 0.08 * Math.sin(frame.pauseProgress * Math.PI * 4) : 1;
      this.vehicleSprite.visible = true;
      this.vehicleSprite.scale.setScalar(baseScale * pulse);
      this.vehicleSprite.position
        .copy(up)
        .multiplyScalar(
          1 +
            planeAltitude +
            ARC_BASE_LIFT +
            arcCoreRadius +
            baseScale * pulse * VEHICLE_ICON_ANCHOR_OFFSET,
        );
      return;
    }

    this.vehicleSprite.visible = false;

    const bearing = frame.planeBearingRad;
    const flatForward = this.tmpD
      .copy(north)
      .multiplyScalar(Math.cos(bearing))
      .addScaledVector(east, Math.sin(bearing))
      .normalize();

    let forward = flatForward;
    if (frame.phase === "flight" && from && to) {
      const peakAltitude = peakAltitudeForLeg(haversineDistanceKm(from, to));
      const travel = clamp(frame.legTravelProgress, 0, 1);
      const epsilon = 0.003;
      const start = Math.max(0, travel - epsilon);
      const end = Math.min(1, travel + epsilon);
      const tangentA = this.basisVecA;
      const tangentB = this.basisVecB;
      sampleArcPoint(from, to, peakAltitude, start, tangentA);
      sampleArcPoint(from, to, peakAltitude, end, tangentB);
      tangentB.sub(tangentA);
      if (tangentB.lengthSq() > 1e-14) {
        forward = this.basisVecC.copy(tangentB).normalize();
      }
    }

    const scale = clamp(PLANE_APPARENT_SCALE * apparentDepth, PLANE_MIN_SCALE, 0.11);

    this.planeGroup.visible = true;
    this.planeGroup.scale.setScalar(scale);
    this.planeGroup.position
      .copy(up)
      .multiplyScalar(1 + planeAltitude + ARC_BASE_LIFT + arcCoreRadius + 0.102 * scale);
    this.orientGroup(this.planeGroup, up, forward);

    this.shadowGroup.visible = true;
    this.shadowGroup.scale.setScalar(scale * 0.98);
    this.shadowGroup.position.copy(up).multiplyScalar(SHADOW_RADIUS);
    this.orientGroup(this.shadowGroup, up, flatForward);
  }
}
