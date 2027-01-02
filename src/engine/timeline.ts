import { clampSpeedScale, PACE_SPEED_PRESETS } from "@/types";
import type {
  LatLng,
  PaceMode,
  TimelineFrameState,
  TimelineSegment,
  TripStop,
  TripTimeline,
} from "@/types";

export type {
  LatLng,
  PaceMode,
  TimelineFrameState,
  TimelineSegment,
  TripStop,
  TripTimeline,
} from "@/types";

// ── Constants ───────────────────────────────────────────────────────────────

const EARTH_RADIUS_KM = 6371.0088;
const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

const INITIAL_STOP_BASE_SEC = 1.0;
const ARRIVAL_STOP_BASE_SEC = 1.25;
const SINGLE_STOP_BASE_SEC = 2.0;
const OUTRO_BASE_SEC = 2.4;

const MIN_FLIGHT_SEC = 2.0;
const MAX_FLIGHT_SEC = 2.8;
const FLIGHT_DISTANCE_SCALE_KM = 500;
const FLIGHT_LONG_HAUL_KM = 10_000;
const LEG_ZOOM_SECONDS_PER_RADIUS = 0.35;

export const STOP_CAMERA_DISTANCE = 1.58;
const MAX_FLIGHT_CAMERA_DISTANCE = 2.55;
const OUTRO_CAMERA_DISTANCE = 2.75;
const FLIGHT_ZOOM_BASE = 0.14;
const FLIGHT_ZOOM_EXTRA = MAX_FLIGHT_CAMERA_DISTANCE - STOP_CAMERA_DISTANCE - FLIGHT_ZOOM_BASE;
const FLIGHT_ZOOM_REFERENCE_KM = 9000;

// Short hops zoom in close enough to watch the vehicle travel between nearby stops.
export const SHORT_LEG_CAMERA_DISTANCE = 1.04;
const SHORT_LEG_ALTITUDE = 0.006;
const CLOSE_LEG_REFERENCE_KM = 300;
const CLOSE_LEG_BLEND_END_KM = 1200;
// Close legs fit their endpoints inside ~65% of the 9:16 frame width at the
// renderer's 74° vertical FOV, never zooming out past SHORT_LEG_CAMERA_DISTANCE.
const CLOSE_LEG_FIT_FRACTION = 0.65;
const CLOSE_LEG_VISIBLE_WIDTH_KM_PER_RADIUS =
  2 * Math.tan(37 * DEG2RAD) * (9 / 16) * EARTH_RADIUS_KM;

const LEG_ALTITUDE_BASE = 0.04;
const LEG_ALTITUDE_EXTRA = 0.11;
const LEG_ALTITUDE_REFERENCE_KM = 12_000;

/** Destination country blooms in from the landing city during final approach. */
const DESTINATION_FADE_START = 0.84;
const DESTINATION_FADE_END = 0.99;
const INITIAL_STOP_HIGHLIGHT_FADE_END = 0.18;

// ── Scalar helpers & easing ─────────────────────────────────────────────────

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function normalizeLng(lng: number): number {
  const wrapped = ((((lng + 180) % 360) + 360) % 360) - 180;
  return wrapped === 180 ? -180 : wrapped;
}

export function easeInOutCubic(t: number): number {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function easeOutCubic(t: number): number {
  const x = clamp(t, 0, 1);
  return 1 - Math.pow(1 - x, 3);
}

export function easeInOutSine(t: number): number {
  const x = clamp(t, 0, 1);
  return (1 - Math.cos(Math.PI * x)) / 2;
}

function lerpAngleRad(from: number, to: number, t: number): number {
  const twoPi = Math.PI * 2;
  let delta = (to - from) % twoPi;
  if (delta > Math.PI) delta -= twoPi;
  if (delta < -Math.PI) delta += twoPi;
  const angle = from + delta * clamp(t, 0, 1);
  return ((angle % twoPi) + twoPi) % twoPi;
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  if (edge1 <= edge0) return value >= edge1 ? 1 : 0;
  const x = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return x * x * (3 - 2 * x);
}

// ── Great-circle math ───────────────────────────────────────────────────────

export function haversineDistanceKm(a: LatLng, b: LatLng): number {
  const lat1 = a.lat * DEG2RAD;
  const lat2 = b.lat * DEG2RAD;
  const dLat = (b.lat - a.lat) * DEG2RAD;
  const dLng = (b.lng - a.lng) * DEG2RAD;
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(clamp(h, 0, 1)));
}

