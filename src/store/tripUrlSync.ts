import { buildTripSearch, parseTripUrl, type TripUrlState } from "@/store/tripUrl";
import { useTripStore, type TripStore } from "@/store/useTripStore";

function tripStateFromStore(state: TripStore): TripUrlState {
  return {
    title: state.title,
    stops: state.stops,
    theme: state.theme,
    speedScale: state.speedScale,
  };
}

function applyUrlToStore(): void {
  const snapshot = parseTripUrl(window.location.search);
  if (!snapshot) return;
  const current = tripStateFromStore(useTripStore.getState());
  if (buildTripSearch(snapshot) === buildTripSearch(current)) return;
  useTripStore.getState().applyTripState(snapshot);
}

function writeStoreToUrl(): void {
  const search = buildTripSearch(
    tripStateFromStore(useTripStore.getState()),
    window.location.search,
  );
  if (window.location.search === search) return;
  const next = `${window.location.pathname}${search}${window.location.hash}`;
  window.history.replaceState(window.history.state, "", next);
}

export function startTripUrlSync(): () => void {
  if (typeof window === "undefined") return () => {};

  applyUrlToStore();
  writeStoreToUrl();

  const unsubscribe = useTripStore.subscribe((state, previous) => {
    if (
      state.title === previous.title &&
      state.stops === previous.stops &&
      state.theme === previous.theme &&
      state.speedScale === previous.speedScale
    ) {
      return;
    }
    writeStoreToUrl();
  });

  const handlePopState = () => {
    applyUrlToStore();
    writeStoreToUrl();
  };
  window.addEventListener("popstate", handlePopState);

  return () => {
    unsubscribe();
    window.removeEventListener("popstate", handlePopState);
  };
}
