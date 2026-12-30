/**
 * A clock that does not fire on its own. The server stores timer deadlines and
 * calls `tick()` on each request, so a room can move between processes.
 */
export function createStoreClock(now = () => Date.now()) {
  const timers = new Map();
  let nextId = 1;

  return {
    now,
    after(ms, fn) {
      const id = nextId++;
      timers.set(id, { at: now() + ms, fn });
      return id;
    },
    cancel(id) { timers.delete(id); },
    clear() { timers.clear(); },
    pause() {},
    resume() {},
    tick() {
      for (let n = 0; n < 64; n++) {
        const due = [...timers.entries()].filter(([, timer]) => timer.at <= now()).sort((a, b) => a[1].at - b[1].at);
        if (!due.length) return;
        for (const [id, timer] of due) {
          if (!timers.has(id)) continue;
          timers.delete(id);
          timer.fn();
        }
      }
    },
    snapshot() {
      return { nextId, timers: [...timers.entries()].map(([id, timer]) => ({ id, at: timer.at })) };
    },
    restore(snap, bind) {
      timers.clear();
      nextId = snap?.nextId || 1;
      for (const row of snap?.timers || []) {
        const fn = bind(row.id);
        if (typeof fn !== 'function') continue;
        const at = Number.isFinite(row.at) ? row.at : now() + Math.max(0, row.left || 0);
        timers.set(row.id, { at, fn });
        if (row.id >= nextId) nextId = row.id + 1;
      }
    },
  };
}

/** A pausable timer set. The room host schedules everything through one of these. */
export function createClock(now = () => Date.now()) {
  const timers = new Map();
  let nextId = 1;
  let offset = 0;
  let pausedAt = null;

  const time = () => (pausedAt ?? now()) - offset;

  function arm(id, timer) {
    timer.handle = setTimeout(() => {
      timers.delete(id);
      timer.fn();
    }, Math.max(0, timer.at - time()));
  }

  return {
    now: time,
    after(ms, fn) {
      const id = nextId++;
      const timer = { at: time() + ms, fn, handle: 0 };
      timers.set(id, timer);
      if (pausedAt == null) arm(id, timer);
      return id;
    },
    cancel(id) {
      const timer = timers.get(id);
      if (!timer) return;
      clearTimeout(timer.handle);
      timers.delete(id);
    },
    clear() {
      for (const timer of timers.values()) clearTimeout(timer.handle);
      timers.clear();
    },
    pause() {
      if (pausedAt != null) return;
      pausedAt = now();
      for (const timer of timers.values()) clearTimeout(timer.handle);
    },
    resume() {
      if (pausedAt == null) return;
      offset += now() - pausedAt;
      pausedAt = null;
      for (const [id, timer] of timers) arm(id, timer);
    },
  };
}