/**
 * Matches Three.js SphereGeometry equirectangular UVs when the texture's
 * horizontal center is longitude 0 and its top edge is the north pole.
 */
export function latLngToVec3(lat: number, lng: number, radius = 1): [number, number, number] {
  const phi = (90 - lat) * DEG2RAD;
  const theta = (lng + 180) * DEG2RAD;
  const sinPhi = Math.sin(phi);
  return [
    -radius * sinPhi * Math.cos(theta),
    radius * Math.cos(phi),
    radius * sinPhi * Math.sin(theta),
  ];
}

function vec3ToLatLng(x: number, y: number, z: number): LatLng {
  const length = Math.hypot(x, y, z);
  if (length === 0) return { lat: 0, lng: 0 };
  const lat = Math.asin(clamp(y / length, -1, 1)) * RAD2DEG;
  const lng = normalizeLng(Math.atan2(z, -x) * RAD2DEG - 180);
  return { lat, lng };
}

function shortestLngDelta(fromLng: number, toLng: number): number {
  return ((((toLng - fromLng + 180) % 360) + 360) % 360) - 180;
}

export function slerpLatLng(a: LatLng, b: LatLng, t: number): LatLng {
  const u = clamp(t, 0, 1);
  if (u === 0) return { lat: a.lat, lng: a.lng };
  if (u === 1) return { lat: b.lat, lng: b.lng };

  const [ax, ay, az] = latLngToVec3(a.lat, a.lng, 1);
  const [bx, by, bz] = latLngToVec3(b.lat, b.lng, 1);
  const dot = clamp(ax * bx + ay * by + az * bz, -1, 1);

  if (1 - dot < 1e-10) {
    return {
      lat: a.lat + (b.lat - a.lat) * u,
      lng: normalizeLng(a.lng + shortestLngDelta(a.lng, b.lng) * u),
    };
  }

  const omega = Math.acos(dot);
  const sinOmega = Math.sin(omega);

  if (Math.abs(sinOmega) < 1e-9) {
    // Antipodal points have infinitely many great circles; pick a stable one.
    const refX = 0;
    const refY = Math.abs(ay) < 0.9 ? 1 : 0;
    const refZ = Math.abs(ay) < 0.9 ? 0 : 1;
    let tx = ay * refZ - az * refY;
    let ty = az * refX - ax * refZ;
    let tz = ax * refY - ay * refX;
    const tLen = Math.hypot(tx, ty, tz) || 1;
    tx /= tLen;
    ty /= tLen;
    tz /= tLen;
    const angle = Math.PI * u;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return vec3ToLatLng(ax * c + tx * s, ay * c + ty * s, az * c + tz * s);
  }

  const wa = Math.sin((1 - u) * omega) / sinOmega;
  const wb = Math.sin(u * omega) / sinOmega;
  return vec3ToLatLng(wa * ax + wb * bx, wa * ay + wb * by, wa * az + wb * bz);
}

/** Initial heading in radians, clockwise from north (0 = N, π/2 = E). */
export function calculateBearingRad(from: LatLng, to: LatLng): number {
  const phi1 = from.lat * DEG2RAD;
  const phi2 = to.lat * DEG2RAD;
  const dLambda = (to.lng - from.lng) * DEG2RAD;
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  if (Math.abs(x) < 1e-12 && Math.abs(y) < 1e-12) return 0;
  const bearing = Math.atan2(y, x);
  return bearing < 0 ? bearing + Math.PI * 2 : bearing;
}

function bearingAlongLeg(from: LatLng, to: LatLng, travel: number): number {
  const t0 = clamp(travel, 0, 1);
  const epsilon = 0.002;

  let a: LatLng;
  let b: LatLng;
  if (t0 >= 1) {
    a = slerpLatLng(from, to, 1 - epsilon);
    b = slerpLatLng(from, to, 1);
  } else {
    a = slerpLatLng(from, to, t0);
    b = slerpLatLng(from, to, Math.min(1, t0 + epsilon));
  }

  if (haversineDistanceKm(a, b) < 1e-6) {
    a = slerpLatLng(from, to, Math.max(0, t0 - epsilon));
    b = slerpLatLng(from, to, t0);
    if (haversineDistanceKm(a, b) < 1e-6) return calculateBearingRad(from, to);
  }
  return calculateBearingRad(a, b);
}

