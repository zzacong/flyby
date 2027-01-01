import * as THREE from "three";
import { feature } from "topojson-client";
import worldCountries from "world-atlas/countries-50m.json";
import type { ThemeMode, TimelineFrameState, TripStop } from "../types";
import { haversineDistanceKm, latLngToVec3, slerpLatLng } from "./timeline";

export interface ProjectedPoint {
  x: number;
  y: number;
  visible: boolean;
}

// ── Constants ───────────────────────────────────────────────────────────────

const DEG2RAD = Math.PI / 180;
const CAMERA_FOV_DEG = 74;
const CAMERA_NEAR = 0.05;
const CAMERA_FAR = 300;

const HIGHLIGHT_RADIUS = 1.0018;
const ATMOSPHERE_RADIUS = 1.07;
const HAZE_RADIUS = 1.16;
const SHADOW_RADIUS = 1.0032;
const RIPPLE_RADIUS = 1.0105;
const PIN_SPRITE_RADIUS = 1.011;
const PIN_CORE_RADIUS = 1.01;

const ARC_BASE_LIFT = 0.0015;
const ARC_CORE_RADIUS = 0.0022;
const ARC_GLOW_RADIUS = 0.0048;
const ARC_HALO_RADIUS = 0.0098;
const ARC_SAMPLES = 80;
const ARC_TUBULAR_SEGMENTS = 140;
const ARC_LENGTH_SAMPLES = 160;

// Mirrors timeline.ts so the tube passes exactly through the plane's altitude.
const LEG_ALTITUDE_BASE = 0.04;
const LEG_ALTITUDE_EXTRA = 0.11;
const LEG_ALTITUDE_REFERENCE_KM = 12_000;

// World-length per unit of camera distance, tuned for ~73px at 1080×1920.
const PLANE_APPARENT_SCALE = 0.053;

const HIGHLIGHT_WIDTH = 4096;
const HIGHLIGHT_HEIGHT = 2048;

const TEXTURE_URLS = {
  day: "/textures/earth-day.jpg",
  night: "/textures/earth-night.jpg",
  topology: "/textures/earth-topology.png",
} as const;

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

