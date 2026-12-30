/**
 * Frame-rate independent animation jobs.
 * Progress comes from elapsed time. Every job's promise resolves: when the tab
 * is hidden, when frames stop arriving, or when a job throws.
 */

export const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t);
export const lerp = (a, b, t) => a + (b - a) * t;
/** 0..1 progress of `t` inside the window [a, b]. */
export const span = (t, a, b) => clamp01((t - a) / (b - a));

export const easeOut = (t) => 1 - (1 - clamp01(t)) ** 3;
export const easeIn = (t) => clamp01(t) ** 2;
export function easeInOut(t) {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
}
export function easeOutBack(t) {
  const x = clamp01(t);
  if (x === 0 || x === 1) return x;
  const c = 1.4;
  return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2;
}

/** Exponential approach that covers the same ground at any frame rate. */
export function damp(value, target, rate, dt) {
  return target + (value - target) * Math.exp(-rate * dt);
}

const motionQuery = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
export const reducedMotion = () => Boolean(motionQuery?.matches);

const browserNow = () => performance.now();
const browserHidden = () => Boolean(globalThis.document?.hidden);
const browserSchedule = (fn) => (globalThis.requestAnimationFrame
  ? globalThis.requestAnimationFrame(fn)
  : setTimeout(() => fn(browserNow()), 16));
const browserCancel = (h) => (globalThis.cancelAnimationFrame ? globalThis.cancelAnimationFrame(h) : clearTimeout(h));

const WATCHDOG_MS = 600;

export function createJobPump(opts = {}) {
  const now = opts.now || browserNow;
  const schedule = opts.schedule || browserSchedule;
  const cancel = opts.cancel || browserCancel;
  const hidden = opts.hidden || browserHidden;
  const later = opts.later || ((fn, ms) => setTimeout(fn, ms));
  const unlater = opts.unlater || ((h) => clearTimeout(h));
  let jobs = [];
  let handle = null;
  let dog = null;

  function apply(job, u) {
    if (job.broken) return;
    try {
      job.apply(u);
    } catch (error) {
      job.broken = true;
      console.warn('Animation step failed', error);
    }
  }

  function finish(job) {
    if (job.settled) return;
    job.settled = true;
    apply(job, 1);
    job.resolve();
  }

  function stop() {
    if (handle != null) cancel(handle);
    if (dog != null) unlater(dog);
    handle = null;
    dog = null;
  }

  function advance() {
    const t = now();
    const done = [];
    jobs = jobs.filter((job) => {
      if (t >= job.t0 + job.duration || job.broken) {
        done.push(job);
        return false;
      }
      if (t >= job.t0) apply(job, clamp01((t - job.t0) / job.duration));
      return true;
    });
    for (const job of done) finish(job);
  }

  function step() {
    handle = null;
    if (hidden()) {
      flush();
      return;
    }
    advance();
    if (!jobs.length) stop();
    else if (handle == null) handle = schedule(step);
  }

  function watch() {
    dog = null;
    if (hidden()) flush();
    else advance();
    if (!jobs.length) stop();
    else if (dog == null) dog = later(watch, WATCHDOG_MS);
  }

  /** Run `apply(u)` from 0 to 1. delay and duration are seconds. */
  function run({ delay = 0, duration = 0.4, apply: fn }) {
    return new Promise((resolve) => {
      const job = {
        t0: now() + Math.max(0, delay) * 1000,
        duration: Math.max(1, duration * 1000),
        apply: typeof fn === 'function' ? fn : () => {},
        resolve,
        settled: false,
        broken: false,
      };
      apply(job, 0);
      if (hidden() || duration <= 0 && delay <= 0) {
        finish(job);
        return;
      }
      jobs.push(job);
      if (handle == null) handle = schedule(step);
      if (dog == null) dog = later(watch, WATCHDOG_MS);
    });
  }

  function wait(seconds) {
    return run({ duration: seconds });
  }

  /** Jump every job to its end state and resolve it. */
  function flush() {
    stop();
    while (jobs.length) {
      const pending = jobs;
      jobs = [];
      for (const job of pending) finish(job);
    }
    stop();
  }

  const onVisibility = () => { if (hidden()) flush(); };
  if (!opts.hidden) globalThis.document?.addEventListener?.('visibilitychange', onVisibility);

  return {
    run,
    wait,
    flush,
    get size() { return jobs.length; },
    dispose() {
      flush();
      globalThis.document?.removeEventListener?.('visibilitychange', onVisibility);
    },
  };
}