// ── Timeline building ───────────────────────────────────────────────────────

function flightBaseDurationSec(distanceKm: number): number {
  const ratio = clamp(
    Math.log1p(Math.max(0, distanceKm) / FLIGHT_DISTANCE_SCALE_KM) /
      Math.log1p(FLIGHT_LONG_HAUL_KM / FLIGHT_DISTANCE_SCALE_KM),
    0,
    1,
  );
  return MIN_FLIGHT_SEC + (MAX_FLIGHT_SEC - MIN_FLIGHT_SEC) * ratio;
}

export function peakCameraDistanceForLeg(distanceKm: number): number {
  const scaled = Math.sqrt(clamp(distanceKm / FLIGHT_ZOOM_REFERENCE_KM, 0, 1));
  const standard = Math.min(
    MAX_FLIGHT_CAMERA_DISTANCE,
    STOP_CAMERA_DISTANCE + FLIGHT_ZOOM_BASE + FLIGHT_ZOOM_EXTRA * scaled,
  );
  const fitDistance =
    1 + distanceKm / (CLOSE_LEG_FIT_FRACTION * CLOSE_LEG_VISIBLE_WIDTH_KM_PER_RADIUS);
  const closeDistance = Math.max(SHORT_LEG_CAMERA_DISTANCE, fitDistance);
  // Pull out only as far as the leg needs to fit on screen; the standard
  // orbital zoom is just an upper bound for long-haul flights.
  return Math.min(standard, closeDistance);
}

export function peakAltitudeForLeg(distanceKm: number): number {
  const scaled = Math.sqrt(clamp(distanceKm / LEG_ALTITUDE_REFERENCE_KM, 0, 1));
  const standard = LEG_ALTITUDE_BASE + LEG_ALTITUDE_EXTRA * scaled;
  const blend = smoothstep(CLOSE_LEG_REFERENCE_KM, CLOSE_LEG_BLEND_END_KM, distanceKm);
  return SHORT_LEG_ALTITUDE + (standard - SHORT_LEG_ALTITUDE) * blend;
}

// Frame each stop for its closest adjacent hop while keeping the standard stop
// view as the upper bound, so local legs stay close from start to finish.
function stopRestCameraDistance(legDistancesKm: readonly number[], stopIndex: number): number {
  let restDistance = STOP_CAMERA_DISTANCE;
  const incoming = legDistancesKm[stopIndex - 1];
  const outgoing = legDistancesKm[stopIndex];
  if (incoming !== undefined) {
    restDistance = Math.min(restDistance, peakCameraDistanceForLeg(incoming));
  }
  if (outgoing !== undefined) {
    restDistance = Math.min(restDistance, peakCameraDistanceForLeg(outgoing));
  }
  return restDistance;
}

interface OverviewSample {
  x: number;
  y: number;
  z: number;
  weight: number;
}

type Vec3Tuple = [number, number, number];

const OVERVIEW_LEG_SAMPLES = 9;
const OVERVIEW_FIBONACCI_CANDIDATES = 72;
const OVERVIEW_STOP_WEIGHT = 2;
const OVERVIEW_LEG_SAMPLE_WEIGHT = 1;
const OVERVIEW_FRONT_EDGE = 0.12;
const OVERVIEW_FULL_VISIBILITY = 0.65;
const OVERVIEW_POLAR_PENALTY = 0.02;
// Compact regional trips center on their spherical centroid; only trips spread
// over most of the globe fall back to maximizing visible sample weight.
const OVERVIEW_CENTROID_MIN_MAGNITUDE = 0.8;

