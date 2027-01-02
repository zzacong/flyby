import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";

import { SAMPLE_STOPS } from "@/data/locations";
import { tripStopFromLocation } from "@/trip/route";
import type { ResolvedTrip } from "@/trip/spec";
import {
  clampSpeedScale,
  createStopId,
  DEFAULT_TRIP_TITLE,
  isStopTransport,
  PACE_SPEED_PRESETS,
  paceForSpeedScale,
  stopTransport,
} from "@/types";
import type {
  ExportFps,
  ExportResolution,
  LocationOption,
  PaceMode,
  StopTransport,
  ThemeMode,
  TripStop,
} from "@/types";

export const TRIP_STORAGE_KEY = "flyby-trip-v1";

export interface TripStore {
  title: string;
  stops: TripStop[];
  home: TripStop | null;
  theme: ThemeMode;
  pace: PaceMode;
  speedScale: number;
  showSafeZones: boolean;
  exportResolution: ExportResolution;
  exportFps: ExportFps;
  setTitle: (title: string) => void;
  setHome: (location: LocationOption | null) => void;
  setStopRoundTrip: (id: string, roundTrip: boolean) => void;
  addStop: (location: LocationOption) => TripStop;
  removeStop: (id: string) => void;
  reorderStops: (fromIndex: number, toIndex: number) => void;
  updateStopTime: (id: string, time: { month?: number; year?: number }) => void;
  setStopTransport: (id: string, transport: StopTransport) => void;
  setAllStopTransports: (transport: StopTransport) => void;
  replaceStopLocation: (id: string, location: LocationOption) => void;
  setTheme: (theme: ThemeMode) => void;
  setPace: (pace: PaceMode) => void;
  setSpeedScale: (scale: number) => void;
  setShowSafeZones: (show: boolean) => void;
  setExportResolution: (resolution: ExportResolution) => void;
  setExportFps: (fps: ExportFps) => void;
  applyTrip: (trip: ResolvedTrip) => void;
  loadSample: () => void;
  clearStops: () => void;
}

const memoryStorage: StateStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};

function getStorage(): StateStorage {
  if (typeof window === "undefined") return memoryStorage;
  try {
    return window.localStorage;
  } catch {
    return memoryStorage;
  }
}

function cloneSampleStops(): TripStop[] {
  return SAMPLE_STOPS.map((stop) => ({ ...stop }));
}

