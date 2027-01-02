import { displayPlace, formatPlace, resolvePlace } from "@/data/locations";
import { parseLegacyStopsUrl } from "@/trip/legacyStopsUrl";
import {
  clampSpeedScale,
  isStopTransport,
  paceForSpeedScale,
  PACE_SPEED_PRESETS,
  stopTransport,
  type ExportFps,
  type ExportResolution,
  type LocationOption,
  type PaceMode,
  type StopTransport,
  type ThemeMode,
  type TripStop,
} from "@/types";

export const TRIP_SPEC_VERSION = 1;
export const DEFAULT_TRIP_TITLE = "Flight Path";
export const TRIP_SPEC_TITLE_MAX = 80;

const MIN_YEAR = 1900;
const MAX_YEAR = 2100;

export interface TripSpecStop {
  place: string;
  month?: number;
  year?: number;
  /** Per-destination round trip; defaults to true when a home city is set. */
  roundTrip?: boolean;
  /** Travel mode used to arrive at this stop; omitted means "plane". */
  transport?: StopTransport;
}

export interface TripSpec {
  v: typeof TRIP_SPEC_VERSION;
  title: string;
  theme: ThemeMode;
  pace: PaceMode;
  speedScale?: number;
  fps: ExportFps;
  resolution: ExportResolution;
  /** Optional home city the trip starts from and returns to after round-trip stops. */
  home?: string;
  stops: TripSpecStop[];
}

export interface ResolvedTripStop {
  location: LocationOption;
  month?: number;
  year?: number;
  roundTrip?: boolean;
  transport?: StopTransport;
  /** Legacy `?stops=` links can carry custom display labels. */
  label?: { name: string; country: string };
}

export interface ResolvedTrip {
  title: string;
  theme: ThemeMode;
  pace: PaceMode;
  speedScale: number;
  exportResolution: ExportResolution;
  exportFps: ExportFps;
  home: LocationOption | null;
  stops: ResolvedTripStop[];
}

export type TripSpecResult =
  | { ok: true; trip: ResolvedTrip; warnings: string[] }
  | { ok: false; errors: string[] };

export interface TripStateLike {
  title: string;
  stops: readonly TripStop[];
  home: TripStop | null;
  theme: ThemeMode;
  pace: PaceMode;
  speedScale: number;
  exportResolution: ExportResolution;
  exportFps: ExportFps;
}