function computeOverviewCenter(stops: readonly TripStop[]): LatLng {
  if (stops.length === 0) return { lat: 20, lng: 0 };

  const samples: OverviewSample[] = [];
  const candidates: Vec3Tuple[] = [];

  for (const stop of stops) {
    const [x, y, z] = latLngToVec3(stop.lat, stop.lng, 1);
    samples.push({ x, y, z, weight: OVERVIEW_STOP_WEIGHT });
    candidates.push([x, y, z]);
  }

  for (let i = 0; i < stops.length - 1; i++) {
    const from = stops[i];
    const to = stops[i + 1];
    if (!from || !to) continue;

    for (let k = 1; k <= OVERVIEW_LEG_SAMPLES; k++) {
      const point = slerpLatLng(from, to, k / (OVERVIEW_LEG_SAMPLES + 1));
      const [x, y, z] = latLngToVec3(point.lat, point.lng, 1);
      samples.push({ x, y, z, weight: OVERVIEW_LEG_SAMPLE_WEIGHT });
    }

    const midpoint = slerpLatLng(from, to, 0.5);
    candidates.push(latLngToVec3(midpoint.lat, midpoint.lng, 1));
  }

  let meanX = 0;
  let meanY = 0;
  let meanZ = 0;
  let totalWeight = 0;
  for (const sample of samples) {
    meanX += sample.x * sample.weight;
    meanY += sample.y * sample.weight;
    meanZ += sample.z * sample.weight;
    totalWeight += sample.weight;
  }
  const meanLength = Math.hypot(meanX, meanY, meanZ);
  if (totalWeight > 0 && meanLength / totalWeight >= OVERVIEW_CENTROID_MIN_MAGNITUDE) {
    return vec3ToLatLng(meanX, meanY, meanZ);
  }

  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < OVERVIEW_FIBONACCI_CANDIDATES; i++) {
    const y = 1 - (2 * i + 1) / OVERVIEW_FIBONACCI_CANDIDATES;
    const ring = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * i;
    candidates.push([Math.cos(theta) * ring, y, Math.sin(theta) * ring]);
  }

  let best: Vec3Tuple | undefined;
  let bestScore = -Infinity;
  for (const candidate of candidates) {
    const [cx, cy, cz] = candidate;
    let visibleScore = 0;
    let centerScore = 0;
    for (const sample of samples) {
      const dot = cx * sample.x + cy * sample.y + cz * sample.z;
      centerScore += sample.weight * dot;
      if (dot > OVERVIEW_FRONT_EDGE) {
        visibleScore +=
          sample.weight * smoothstep(OVERVIEW_FRONT_EDGE, OVERVIEW_FULL_VISIBILITY, dot);
      }
    }
    const lat = Math.asin(clamp(cy, -1, 1)) * RAD2DEG;
    const score =
      visibleScore +
      (totalWeight > 0 ? (centerScore / totalWeight) * 0.25 : 0) -
      OVERVIEW_POLAR_PENALTY * (lat / 90) ** 2;
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }

  if (!best) {
    const last = stops[stops.length - 1];
    return last ? { lat: last.lat, lng: last.lng } : { lat: 20, lng: 0 };
  }
  return vec3ToLatLng(best[0], best[1], best[2]);
}

function collectVisited(stops: readonly TripStop[], lastStopIndex: number): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  const end = Math.min(lastStopIndex, stops.length - 1);
  for (let i = 0; i <= end; i++) {
    const stop = stops[i];
    if (!stop || seen.has(stop.isoNumeric)) continue;
    seen.add(stop.isoNumeric);
    result.push(stop.isoNumeric);
  }
  return result;
}