export const useTripStore = create<TripStore>()(
  persist(
    (set, get) => ({
      title: DEFAULT_TRIP_TITLE,
      stops: cloneSampleStops(),
      home: null,
      theme: "daylight",
      pace: "normal",
      speedScale: 1,
      showSafeZones: false,
      exportResolution: "1080p",
      exportFps: 30,

      setTitle: (title) => set({ title }),
      setHome: (location) => set({ home: location ? tripStopFromLocation(location) : null }),
      setStopRoundTrip: (id, roundTrip) =>
        set((state) => {
          if (!state.stops.some((stop) => stop.id === id)) return state;
          return {
            stops: state.stops.map((stop) => {
              if (stop.id !== id) return stop;
              const next: TripStop = { ...stop };
              if (roundTrip) delete next.roundTrip;
              else next.roundTrip = false;
              return next;
            }),
          };
        }),

      addStop: (location) => {
        const previous = get().stops.at(-1);
        const inherited = previous ? stopTransport(previous) : "plane";
        const stop: TripStop = {
          id: createStopId(),
          locationId: location.id,
          name: location.name,
          country: location.country,
          countryCode: location.countryCode,
          isoNumeric: location.isoNumeric,
          flag: location.flag,
          lat: location.lat,
          lng: location.lng,
          isCity: location.isCity,
        };
        if (inherited !== "plane") stop.transport = inherited;
        set((state) => ({ stops: [...state.stops, stop] }));
        return stop;
      },

      removeStop: (id) =>
        set((state) => {
          if (!state.stops.some((stop) => stop.id === id)) return state;
          return { stops: state.stops.filter((stop) => stop.id !== id) };
        }),

      reorderStops: (fromIndex, toIndex) =>
        set((state) => {
          const { stops } = state;
          if (
            fromIndex === toIndex ||
            !Number.isInteger(fromIndex) ||
            !Number.isInteger(toIndex) ||
            fromIndex < 0 ||
            toIndex < 0 ||
            fromIndex >= stops.length ||
            toIndex >= stops.length
          ) {
            return state;
          }
          const next = [...stops];
          const [moved] = next.splice(fromIndex, 1);
          if (!moved) return state;
          next.splice(toIndex, 0, moved);
          return { stops: next };
        }),

      updateStopTime: (id, time) =>
        set((state) => ({
          stops: state.stops.map((stop) => {
            if (stop.id !== id) return stop;
            const next: TripStop = { ...stop };
            if ("month" in time) {
              if (time.month === undefined) delete next.month;
              else next.month = time.month;
            }
            if ("year" in time) {
              if (time.year === undefined) delete next.year;
              else next.year = time.year;
            }
            return next;
          }),
        })),

      setStopTransport: (id, transport) =>
        set((state) => {
          const requested = isStopTransport(transport) ? transport : "plane";
          const current = state.stops.find((stop) => stop.id === id);
          if (!current || stopTransport(current) === requested) return state;
          return {
            stops: state.stops.map((stop) => {
              if (stop.id !== id) return stop;
              const next: TripStop = { ...stop };
              if (requested === "plane") delete next.transport;
              else next.transport = requested;
              return next;
            }),
          };
        }),

      setAllStopTransports: (transport) =>
        set((state) => {
          const requested = isStopTransport(transport) ? transport : "plane";
          if (state.stops.every((stop) => stopTransport(stop) === requested)) return state;
          return {
            stops: state.stops.map((stop) => {
              const next: TripStop = { ...stop };
              if (requested === "plane") delete next.transport;
              else next.transport = requested;
              return next;
            }),
          };
        }),

      replaceStopLocation: (id, location) =>
        set((state) => {
          if (!state.stops.some((stop) => stop.id === id)) return state;
          return {
            stops: state.stops.map((stop) =>
              stop.id === id
                ? {
                    ...stop,
                    locationId: location.id,
                    name: location.name,
                    country: location.country,
                    countryCode: location.countryCode,
                    isoNumeric: location.isoNumeric,
                    flag: location.flag,
                    lat: location.lat,
                    lng: location.lng,
                    isCity: location.isCity,
                  }
                : stop,
            ),
          };
        }),

      setTheme: (theme) => set({ theme }),
      setPace: (pace) => set({ pace, speedScale: PACE_SPEED_PRESETS[pace] }),
      setSpeedScale: (scale) => {
        const next = Math.round(clampSpeedScale(scale) * 10) / 10;
        const matched = paceForSpeedScale(next);
        set((state) => ({ speedScale: next, pace: matched ?? state.pace }));
      },
      setShowSafeZones: (showSafeZones) => set({ showSafeZones }),
      setExportResolution: (exportResolution) => set({ exportResolution }),
      setExportFps: (exportFps) => set({ exportFps }),

      applyTrip: (trip) =>
        set({
          title: trip.title,
          stops: trip.stops.map(({ location, month, year, roundTrip, transport, label }) => {
            const stop: TripStop = {
              id: createStopId(),
              locationId: location.id,
              name: label?.name ?? location.name,
              country: label?.country ?? location.country,
              countryCode: location.countryCode,
              isoNumeric: location.isoNumeric,
              flag: location.flag,
              lat: location.lat,
              lng: location.lng,
              isCity: location.isCity,
            };
            if (month !== undefined) stop.month = month;
            if (year !== undefined) stop.year = year;
            if (roundTrip === false) stop.roundTrip = false;
            if (transport !== undefined && transport !== "plane") stop.transport = transport;
            return stop;
          }),
          home: trip.home ? tripStopFromLocation(trip.home) : null,
          theme: trip.theme,
          pace: trip.pace,
          speedScale: trip.speedScale,
          exportResolution: trip.exportResolution,
          exportFps: trip.exportFps,
        }),

      loadSample: () =>
        set({
          title: DEFAULT_TRIP_TITLE,
          stops: cloneSampleStops(),
          home: null,
        }),

      clearStops: () => set({ stops: [] }),
    }),
    {
      name: TRIP_STORAGE_KEY,
      storage: createJSONStorage(getStorage),
      // Server-rendered and first client-rendered markup must start from the same
      // default state; App rehydrates from localStorage in its mount ref callback.
      skipHydration: true,
      partialize: (state) => ({
        title: state.title,
        stops: state.stops,
        home: state.home,
        theme: state.theme,
        pace: state.pace,
        speedScale: state.speedScale,
        exportResolution: state.exportResolution,
        exportFps: state.exportFps,
      }),
    },
  ),
);