function legPeakAltitude(distanceKm: number): number {
  const scaled = Math.sqrt(clamp(distanceKm / LEG_ALTITUDE_REFERENCE_KM, 0, 1));
  return LEG_ALTITUDE_BASE + LEG_ALTITUDE_EXTRA * scaled;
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

let countryLookup: Map<string, CountryFeature> | null = null;

function normalizeIsoNumeric(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const raw = typeof value === "number" ? String(Math.trunc(value)) : value.trim();
  if (!/^\d{1,3}$/.test(raw)) return null;
  return raw.padStart(3, "0");
}

function getCountryFeature(isoNumeric: string): CountryFeature | undefined {
  if (!countryLookup) {
    const map = new Map<string, CountryFeature>();
    try {
      const topology = worldCountries as unknown as TopologyArgument;
      const countries = topology.objects.countries as TopologyObjectArgument;
      const collection = feature(topology, countries) as unknown as CountryFeatureCollection;
      for (const country of collection.features) {
        const id = normalizeIsoNumeric(country.id);
        if (id && !map.has(id)) map.set(id, country);
      }
    } catch (error) {
      console.warn("Flyby: country highlight lookup unavailable.", error);
    }
    countryLookup = map;
  }
  const key = normalizeIsoNumeric(isoNumeric);
  return key ? countryLookup.get(key) : undefined;
}

// ── Theme palette ───────────────────────────────────────────────────────────

interface ThemePalette {
  background: number;
  domeTop: number;
  domeBottom: number;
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
  arcCore: number;
  arcGlow: number;
  arcGlowOpacity: number;
  arcHalo: number;
  arcHaloOpacity: number;
  pinCoreVisited: number;
  pinCoreActive: number;
  pinGlowVisited: number;
  pinGlowActive: number;
  pinGlowVisitedOpacity: number;
  pinGlowActiveOpacity: number;
  rippleColor: number;
  planeWhiteEmissive: number;
  planeGreyEmissive: number;
  planeAccentEmissive: number;
  shadowOpacity: number;
  highlightFill: string;
  highlightStroke: string;
  highlightGlow: string;
  highlightUnderStroke: string | null;
  highlightShadowBlur: number;
}

const THEME_PALETTES: Record<ThemeMode, ThemePalette> = {
  night: {
    background: 0x040b16,
    domeTop: 0x081729,
    domeBottom: 0x02060e,
    starOpacity: 0.95,
    atmosphereInner: 0x9dc4ff,
    atmosphereOuter: 0x1e40af,
    atmosphereIntensity: 1.0,
    hazeInner: 0x3b82f6,
    hazeOuter: 0x1d4ed8,
    hazeIntensity: 0.22,
    ambientColor: 0xa9c0ff,
    ambientIntensity: 1.1,
    sunColor: 0xbcd2ff,
    sunIntensity: 0.55,
    arcCore: 0xfff3d1,
    arcGlow: 0xf59e0b,
    arcGlowOpacity: 0.72,
    arcHalo: 0xfbbf24,
    arcHaloOpacity: 0.24,
    pinCoreVisited: 0xf8b878,
    pinCoreActive: 0xfff7e6,
    pinGlowVisited: 0xffd9a6,
    pinGlowActive: 0xffffff,
    pinGlowVisitedOpacity: 0.82,
    pinGlowActiveOpacity: 1,
    rippleColor: 0xf8b878,
    planeWhiteEmissive: 0.5,
    planeGreyEmissive: 0.42,
    planeAccentEmissive: 0.95,
    shadowOpacity: 0.34,
    highlightFill: "rgba(186, 108, 66, 0.72)",
    highlightStroke: "#F8B878",
    highlightGlow: "rgba(248, 184, 120, 0.9)",
    highlightUnderStroke: null,
    highlightShadowBlur: 9,
  },
  daylight: {
    background: 0x0b1b32,
    domeTop: 0x112b4d,
    domeBottom: 0x06111f,
    starOpacity: 0.42,
    atmosphereInner: 0xb3e3ff,
    atmosphereOuter: 0x1c66ea,
    atmosphereIntensity: 1.32,
    hazeInner: 0x60a5fa,
    hazeOuter: 0x1d4ed8,
    hazeIntensity: 0.26,
    ambientColor: 0xcfe2ff,
    ambientIntensity: 1.25,
    sunColor: 0xfff4e2,
    sunIntensity: 2.35,
    arcCore: 0xfff7e6,
    arcGlow: 0xf59e0b,
    arcGlowOpacity: 0.76,
    arcHalo: 0xfbbf24,
    arcHaloOpacity: 0.26,
    pinCoreVisited: 0xf59e0b,
    pinCoreActive: 0xfff7e6,
    pinGlowVisited: 0xffe4b8,
    pinGlowActive: 0xffffff,
    pinGlowVisitedOpacity: 0.78,
    pinGlowActiveOpacity: 1,
    rippleColor: 0xfbbf24,
    planeWhiteEmissive: 0.22,
    planeGreyEmissive: 0.18,
    planeAccentEmissive: 0.7,
    shadowOpacity: 0.24,
    highlightFill: "rgba(245, 158, 11, 0.36)",
    highlightStroke: "#FEF3C7",
    highlightGlow: "rgba(254, 243, 199, 0.75)",
    highlightUnderStroke: "rgba(146, 64, 14, 0.5)",
    highlightShadowBlur: 8,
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

function drawCountryHighlight(
  canvas: HTMLCanvasElement,
  visitedIsoNumerics: readonly string[],
  theme: ThemeMode,
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  if (visitedIsoNumerics.length === 0) return;

  const palette = THEME_PALETTES[theme];
  const scaleX = canvas.width / 360;
  const scaleY = canvas.height / 180;
  const seen = new Set<string>();

  for (const isoNumeric of visitedIsoNumerics) {
    const key = normalizeIsoNumeric(isoNumeric);
    if (!key || seen.has(key)) continue;
    seen.add(key);

    const geometry = getCountryFeature(key)?.geometry;
    if (!geometry) continue;
    const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;

    for (const polygon of polygons) {
      ctx.beginPath();
      for (const ring of polygon) traceRing(ctx, ring, scaleX, scaleY);
      ctx.fillStyle = palette.highlightFill;
      ctx.fill("evenodd");

      // Soft halo underneath the crisp border so the highlight glows on night Earth.
      ctx.save();
      if (palette.highlightUnderStroke) {
        ctx.strokeStyle = palette.highlightUnderStroke;
        ctx.lineWidth = 5;
        ctx.stroke();
      } else {
        ctx.shadowColor = palette.highlightGlow;
        ctx.shadowBlur = palette.highlightShadowBlur;
        ctx.strokeStyle = palette.highlightGlow;
        ctx.lineWidth = 4.8;
        ctx.stroke();
      }
      ctx.restore();

      ctx.save();
      ctx.shadowColor = palette.highlightGlow;
      ctx.shadowBlur = palette.highlightShadowBlur * 0.55;
      ctx.strokeStyle = palette.highlightStroke;
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.restore();
    }
  }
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
  float glow = pow(t, uPower) * 0.8 + pow(t, 1.15) * 0.2;
  vec3 color = mix(uOuterColor, uInnerColor, pow(t, 1.6));
  gl_FragColor = vec4(color * glow * uIntensity, 1.0);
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

// ── Internal rig types ──────────────────────────────────────────────────────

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

interface LegRig {
  group: THREE.Group;
  geometries: THREE.TubeGeometry[];
  arcFractions: number[];
}

interface PinRig {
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
    gradient.addColorStop(0.18, "rgba(255, 243, 214, 0.95)");
    gradient.addColorStop(0.42, "rgba(251, 191, 36, 0.55)");
    gradient.addColorStop(0.75, "rgba(245, 158, 11, 0.14)");
    gradient.addColorStop(1, "rgba(245, 158, 11, 0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);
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
  private readonly textureLoader = new THREE.TextureLoader();
  private readonly readyPromise: Promise<void>;

  private cssWidth: number;
  private cssHeight: number;
  private pixelRatio: number;
  private disposed = false;
  private currentTheme: ThemeMode | null = null;
  private highlightKey: string | null = null;

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];

  // Earth + highlight
  private readonly dayTexture: THREE.Texture;
  private readonly nightTexture: THREE.Texture;
  private readonly topologyTexture: THREE.Texture;
  private readonly highlightCanvas: HTMLCanvasElement;
  private readonly highlightTexture: THREE.CanvasTexture;
  private readonly dayMesh: THREE.Mesh<THREE.SphereGeometry, THREE.MeshPhongMaterial>;
  private readonly nightMesh: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  private readonly highlightMesh: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  private readonly atmosphere: AtmosphereRig;
  private readonly sky: SkyRig;
  private readonly ambientLight: THREE.AmbientLight;
  private readonly sunLight: THREE.DirectionalLight;

  // Flight arcs & pins
  private readonly legsRoot = new THREE.Group();
  private readonly pinsRoot = new THREE.Group();
  private readonly arcCoreMaterial: THREE.MeshBasicMaterial;
  private readonly arcGlowMaterial: THREE.MeshBasicMaterial;
  private readonly arcHaloMaterial: THREE.MeshBasicMaterial;
  private readonly pinGlowTexture: THREE.CanvasTexture;
  private readonly pinGlowVisitedMaterial: THREE.SpriteMaterial;
  private readonly pinGlowActiveMaterial: THREE.SpriteMaterial;
  private readonly pinCoreVisitedMaterial: THREE.MeshBasicMaterial;
  private readonly pinCoreActiveMaterial: THREE.MeshBasicMaterial;
  private readonly pinSphereGeometry: THREE.SphereGeometry;
  private readonly rippleGeometry: THREE.RingGeometry;
  private readonly rippleMaterials: [THREE.MeshBasicMaterial, THREE.MeshBasicMaterial];
  private readonly rippleMeshes: [
    THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>,
    THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>,
  ];
  private legs: LegRig[] = [];
  private pins: PinRig[] = [];
  private stopsSignature = "";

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

  constructor(options: {
    canvas?: HTMLCanvasElement;
    width: number;
    height: number;
    pixelRatio?: number;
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
    const { promise: readyPromise, settle } = this.createReadySettler();
    this.readyPromise = readyPromise;

    // Textures: material references stay valid while the images stream in.
    this.dayTexture = this.trackTexture(
      this.textureLoader.load(TEXTURE_URLS.day, settle, undefined, settle),
    );
    this.dayTexture.colorSpace = THREE.SRGBColorSpace;
    this.dayTexture.anisotropy = maxAnisotropy;

    this.nightTexture = this.trackTexture(
      this.textureLoader.load(TEXTURE_URLS.night, settle, undefined, settle),
    );
    this.nightTexture.colorSpace = THREE.SRGBColorSpace;
    this.nightTexture.anisotropy = maxAnisotropy;

    this.topologyTexture = this.trackTexture(
      this.textureLoader.load(TEXTURE_URLS.topology, settle, undefined, settle),
    );
    this.topologyTexture.colorSpace = THREE.NoColorSpace;
    this.topologyTexture.anisotropy = maxAnisotropy;

    // Earth: one shared sphere, day + night materials toggled by theme.
    const earthGeometry = this.trackGeometry(new THREE.SphereGeometry(1, 96, 64));

    const dayMaterial = this.trackMaterial(
      new THREE.MeshPhongMaterial({
        map: this.dayTexture,
        bumpMap: this.topologyTexture,
        bumpScale: 0.015,
        color: 0xffffff,
        specular: 0x1c3a57,
        shininess: 16,
        emissive: 0x07131f,
        emissiveIntensity: 1,
      }),
    );
    this.dayMesh = new THREE.Mesh(earthGeometry, dayMaterial);
    this.dayMesh.renderOrder = 0;

    const nightMaterial = this.trackMaterial(
      new THREE.MeshBasicMaterial({
        map: this.nightTexture,
        color: new THREE.Color(1.55, 1.7, 2.1),
      }),
    );
    this.nightMesh = new THREE.Mesh(earthGeometry, nightMaterial);
    this.nightMesh.renderOrder = 0;
    this.nightMesh.visible = false;

    this.scene.add(this.dayMesh, this.nightMesh);

    // Visited-country overlay sphere.
    this.highlightCanvas = document.createElement("canvas");
    this.highlightCanvas.width = HIGHLIGHT_WIDTH;
    this.highlightCanvas.height = HIGHLIGHT_HEIGHT;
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
      this.trackGeometry(new THREE.SphereGeometry(HIGHLIGHT_RADIUS, 96, 64)),
      highlightMaterial,
    );
    this.highlightMesh.renderOrder = 1;
    this.scene.add(this.highlightMesh);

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
          uPower: { value: 2.1 },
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
          uPower: { value: 1.05 },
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

    // Flight arcs.
    this.arcCoreMaterial = this.trackMaterial(
      new THREE.MeshBasicMaterial({ color: 0xfff3d1, toneMapped: false }),
    );
    this.arcGlowMaterial = this.trackMaterial(
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.arcHaloMaterial = this.trackMaterial(
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.24,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.scene.add(this.legsRoot);

    // Stop pins + ripples.
    this.pinGlowTexture = this.trackTexture(createPinGlowTexture());
    this.pinGlowVisitedMaterial = this.trackMaterial(
      new THREE.SpriteMaterial({
        map: this.pinGlowTexture,
        color: 0xffd9a6,
        transparent: true,
        opacity: 0.82,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.pinGlowActiveMaterial = this.trackMaterial(
      new THREE.SpriteMaterial({
        map: this.pinGlowTexture,
        color: 0xffffff,
        transparent: true,
        opacity: 1,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.pinCoreVisitedMaterial = this.trackMaterial(
      new THREE.MeshBasicMaterial({ color: 0xf8b878, toneMapped: false }),
    );
    this.pinCoreActiveMaterial = this.trackMaterial(
      new THREE.MeshBasicMaterial({ color: 0xfff7e6, toneMapped: false }),
    );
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

    this.applyTheme("daylight");
  }

  // ── Public API ────────────────────────────────────────────────────────────

  whenReady(): Promise<void> {
    return this.readyPromise;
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
    this.updateHighlight(frame.visitedIsoNumerics, theme);
    this.rebuildStops(stops);
    this.updateCamera(frame);
    this.updateSky(frame);
    this.updateLegs(frame);
    this.updatePins(frame, stops);
    this.updatePlane(frame, stops);

    this.renderer.render(this.scene, this.camera);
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

    this.clearLegs();
    this.pins = [];
    this.scene.clear();

    for (const geometry of this.ownedGeometries) geometry.dispose();
    for (const material of this.ownedMaterials) material.dispose();
    for (const texture of this.ownedTextures) texture.dispose();
    this.ownedGeometries.length = 0;
    this.ownedMaterials.length = 0;
    this.ownedTextures.length = 0;

    this.renderer.dispose();
  }

  // ── Setup helpers ─────────────────────────────────────────────────────────

  private createReadySettler(): { promise: Promise<void>; settle: () => void } {
    let resolveReady: (() => void) | null = null;
    const promise = new Promise<void>((resolve) => {
      resolveReady = resolve;
    });
    let remaining = 3;
    const settle = (): void => {
      remaining -= 1;
      if (remaining <= 0 && resolveReady) {
        const resolve = resolveReady;
        resolveReady = null;
        resolve();
      }
    };
    return { promise, settle };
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

  private applyTheme(theme: ThemeMode): void {
    if (this.currentTheme === theme) return;
    this.currentTheme = theme;
    const palette = THEME_PALETTES[theme];

    this.renderer.setClearColor(palette.background, 1);
    this.dayMesh.visible = theme === "daylight";
    this.nightMesh.visible = theme === "night";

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

    this.arcCoreMaterial.color.setHex(palette.arcCore);
    this.arcGlowMaterial.color.setHex(palette.arcGlow);
    this.arcGlowMaterial.opacity = palette.arcGlowOpacity;
    this.arcHaloMaterial.color.setHex(palette.arcHalo);
    this.arcHaloMaterial.opacity = palette.arcHaloOpacity;

    this.pinGlowVisitedMaterial.color.setHex(palette.pinGlowVisited);
    this.pinGlowVisitedMaterial.opacity = palette.pinGlowVisitedOpacity;
    this.pinGlowActiveMaterial.color.setHex(palette.pinGlowActive);
    this.pinGlowActiveMaterial.opacity = palette.pinGlowActiveOpacity;
    this.pinCoreVisitedMaterial.color.setHex(palette.pinCoreVisited);
    this.pinCoreActiveMaterial.color.setHex(palette.pinCoreActive);
    for (const material of this.rippleMaterials) material.color.setHex(palette.rippleColor);

    this.planeWhiteMaterial.emissiveIntensity = palette.planeWhiteEmissive;
    this.planeGreyMaterial.emissiveIntensity = palette.planeGreyEmissive;
    this.planeAccentMaterial.emissiveIntensity = palette.planeAccentEmissive;
    this.shadowMaterial.opacity = palette.shadowOpacity;
  }

  private updateHighlight(visitedIsoNumerics: readonly string[], theme: ThemeMode): void {
    const key = `${visitedIsoNumerics.join(",")}:${theme}`;
    if (key === this.highlightKey) return;
    this.highlightKey = key;
    drawCountryHighlight(this.highlightCanvas, visitedIsoNumerics, theme);
    this.highlightTexture.needsUpdate = true;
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

  private updateCamera(frame: TimelineFrameState): void {
    const distance = Math.max(1.08, frame.cameraDistance);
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
  }

  private updateSky(frame: TimelineFrameState): void {
    this.sky.starTime.value = frame.timeSec;
    this.sky.stars.rotation.y = frame.timeSec * 0.004;
  }

  private clearLegs(): void {
    for (const leg of this.legs) {
      for (const geometry of leg.geometries) geometry.dispose();
    }
    this.legs = [];
    this.legsRoot.clear();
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
      if (distanceKm < 0.5) {
        // Coincident stops would give Catmull-Rom zero-length tangents (NaN tube).
        const emptyGroup = new THREE.Group();
        emptyGroup.visible = false;
        this.legsRoot.add(emptyGroup);
        this.legs.push({ group: emptyGroup, geometries: [], arcFractions: [0, 1] });
        continue;
      }

      const peakAltitude = legPeakAltitude(distanceKm);
      const points: THREE.Vector3[] = [];
      for (let sample = 0; sample <= ARC_SAMPLES; sample++) {
        points.push(
          sampleArcPoint(from, to, peakAltitude, sample / ARC_SAMPLES, new THREE.Vector3()),
        );
      }
      const curve = new THREE.CatmullRomCurve3(points, false, "centripetal", 0.5);
      const coreGeometry = new THREE.TubeGeometry(
        curve,
        ARC_TUBULAR_SEGMENTS,
        ARC_CORE_RADIUS,
        10,
        false,
      );
      const glowGeometry = new THREE.TubeGeometry(
        curve,
        ARC_TUBULAR_SEGMENTS,
        ARC_GLOW_RADIUS,
        8,
        false,
      );
      const haloGeometry = new THREE.TubeGeometry(
        curve,
        ARC_TUBULAR_SEGMENTS,
        ARC_HALO_RADIUS,
        8,
        false,
      );
      const group = new THREE.Group();
      const coreMesh = new THREE.Mesh(coreGeometry, this.arcCoreMaterial);
      const haloMesh = new THREE.Mesh(haloGeometry, this.arcHaloMaterial);
      const glowMesh = new THREE.Mesh(glowGeometry, this.arcGlowMaterial);
      haloMesh.renderOrder = 5;
      glowMesh.renderOrder = 6;
      group.add(coreMesh, haloMesh, glowMesh);
      group.visible = false;
      this.legsRoot.add(group);

      this.legs.push({
        group,
        geometries: [coreGeometry, glowGeometry, haloGeometry],
        arcFractions: buildArcFractions(from, to, peakAltitude),
      });
    }

    // ── Stop pins ──
    this.pinsRoot.clear();
    this.pins = [];
    for (const stop of stops) {
      const [ux, uy, uz] = latLngToVec3(stop.lat, stop.lng, 1);
      const up = new THREE.Vector3(ux, uy, uz).normalize();

      const sprite = new THREE.Sprite(this.pinGlowVisitedMaterial);
      sprite.position.copy(up).multiplyScalar(PIN_SPRITE_RADIUS);
      sprite.renderOrder = 7;
      sprite.visible = false;

      const core = new THREE.Mesh(this.pinSphereGeometry, this.pinCoreVisitedMaterial);
      core.position.copy(up).multiplyScalar(PIN_CORE_RADIUS);
      core.visible = false;

      this.pinsRoot.add(sprite, core);
      this.pins.push({ sprite, core });
    }
  }

  private updateLegs(frame: TimelineFrameState): void {
    for (let i = 0; i < this.legs.length; i++) {
      const leg = this.legs[i];
      if (!leg) continue;
      if (leg.geometries.length === 0) {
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
        for (const geometry of leg.geometries) {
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

    // While parked, the airliner itself marks the active stop; a beacon there
    // would sit between the camera and wash the plane out.
    const hideActivePin = isStopPhase && frame.planePosition !== null;

    for (let i = 0; i < this.pins.length; i++) {
      const pin = this.pins[i];
      if (!pin) continue;
      const isActive = i === activeIndex;
      const visible = activeIndex >= 0 && i <= activeIndex && !(isActive && hideActivePin);
      pin.sprite.visible = visible;
      pin.core.visible = visible;
      if (!visible) continue;

      pin.sprite.material = isActive ? this.pinGlowActiveMaterial : this.pinGlowVisitedMaterial;
      pin.core.material = isActive ? this.pinCoreActiveMaterial : this.pinCoreVisitedMaterial;

      const pulse = isActive ? 1 + 0.1 * Math.sin(frame.pauseProgress * Math.PI * 4) : 1;
      const baseScale = isActive ? 0.046 : 0.034;
      pin.sprite.scale.setScalar(baseScale * pulse);
    }

    const activeStop = activeIndex >= 0 ? stops[activeIndex] : undefined;
    const showRipples = isStopPhase && activeStop !== undefined;
    for (let k = 0; k < 2; k++) {
      const mesh = this.rippleMeshes[k];
      const material = this.rippleMaterials[k];
      if (!mesh || !material) continue;
      if (!showRipples || !activeStop) {
        mesh.visible = false;
        continue;
      }
      const [x, y, z] = latLngToVec3(activeStop.lat, activeStop.lng, RIPPLE_RADIUS);
      this.tmpA.set(x, y, z);
      this.tmpB.copy(this.tmpA).normalize();
      mesh.position.copy(this.tmpA);
      mesh.quaternion.setFromUnitVectors(FACE_Z, this.tmpB);

      const cycle = (((frame.pauseProgress * 2 + k * 0.5) % 1) + 1) % 1;
      const scale = 0.016 + cycle * 0.052;
      mesh.scale.setScalar(scale);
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
      return;
    }

    const up = this.tmpA;
    const north = this.tmpB;
    const east = this.tmpC;
    this.computeSurfaceBasis(planePosition.lat, planePosition.lng, up, north, east);

    const bearing = frame.planeBearingRad;
    const flatForward = this.tmpD
      .copy(north)
      .multiplyScalar(Math.cos(bearing))
      .addScaledVector(east, Math.sin(bearing))
      .normalize();

    let forward = flatForward;
    const from = frame.legIndex >= 0 ? stops[frame.legIndex] : undefined;
    const to = frame.legIndex >= 0 ? stops[frame.legIndex + 1] : undefined;
    if (frame.phase === "flight" && from && to) {
      const peakAltitude = legPeakAltitude(haversineDistanceKm(from, to));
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

    const planeAltitude = Math.max(0, planePosition.altitude);
    const apparentDepth = Math.max(0.42, frame.cameraDistance - (1 + planeAltitude));
    const scale = clamp(PLANE_APPARENT_SCALE * apparentDepth, 0.02, 0.11);

    this.planeGroup.visible = true;
    this.planeGroup.scale.setScalar(scale);
    this.planeGroup.position
      .copy(up)
      .multiplyScalar(1 + planeAltitude + ARC_BASE_LIFT + ARC_CORE_RADIUS + 0.102 * scale);
    this.orientGroup(this.planeGroup, up, forward);

    this.shadowGroup.visible = true;
    this.shadowGroup.scale.setScalar(scale * 0.98);
    this.shadowGroup.position.copy(up).multiplyScalar(SHADOW_RADIUS);
    this.orientGroup(this.shadowGroup, up, flatForward);
  }
}
