/** Picks a public lobby for a player without a room code. */

const MAX_REPLAY = 200; // a newcomer replays every finished round, so older endless rooms stop taking them

/** `rooms` is [{ mode, humans, running, round }]. Returns one of them, or null to open a new one. */
export function pickLobby(rooms, mode, size, rand = Math.random) {
  const fits = rooms.filter((r) => r.mode === mode && r.humans > 0 && r.humans < size
    && (!r.running || (mode === 'endless' && r.round < MAX_REPLAY)));
  if (!fits.length) return null;
  const waiting = fits.filter((r) => !r.running);
  const pool = waiting.length ? waiting : fits;
  return pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))];
}
