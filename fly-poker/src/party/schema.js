/**
 * Party wire protocol. Clients send intents; the authority answers with messages.
 * Every state message carries the full public room, so any one of them resyncs a client.
 * See docs/MULTIPLAYER.md.
 */
export const PROTOCOL = 1;

export const MSG = Object.freeze({
  // client -> authority
  START: 'start',     // host only: begin a match, or a rematch from the end screen
  ADD_BOT: 'addBot',  // host only, in the lobby
  BET: 'bet',         // { round, flyId } or { round, legs: [{ flyId, stake }] }
  SLIP: 'slip',       // { round, legs } held until lock or the timer
  MODE: 'mode',       // host only, outside a running match: { mode }
  FINISH: 'finish',   // host only: end an endless match
  SKIP: 'skip',       // end the halftime break early when playing alone with bots
  // authority -> client, each with { room }
  LOBBY: 'lobby',
  ROUND: 'round',
  LOCK: 'lock',
  SETTLE: 'settle',
  END: 'end',
  // authority -> client
  ERROR: 'error',     // { error }
  CLOSED: 'closed',   // { reason }
});

const STATE = new Set([MSG.LOBBY, MSG.ROUND, MSG.LOCK, MSG.SETTLE, MSG.END]);
const ok = { ok: true };
const bad = (error) => ({ ok: false, error });
const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

export function validateIntent(msg) {
  if (!isObj(msg)) return bad('message must be an object');
  if (msg.type === MSG.START || msg.type === MSG.ADD_BOT || msg.type === MSG.SKIP || msg.type === MSG.FINISH) return ok;
  if (msg.type === MSG.MODE) return msg.mode === 'traditional' || msg.mode === 'endless' ? ok : bad('unknown mode');
  if (msg.type === MSG.BET || msg.type === MSG.SLIP) {
    if (!Number.isInteger(msg.round) || msg.round < 1) return bad('bet needs a round');
    if (msg.legs !== undefined || msg.type === MSG.SLIP) {
      if (!Array.isArray(msg.legs) || msg.legs.length > 12) return bad('bet needs a slip');
      return msg.legs.every((l) => isObj(l) && typeof l.flyId === 'string' && Number.isInteger(l.stake) && l.stake > 0) ? ok : bad('bad slip');
    }
    if (typeof msg.flyId !== 'string' || !msg.flyId) return bad('bet needs a fly');
    return ok;
  }
  return bad('unknown intent');
}

export function validateMessage(msg) {
  if (!isObj(msg)) return bad('message must be an object');
  if (msg.v !== PROTOCOL) return bad('unsupported protocol');
  if (STATE.has(msg.type)) return isObj(msg.room) && Array.isArray(msg.room.members) ? ok : bad('missing room');
  if (msg.type === MSG.ERROR || msg.type === MSG.CLOSED) return ok;
  return bad('unknown type');
}

export const message = (type, body) => ({ v: PROTOCOL, type, ...body });

export function cleanName(value, fallback = 'Guest') {
  const name = String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 14);
  return name || fallback;
}
