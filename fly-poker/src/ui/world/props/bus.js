/** A tiny signal bus so the dealer, cards, and chips can cue each other without importing. */

const listeners = new Map();
const shared = { holdUntil: 0 };

export function on(name, fn) {
  if (!listeners.has(name)) listeners.set(name, new Set());
  listeners.get(name).add(fn);
  return () => listeners.get(name).delete(fn);
}

export function emit(name, data) {
  for (const fn of listeners.get(name) || []) fn(data);
}

export { shared };