export function buildTimeline(
  stops: readonly TripStop[],
  pace: PaceMode,
  speedScale?: number,
): TripTimeline {
  const clampedSpeedScale = clampSpeedScale(speedScale ?? PACE_SPEED_PRESETS[pace] ?? 1);
  const effectiveDurationMultiplier = 1 / clampedSpeedScale;
  const stopList: TripStop[] = stops.map((stop) => ({ ...stop }));
  const legDistancesKm: number[] = [];
  for (let i = 0; i < stopList.length - 1; i++) {
    const from = stopList[i];
    const to = stopList[i + 1];
    if (!from || !to) continue;
    legDistancesKm.push(haversineDistanceKm(from, to));
  }
  const totalDistanceKm = legDistancesKm.reduce((sum, distance) => sum + distance, 0);
  const overview = computeOverviewCenter(stopList);

  if (stopList.length === 0) {
    return {
      pace,
      paceMultiplier: effectiveDurationMultiplier,
      speedScale: clampedSpeedScale,
      stops: [],
      segments: [],
      totalDurationSec: 0,
      stopStartTimes: [],
      legDistancesKm: [],
      totalDistanceKm: 0,
      overviewLat: overview.lat,
      overviewLng: overview.lng,
    };
  }

  if (stopList.length === 1) {
    const durationSec = SINGLE_STOP_BASE_SEC * effectiveDurationMultiplier;
    const segments: TimelineSegment[] = [{ kind: "stop", startSec: 0, durationSec, stopIndex: 0 }];
    return {
      pace,
      paceMultiplier: effectiveDurationMultiplier,
      speedScale: clampedSpeedScale,
      stops: stopList,
      segments,
      totalDurationSec: durationSec,
      stopStartTimes: [0],
      legDistancesKm: [],
      totalDistanceKm: 0,
      overviewLat: overview.lat,
      overviewLng: overview.lng,
    };
  }

  const segments: TimelineSegment[] = [];
  const stopStartTimes: number[] = stopList.map(() => 0);
  let cursor = 0;

  const pushStop = (stopIndex: number, baseSec: number): void => {
    const durationSec = baseSec * effectiveDurationMultiplier;
    segments.push({ kind: "stop", startSec: cursor, durationSec, stopIndex });
    stopStartTimes[stopIndex] = cursor;
    cursor += durationSec;
  };

  pushStop(0, INITIAL_STOP_BASE_SEC);

  for (let legIndex = 0; legIndex < legDistancesKm.length; legIndex++) {
    const distanceKm = legDistancesKm[legIndex] ?? 0;
    const peakCameraDistance = peakCameraDistanceForLeg(distanceKm);
    const zoomTravel =
      Math.abs(peakCameraDistance - stopRestCameraDistance(legDistancesKm, legIndex)) +
      Math.abs(peakCameraDistance - stopRestCameraDistance(legDistancesKm, legIndex + 1));
    const durationSec =
      (flightBaseDurationSec(distanceKm) + zoomTravel * LEG_ZOOM_SECONDS_PER_RADIUS) *
      effectiveDurationMultiplier;
    segments.push({
      kind: "flight",
      startSec: cursor,
      durationSec,
      legIndex,
      fromStopIndex: legIndex,
      toStopIndex: legIndex + 1,
      distanceKm,
      peakCameraDistance,
    });
    cursor += durationSec;

    pushStop(legIndex + 1, ARRIVAL_STOP_BASE_SEC);
  }

  const outroDurationSec = OUTRO_BASE_SEC * effectiveDurationMultiplier;
  segments.push({ kind: "outro", startSec: cursor, durationSec: outroDurationSec });
  cursor += outroDurationSec;

  return {
    pace,
    paceMultiplier: effectiveDurationMultiplier,
    speedScale: clampedSpeedScale,
    stops: stopList,
    segments,
    totalDurationSec: cursor,
    stopStartTimes,
    legDistancesKm,
    totalDistanceKm,
    overviewLat: overview.lat,
    overviewLng: overview.lng,
  };
}

// ── Timeline evaluation ─────────────────────────────────────────────────────

function emptyFrameState(timeline: TripTimeline): TimelineFrameState {
  return {
    timeSec: 0,
    totalDurationSec: 0,
    phase: "empty",
    activeStopIndex: -1,
    legIndex: -1,
    legProgress: 0,
    legTravelProgress: 0,
    pauseProgress: 0,
    outroProgress: 0,
    cameraLat: timeline.overviewLat,
    cameraLng: timeline.overviewLng,
    cameraDistance: OUTRO_CAMERA_DISTANCE,
    planePosition: null,
    planeBearingRad: 0,
    completedLegs: 0,
    visitedIsoNumerics: [],
    incomingIsoNumeric: null,
    incomingHighlightAlpha: 0,
    incomingHighlightOrigin: null,
    cumulativeDistanceKm: 0,
    activeLegDistanceKm: 0,
    stopStartTimes: [],
  };
}

function parkedBearingRad(stops: readonly TripStop[], stopIndex: number, u: number): number {
  if (stops.length < 2) return 0;
  if (stopIndex <= 0) {
    const from = stops[0];
    const to = stops[1];
    return from && to ? bearingAlongLeg(from, to, 0) : 0;
  }
  const from = stops[stopIndex - 1];
  const to = stops[stopIndex];
  if (!from || !to) return 0;
  const arrivalBearing = bearingAlongLeg(from, to, 1);
  const next = stops[stopIndex + 1];
  if (next) {
    const departureBearing = bearingAlongLeg(to, next, 0);
    const turnProgress = easeInOutCubic(clamp((u - 0.45) / 0.5, 0, 1));
    return lerpAngleRad(arrivalBearing, departureBearing, turnProgress);
  }
  return arrivalBearing;
}