const TOP_LEVEL_KEYS = new Set([
  "v",
  "title",
  "theme",
  "pace",
  "speedScale",
  "fps",
  "resolution",
  "home",
  "stops",
]);
const STOP_KEYS = new Set(["place", "month", "year", "roundTrip", "transport"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPaceMode(value: unknown): value is PaceMode {
  return value === "snappy" || value === "normal" || value === "cinematic";
}

function encodeBase64Url(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeBase64Url(value: string): string | null {
  const normalized = value.replace(/ /g, "+").replace(/-/g, "+").replace(/_/g, "/");
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(normalized)) return null;
  const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), "=");
  try {
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

export function tripSpecFromState(state: TripStateLike): TripSpec {
  const presetSpeed = PACE_SPEED_PRESETS[state.pace];
  const customSpeedScale = state.speedScale !== presetSpeed ? { speedScale: state.speedScale } : {};
  const home = state.home ? { home: formatPlace(state.home) } : {};
  return {
    v: TRIP_SPEC_VERSION,
    title: state.title.trim(),
    theme: state.theme,
    pace: state.pace,
    ...customSpeedScale,
    fps: state.exportFps,
    resolution: state.exportResolution,
    ...home,
    stops: state.stops.map((stop) => {
      const specStop: TripSpecStop = { place: formatPlace(stop) };
      if (stop.month !== undefined) specStop.month = stop.month;
      if (stop.year !== undefined) specStop.year = stop.year;
      if (stop.roundTrip === false) specStop.roundTrip = false;
      const transport = stopTransport(stop);
      if (transport !== "plane") specStop.transport = transport;
      return specStop;
    }),
  };
}

export function tripSpecToJson(spec: TripSpec): string {
  return `${JSON.stringify(spec, null, 2)}\n`;
}

export function encodeTripSpec(spec: TripSpec): string {
  return encodeBase64Url(JSON.stringify(spec));
}

export function buildShareUrl(spec: TripSpec, href: string): string {
  const url = new URL(href);
  url.search = "";
  url.hash = "";
  url.searchParams.set("trip", encodeTripSpec(spec));
  return url.toString();
}

export function parseTripSpec(input: unknown): TripSpecResult {
  if (!isRecord(input)) return { ok: false, errors: ["Trip spec must be a JSON object."] };

  const errors: string[] = [];
  const warnings: string[] = [];

  for (const key of Object.keys(input)) {
    if (!TOP_LEVEL_KEYS.has(key)) errors.push(`Unknown field "${key}".`);
  }

  if (input.v !== undefined && input.v !== TRIP_SPEC_VERSION) {
    errors.push(
      `v must be ${TRIP_SPEC_VERSION} (got ${JSON.stringify(input.v)}). This app only reads v${TRIP_SPEC_VERSION} trip specs.`,
    );
  }

  let title = DEFAULT_TRIP_TITLE;
  if (input.title !== undefined) {
    if (typeof input.title !== "string") {
      errors.push("title must be a string.");
    } else if (input.title.trim().length > TRIP_SPEC_TITLE_MAX) {
      errors.push(`title must be ${TRIP_SPEC_TITLE_MAX} characters or fewer.`);
    } else {
      title = input.title.trim();
    }
  }

  let theme: ThemeMode = "daylight";
  if (input.theme !== undefined) {
    if (input.theme === "daylight" || input.theme === "night") theme = input.theme;
    else errors.push('theme must be "daylight" or "night".');
  }

  let explicitPace: PaceMode | undefined;
  if (input.pace !== undefined) {
    if (isPaceMode(input.pace)) explicitPace = input.pace;
    else errors.push('pace must be "snappy", "normal", or "cinematic".');
  }

  let explicitSpeedScale: number | undefined;
  if (input.speedScale !== undefined) {
    if (typeof input.speedScale !== "number" || !Number.isFinite(input.speedScale)) {
      errors.push("speedScale must be a number between 0.5 and 4.");
    } else {
      const adjusted = Math.round(clampSpeedScale(input.speedScale) * 10) / 10;
      if (Math.abs(adjusted - input.speedScale) > 1e-9) {
        warnings.push(`speedScale ${input.speedScale} was adjusted to ${adjusted}.`);
      }
      explicitSpeedScale = adjusted;
    }
  }

  const matchedPace =
    explicitSpeedScale === undefined ? null : paceForSpeedScale(explicitSpeedScale);
  const pace = matchedPace ?? explicitPace ?? "normal";
  const speedScale = explicitSpeedScale ?? PACE_SPEED_PRESETS[pace];

  let fps: ExportFps = 30;
  if (input.fps !== undefined) {
    if (input.fps === 30 || input.fps === 60) fps = input.fps;
    else errors.push("fps must be 30 or 60.");
  }

  let exportResolution: ExportResolution = "1080p";
  if (input.resolution !== undefined) {
    if (input.resolution === "1080p" || input.resolution === "1440p") {
      exportResolution = input.resolution;
    } else {
      errors.push('resolution must be "1080p" or "1440p".');
    }
  }

  let home: LocationOption | null = null;
  if (input.home !== undefined) {
    if (typeof input.home !== "string" || input.home.trim().length === 0) {
      errors.push("home must be a non-empty place string.");
    } else {
      const homeMatch = resolvePlace(input.home);
      if (homeMatch.kind === "unknown") {
        const hints = homeMatch.suggestions.map((option) => `"${displayPlace(option)}"`).join(", ");
        const hintText = hints ? ` Did you mean ${hints}?` : "";
        errors.push(`home: unknown place "${input.home}".${hintText}`);
      } else if (homeMatch.kind === "ambiguous") {
        const candidates = homeMatch.candidates
          .map((option) => `${displayPlace(option)} [${option.id}]`)
          .join(", ");
        errors.push(`home: "${input.home}" is ambiguous. Use one of: ${candidates}.`);
      } else {
        home = homeMatch.location;
      }
    }
  }

  const stops: ResolvedTripStop[] = [];
  if (!Array.isArray(input.stops)) {
    errors.push('stops must be an array of place strings or {"place": ...} objects.');
  } else {
    input.stops.forEach((rawStop, index) => {
      const path = `stops[${index}]`;
      let rawPlace: unknown;
      let rawMonth: unknown;
      let rawYear: unknown;
      let rawRoundTrip: unknown;
      let rawTransport: unknown;

      if (typeof rawStop === "string") {
        rawPlace = rawStop;
      } else if (isRecord(rawStop)) {
        for (const key of Object.keys(rawStop)) {
          if (!STOP_KEYS.has(key)) errors.push(`${path}: unknown field "${key}".`);
        }
        rawPlace = rawStop.place;
        rawMonth = rawStop.month;
        rawYear = rawStop.year;
        rawRoundTrip = rawStop.roundTrip;
        rawTransport = rawStop.transport;
      } else {
        errors.push(`${path} must be a place string or an object with a "place" field.`);
        return;
      }

      if (typeof rawPlace !== "string" || rawPlace.trim().length === 0) {
        errors.push(`${path}.place must be a non-empty string.`);
        return;
      }

      const placeMatch = resolvePlace(rawPlace);
      if (placeMatch.kind === "unknown") {
        const hints = placeMatch.suggestions
          .map((option) => `"${displayPlace(option)}"`)
          .join(", ");
        const hintText = hints ? ` Did you mean ${hints}?` : "";
        errors.push(`${path}.place: unknown place "${rawPlace}".${hintText}`);
        return;
      }
      if (placeMatch.kind === "ambiguous") {
        const candidates = placeMatch.candidates
          .map((option) => `${displayPlace(option)} [${option.id}]`)
          .join(", ");
        errors.push(`${path}.place: "${rawPlace}" is ambiguous. Use one of: ${candidates}.`);
        return;
      }

      let month: number | undefined;
      if (rawMonth !== undefined) {
        if (
          typeof rawMonth === "number" &&
          Number.isInteger(rawMonth) &&
          rawMonth >= 1 &&
          rawMonth <= 12
        ) {
          month = rawMonth;
        } else {
          errors.push(`${path}.month must be an integer from 1 to 12.`);
        }
      }

      let year: number | undefined;
      if (rawYear !== undefined) {
        if (
          typeof rawYear === "number" &&
          Number.isInteger(rawYear) &&
          rawYear >= MIN_YEAR &&
          rawYear <= MAX_YEAR
        ) {
          year = rawYear;
        } else {
          errors.push(`${path}.year must be an integer from ${MIN_YEAR} to ${MAX_YEAR}.`);
        }
      }

      let roundTrip = true;
      if (rawRoundTrip !== undefined) {
        if (typeof rawRoundTrip !== "boolean") {
          errors.push(`${path}.roundTrip must be true or false.`);
        } else {
          roundTrip = rawRoundTrip;
        }
      }

      let transport: StopTransport = "plane";
      if (rawTransport !== undefined) {
        if (isStopTransport(rawTransport)) transport = rawTransport;
        else errors.push(`${path}.transport must be "plane", "car", or "train".`);
      }

      stops.push({
        location: placeMatch.location,
        ...(month !== undefined ? { month } : {}),
        ...(year !== undefined ? { year } : {}),
        ...(roundTrip === false ? { roundTrip: false } : {}),
        ...(transport !== "plane" ? { transport } : {}),
      });
    });
  }

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    trip: {
      title,
      theme,
      pace,
      speedScale,
      exportResolution,
      exportFps: fps,
      home,
      stops,
    },
    warnings,
  };
}

function tripFromLegacySearch(search: string): TripSpecResult | null {
  const legacy = parseLegacyStopsUrl(search);
  if (!legacy) return null;
  return {
    ok: true,
    trip: {
      title: legacy.title,
      theme: legacy.theme,
      pace: paceForSpeedScale(legacy.speedScale) ?? "normal",
      speedScale: legacy.speedScale,
      exportResolution: "1080p",
      exportFps: 30,
      home: null,
      stops: legacy.stops.map(({ location, name, country, month, year, transport }) => ({
        location,
        ...(name !== location.name || country !== location.country
          ? { label: { name, country } }
          : {}),
        ...(month !== undefined ? { month } : {}),
        ...(year !== undefined ? { year } : {}),
        ...(transport !== undefined ? { transport } : {}),
      })),
    },
    warnings: [],
  };
}

export function parseTripInput(input: string): TripSpecResult {
  const trimmed = input.trim();
  if (!trimmed) return { ok: false, errors: ["Paste a Flyby link or trip JSON."] };

  let tripValue: string | null = null;
  if (/^https?:\/\//i.test(trimmed)) {
    let url: URL;
    try {
      url = new URL(trimmed);
    } catch {
      return { ok: false, errors: ["That Flyby link is not a valid URL."] };
    }
    tripValue = url.searchParams.get("trip");
    if (tripValue === null) {
      const legacy = tripFromLegacySearch(url.search);
      if (legacy) return legacy;
      return { ok: false, errors: ['That link has no trip data (expected "?trip=...").'] };
    }
  } else if (
    trimmed.startsWith("?") ||
    trimmed.startsWith("trip=") ||
    trimmed.startsWith("stops=")
  ) {
    const query = trimmed.startsWith("?") ? trimmed.slice(1) : trimmed;
    const params = new URLSearchParams(query);
    const value = params.get("trip");
    if (value !== null) {
      tripValue = value;
    } else {
      const legacy = tripFromLegacySearch(query);
      if (legacy) return legacy;
      return { ok: false, errors: ['That link has no trip data (expected "?trip=...").'] };
    }
  } else {
    tripValue = trimmed;
  }

  const token = tripValue.trim();
  if (!token) return { ok: false, errors: ['The "trip" parameter is empty.'] };

  let jsonText: string;
  if (token.startsWith("{") || token.startsWith("[")) {
    jsonText = token;
  } else {
    const decoded = decodeBase64Url(token);
    if (decoded === null) {
      return { ok: false, errors: ["That doesn't look like trip JSON or a Flyby share link."] };
    }
    jsonText = decoded;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (error) {
    const detail = error instanceof Error && error.message ? ` ${error.message}` : "";
    return { ok: false, errors: [`Trip JSON is invalid.${detail}`] };
  }
  return parseTripSpec(parsed);
}
