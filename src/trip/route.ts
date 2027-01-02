import { createStopId, type LocationOption, type TripStop } from "@/types";

export function tripStopFromLocation(location: LocationOption): TripStop {
  return {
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
}

export interface RoutePlan {
  /** Stops in playback order, including home departures/returns when a home city is set. */
  stops: TripStop[];
  /** Playback stop index → destination list index, or -1 for a home waypoint. */
  destinationIndexByStopIndex: number[];
  /** Destination list index → playback stop index. */
  stopIndexByDestinationIndex: number[];
}

export function stopReturnsHome(stop: Pick<TripStop, "roundTrip">): boolean {
  return stop.roundTrip !== false;
}

export function buildRoutePlan(
  destinations: readonly TripStop[],
  home: TripStop | null | undefined,
): RoutePlan {
  if (destinations.length === 0) {
    return { stops: [], destinationIndexByStopIndex: [], stopIndexByDestinationIndex: [] };
  }

  if (!home) {
    return {
      stops: [...destinations],
      destinationIndexByStopIndex: destinations.map((_, index) => index),
      stopIndexByDestinationIndex: destinations.map((_, index) => index),
    };
  }

  const stops: TripStop[] = [];
  const destinationIndexByStopIndex: number[] = [];
  const stopIndexByDestinationIndex: number[] = destinations.map(() => -1);

  const pushStop = (stop: TripStop, destinationIndex: number) => {
    if (destinationIndex >= 0) stopIndexByDestinationIndex[destinationIndex] = stops.length;
    stops.push(stop);
    destinationIndexByStopIndex.push(destinationIndex);
  };

  pushStop(home, -1);
  destinations.forEach((destination, index) => {
    pushStop(destination, index);
    if (stopReturnsHome(destination)) pushStop(home, -1);
  });

  return { stops, destinationIndexByStopIndex, stopIndexByDestinationIndex };
}
