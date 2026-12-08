export const NEARBY_FIRST_RECHECK_MS = 6000;
export const NEARBY_STEADY_REFRESH_MS = 30000;

type Availability = {
  canRefresh(): boolean;
  subscribe(listener: () => void): () => void;
};

export function startNearbyRefreshLoop({
  availability,
  refresh,
  pause,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}: {
  availability: Availability;
  refresh(): void;
  pause(): void;
  setTimer?: typeof setTimeout;
  clearTimer?: typeof clearTimeout;
}) {
  let enabled = false;
  let usedEarlyRecheck = false;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function cancelTimer() {
    if (timer !== undefined) clearTimer(timer);
    timer = undefined;
  }

  function tick() {
    timer = undefined;
    if (stopped) return;
    if (!availability.canRefresh()) {
      onAvailabilityChange();
      return;
    }
    usedEarlyRecheck = true;
    refresh();
    if (enabled && !stopped) timer = setTimer(tick, NEARBY_STEADY_REFRESH_MS);
  }

  function onAvailabilityChange() {
    if (stopped) return;
    const next = availability.canRefresh();
    if (next === enabled) return;
    enabled = next;
    if (!enabled) {
      cancelTimer();
      pause();
      return;
    }
    refresh();
    if (enabled && !stopped) {
      timer = setTimer(tick, usedEarlyRecheck ? NEARBY_STEADY_REFRESH_MS : NEARBY_FIRST_RECHECK_MS);
    }
  }

  const unsubscribe = availability.subscribe(onAvailabilityChange);
  onAvailabilityChange();
  return () => {
    stopped = true;
    enabled = false;
    cancelTimer();
    unsubscribe();
    pause();
  };
}
