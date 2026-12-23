/**
 * The window's clock, for a test that cannot wait as long as the package does.
 * The package takes the timers and the time when it loads, so a test file has
 * to import this module before the package.
 */
const { setTimeout: pageTimeout } = window;
const pageTime = performance.now.bind(performance);
let speed = 1;
let changedAt = 0;
let shown = 0;

window.setTimeout = ((run: () => void, delay = 0) =>
  pageTimeout(run, delay / speed)) as typeof window.setTimeout;
performance.now = () => shown + (pageTime() - changedAt) * speed;

/** Runs the clock `times` as fast from now on, without a jump in its time. */
export function speedUpClock(times: number): void {
  shown = performance.now();
  changedAt = pageTime();
  speed = times;
}
