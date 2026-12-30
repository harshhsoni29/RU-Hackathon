/** 4-letter room codes. Ambiguous glyphs I, O, 0, and 1 are left out. */

export const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

export function makeRoomCode(rand = Math.random) {
  let code = '';
  for (let i = 0; i < 4; i++) {
    const n = Math.floor(rand() * ROOM_ALPHABET.length);
    code += ROOM_ALPHABET[Math.max(0, Math.min(ROOM_ALPHABET.length - 1, n))];
  }
  return code;
}

export function normalizeRoomCode(value) {
  const code = String(value || '').trim().toUpperCase();
  return isRoomCode(code) ? code : null;
}

export function isRoomCode(value) {
  return typeof value === 'string' && value.length === 4 && [...value].every((ch) => ROOM_ALPHABET.includes(ch));
}

export function roomFromSearch(search) {
  const raw = String(search || '');
  const params = new URLSearchParams(raw.startsWith('?') ? raw.slice(1) : raw);
  return normalizeRoomCode(params.get('room'));
}

export function roomLink(code, loc = globalThis.location) {
  const normalized = normalizeRoomCode(code);
  if (!normalized) throw new Error('bad room code');
  const origin = loc?.origin || '';
  const path = loc?.pathname || '/';
  return `${origin}${path}?room=${normalized}`;
}