function distancePrefix(legDistancesKm: readonly number[]): number[] {
  const prefix: number[] = [0];
  let running = 0;
  for (const distance of legDistancesKm) {
    running += distance;
    prefix.push(running);
  }
  return prefix;
}

export function evaluateTimeline(timeline: TripTimeline, timeSec: number): TimelineFrameState {
  const stops = timeline.stops;
  const segments = timeline.segments;

  if (stops.length === 0 || segments.length === 0) {
    return emptyFrameState(timeline);
  }

  const total = timeline.totalDurationSec;
  const safeTime = Number.isFinite(timeSec) ? timeSec : 0;
  const t = clamp(safeTime, 0, total);

  const atEnd = t >= total;
  let activeSegment: TimelineSegment | undefined;
  if (atEnd) {
    // Hold the exact final frame of the last segment, even if float rounding
    // put the summed segment durations a hair below `total`.
    activeSegment = segments[segments.length - 1];
  } else {
    for (const segment of segments) {
      if (t < segment.startSec + segment.durationSec) {
        activeSegment = segment;
        break;
      }
    }
  }
  if (!activeSegment) return emptyFrameState(timeline);

  const durationSec = activeSegment.durationSec;
  const localSec = clamp(t - activeSegment.startSec, 0, durationSec);
  const u = durationSec > 0 ? (atEnd ? 1 : clamp(localSec / durationSec, 0, 1)) : 1;

  const legDistancesKm = timeline.legDistancesKm;
  const prefix = distancePrefix(legDistancesKm);
  const stopStartTimes = [...timeline.stopStartTimes];

  if (activeSegment.kind === "stop") {
    const stopIndex = activeSegment.stopIndex;
    const stop = stops[stopIndex];
    if (!stop) return emptyFrameState(timeline);

    const isInitial = stopIndex === 0;
    const legIndex = isInitial ? -1 : stopIndex - 1;
    const incomingDistance = legIndex >= 0 ? (legDistancesKm[legIndex] ?? 0) : 0;
    const restCameraDistance = stopRestCameraDistance(legDistancesKm, stopIndex);

    let visitedIsoNumerics: string[];
    let incomingIsoNumeric: string | null = null;
    let incomingHighlightAlpha = 0;
    let incomingHighlightOrigin: { lat: number; lng: number } | null = null;
    if (isInitial) {
      const firstIso = stop.isoNumeric.trim();
      if (firstIso.length > 0 && u < INITIAL_STOP_HIGHLIGHT_FADE_END) {
        visitedIsoNumerics = [];
        incomingIsoNumeric = firstIso;
        incomingHighlightAlpha = easeOutCubic(clamp(u / INITIAL_STOP_HIGHLIGHT_FADE_END, 0, 1));
        incomingHighlightOrigin = { lat: stop.lat, lng: stop.lng };
      } else {
        visitedIsoNumerics = collectVisited(stops, 0);
      }
    } else {
      visitedIsoNumerics = collectVisited(stops, stopIndex);
    }

    return {
      timeSec: t,
      totalDurationSec: total,
      phase: "stop",
      activeStopIndex: stopIndex,
      legIndex,
      legProgress: isInitial ? 0 : 1,
      legTravelProgress: isInitial ? 0 : 1,
      pauseProgress: u,
      outroProgress: 0,
      cameraLat: stop.lat,
      cameraLng: normalizeLng(stop.lng),
      cameraDistance: restCameraDistance,
      planePosition: { lat: stop.lat, lng: stop.lng, altitude: 0 },
      planeBearingRad: parkedBearingRad(stops, stopIndex, u),
      completedLegs: isInitial ? 0 : stopIndex,
      visitedIsoNumerics,
      incomingIsoNumeric,
      incomingHighlightAlpha,
      incomingHighlightOrigin,
      cumulativeDistanceKm: prefix[stopIndex] ?? timeline.totalDistanceKm,
      activeLegDistanceKm: incomingDistance,
      stopStartTimes,
    };
  }

  if (activeSegment.kind === "flight") {
    const legIndex = activeSegment.legIndex;
    const from = stops[activeSegment.fromStopIndex];
    const to = stops[activeSegment.toStopIndex];
    if (!from || !to) return emptyFrameState(timeline);

    // The plane glides on a gentle sine curve while the camera holds a cubic
    // curve, so it drifts slightly ahead on takeoff and settles on approach.
    const travel = easeInOutSine(u);
    const cameraTravel = easeInOutCubic(u);
    const planePoint = slerpLatLng(from, to, travel);
    const cameraPoint = slerpLatLng(from, to, cameraTravel);
    // Ease across the whole leg so close-up zooms never snap in or out near
    // the endpoints; held short hops naturally share the same distance.
    const peakDistance = activeSegment.peakCameraDistance;
    const startDistance = stopRestCameraDistance(legDistancesKm, activeSegment.fromStopIndex);
    const endDistance = stopRestCameraDistance(legDistancesKm, activeSegment.toStopIndex);
    const zoomEase = Math.sin(Math.PI * u) ** 2;
    const restDistance = u < 0.5 ? startDistance : endDistance;
    const cameraDistance = restDistance + (peakDistance - restDistance) * zoomEase;
    const altitude = peakAltitudeForLeg(activeSegment.distanceKm) * Math.sin(Math.PI * travel);

    const alreadyVisited = collectVisited(stops, activeSegment.fromStopIndex);
    const destinationIso = to.isoNumeric.trim();
    const isNewCountry = destinationIso.length > 0 && !alreadyVisited.includes(destinationIso);

    return {
      timeSec: t,
      totalDurationSec: total,
      phase: "flight",
      activeStopIndex: activeSegment.toStopIndex,
      legIndex,
      legProgress: u,
      legTravelProgress: travel,
      pauseProgress: 0,
      outroProgress: 0,
      cameraLat: cameraPoint.lat,
      cameraLng: cameraPoint.lng,
      cameraDistance,
      planePosition: { lat: planePoint.lat, lng: planePoint.lng, altitude },
      planeBearingRad: bearingAlongLeg(from, to, travel),
      completedLegs: legIndex,
      visitedIsoNumerics: alreadyVisited,
      incomingIsoNumeric: isNewCountry ? destinationIso : null,
      incomingHighlightAlpha: isNewCountry
        ? easeOutCubic(
            clamp(
              (u - DESTINATION_FADE_START) / (DESTINATION_FADE_END - DESTINATION_FADE_START),
              0,
              1,
            ),
          )
        : 0,
      incomingHighlightOrigin: isNewCountry ? { lat: to.lat, lng: to.lng } : null,
      cumulativeDistanceKm: (prefix[legIndex] ?? 0) + activeSegment.distanceKm * travel,
      activeLegDistanceKm: activeSegment.distanceKm,
      stopStartTimes,
    };
  }

  // Outro: pull back from the final stop to an orbital overview of the trip.
  const lastStop = stops[stops.length - 1];
  if (!lastStop) return emptyFrameState(timeline);
  const eased = easeInOutCubic(u);
  const cameraPoint = slerpLatLng(
    { lat: lastStop.lat, lng: lastStop.lng },
    { lat: timeline.overviewLat, lng: timeline.overviewLng },
    eased,
  );
  const outroStartDistance = stopRestCameraDistance(legDistancesKm, stops.length - 1);
  const outroZoomEased = easeInOutSine(u);
  const cameraDistance =
    outroStartDistance + (OUTRO_CAMERA_DISTANCE - outroStartDistance) * outroZoomEased;

  return {
    timeSec: t,
    totalDurationSec: total,
    phase: "outro",
    activeStopIndex: -1,
    legIndex: -1,
    legProgress: 0,
    legTravelProgress: 0,
    pauseProgress: 0,
    outroProgress: u,
    cameraLat: cameraPoint.lat,
    cameraLng: cameraPoint.lng,
    cameraDistance,
    planePosition: null,
    planeBearingRad: 0,
    completedLegs: stops.length - 1,
    visitedIsoNumerics: collectVisited(stops, stops.length - 1),
    incomingIsoNumeric: null,
    incomingHighlightAlpha: 0,
    incomingHighlightOrigin: null,
    cumulativeDistanceKm: timeline.totalDistanceKm,
    activeLegDistanceKm: 0,
    stopStartTimes,
  };
}
