export interface ScrollMetrics {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}

export function isNearScrollBottom(metrics: ScrollMetrics, thresholdPx = 16): boolean {
  const distanceFromBottom = metrics.scrollHeight - metrics.scrollTop - metrics.clientHeight;
  return distanceFromBottom <= thresholdPx;
}

export function shouldInterruptAutoScrollOnWheel(deltaY: number): boolean {
  return Number.isFinite(deltaY) && deltaY < 0;
}

export function shouldInterruptAutoScrollOnUserScroll(
  prev: ScrollMetrics,
  next: ScrollMetrics,
  isProgrammatic: boolean,
  minUpwardDeltaPx = 4,
): boolean {
  if (isProgrammatic) return false;
  if (next.scrollHeight < prev.scrollHeight) return false;
  if (prev.scrollTop - next.scrollTop >= minUpwardDeltaPx && !isNearScrollBottom(next)) {
    return true;
  }
  return false;
}
