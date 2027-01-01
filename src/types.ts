export type ThemeMode = "daylight" | "night";

export type PaceMode = "snappy" | "normal" | "cinematic";

export type ExportResolution = "1080p" | "1440p";
export type ExportFps = 30 | 60;

export const EXPORT_RESOLUTIONS: Readonly<
  Record<ExportResolution, { width: number; height: number; label: string }>
> = {
  "1080p": { width: 1080, height: 1920, label: "1080p" },
  "1440p": { width: 1440, height: 2560, label: "1440p" },
};

export const EXPORT_FPS_OPTIONS: readonly ExportFps[] = [30, 60];

export const SPEED_SCALE_MIN = 0.5;
export const SPEED_SCALE_MAX = 4;

export const PACE_SPEED_PRESETS: Readonly<Record<PaceMode, number>> = {
  cinematic: 0.7,
  normal: 1,
  snappy: 1.4,
};

export function clampSpeedScale(scale: number): number {
  if (!Number.isFinite(scale)) return 1;
  if (scale < SPEED_SCALE_MIN) return SPEED_SCALE_MIN;
  if (scale > SPEED_SCALE_MAX) return SPEED_SCALE_MAX;
  return scale;
}

export function paceForSpeedScale(scale: number): PaceMode | null {
  for (const [pace, preset] of Object.entries(PACE_SPEED_PRESETS) as [PaceMode, number][]) {
    if (Math.abs(scale - preset) < 0.001) return pace;
  }
  return null;
}

export interface LatLng {
  lat: number;
  lng: number;
}

export interface LocationOption {
  id: string;
  /** City name, or country name for country-level entries. */
  name: string;
  country: string;
  /** ISO 3166-1 alpha-2, e.g. "JP". */
  countryCode: string;
  /** ISO 3166-1 numeric (zero-padded) matching world-atlas TopoJSON IDs, e.g. "392". */
  isoNumeric: string;
  flag: string;
  lat: number;
  lng: number;
  isCity: boolean;
  aliases?: string[];
}

export const DEFAULT_TRIP_TITLE = "Flight Path";

let stopIdCounter = 0;

export function createStopId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  stopIdCounter += 1;
  return `stop-${Date.now().toString(36)}-${stopIdCounter.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export type StopTransport = "plane" | "car" | "train";

export function isStopTransport(value: unknown): value is StopTransport {
  return value === "plane" || value === "car" || value === "train";
}

export interface TripStop {
  id: string;
  /** Backing entry in the bundled location dataset; optional for trips stored before it existed. */
  locationId?: string;
  name: string;
  country: string;
  countryCode: string;
  isoNumeric: string;
  flag: string;
  lat: number;
  lng: number;
  isCity: boolean;
  /** 1-12, optional. */
  month?: number;
  /** e.g. 2026, optional. */
  year?: number;
  /** Per-destination toggle; omitted means true (return home after this stop). */
  roundTrip?: boolean;
  /** Travel mode shown on the globe; omitted means "plane". */
  transport?: StopTransport;
}

export function stopTransport(stop: Pick<TripStop, "transport">): StopTransport {
  return isStopTransport(stop.transport) ? stop.transport : "plane";
}

const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export function formatStopTime(stop: Pick<TripStop, "month" | "year">): string {
  const month = stop.month;
  const year = stop.year;
  const monthName =
    typeof month === "number" && Number.isInteger(month) && month >= 1 && month <= 12
      ? MONTH_NAMES[month - 1]
      : undefined;
  const hasYear = typeof year === "number" && Number.isFinite(year);

  if (monthName && hasYear) return `${monthName} ${year}`;
  if (monthName) return monthName;
  if (hasYear) return `${year}`;
  return "";
}

export type TimelinePhase = "empty" | "stop" | "flight" | "outro";

export interface PlanePosition extends LatLng {
  /** Altitude in Earth radii, on top of the unit sphere. */
  altitude: number;
}

export interface StopSegment {
  kind: "stop";
  startSec: number;
  durationSec: number;
  stopIndex: number;
}

export interface FlightSegment {
  kind: "flight";
  startSec: number;
  durationSec: number;
  legIndex: number;
  fromStopIndex: number;
  toStopIndex: number;
  distanceKm: number;
  /** Maximum camera distance reached mid-flight (Earth radii). */
  peakCameraDistance: number;
}

export interface OutroSegment {
  kind: "outro";
  startSec: number;
  durationSec: number;
}

export type TimelineSegment = StopSegment | FlightSegment | OutroSegment;

export interface TripTimeline {
  pace: PaceMode;
  paceMultiplier: number;
  /** 1.0 = normal speed; 2.0 = twice as fast / half duration. */
  speedScale: number;
  stops: TripStop[];
  segments: TimelineSegment[];
  totalDurationSec: number;
  /** Timestamp (seconds) at which each stop's pause segment begins. */
  stopStartTimes: number[];
  /** Great-circle distance for each leg (length = max(0, stops.length - 1)). */
  legDistancesKm: number[];
  totalDistanceKm: number;
  /** Camera target for the orbital outro view. */
  overviewLat: number;
  overviewLng: number;
}

export interface TimelineFrameState {
  timeSec: number;
  totalDurationSec: number;
  phase: TimelinePhase;
  activeStopIndex: number;
  legIndex: number;
  /** 0..1 linear progress through the current leg's flight time. */
  legProgress: number;
  /** 0..1 eased geographic progress along the great circle (tracks the plane). */
  legTravelProgress: number;
  /** 0..1 progress through the active stop pause. */
  pauseProgress: number;
  /** 0..1 progress through the outro. */
  outroProgress: number;
  cameraLat: number;
  cameraLng: number;
  /** Camera distance from Earth's center in Earth radii. */
  cameraDistance: number;
  planePosition: PlanePosition | null;
  /** Heading in radians, clockwise from north. */
  planeBearingRad: number;
  completedLegs: number;
  visitedIsoNumerics: string[];
  incomingIsoNumeric: string | null;
  incomingHighlightAlpha: number;
  incomingHighlightOrigin: { lat: number; lng: number } | null;
  cumulativeDistanceKm: number;
  activeLegDistanceKm: number;
  stopStartTimes: number[];
}
