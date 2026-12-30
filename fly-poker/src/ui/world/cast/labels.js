/** Pure rules for action words and screen placement of labels. */

/** `weight` ranks how loudly a word speaks; `amount` shows the chips involved. */
export const EMOTE_WORD = {
  check: { text: 'Checked', weight: 0 },
  call: { text: 'Called', weight: 1, amount: true },
  bet: { text: 'Bet!', weight: 2, amount: true },
  raise: { text: 'Raise!', weight: 3, amount: true },
  allin: { text: 'All-in!', weight: 4 },
  fold: { text: 'Folded', weight: 0 },
  win: { text: 'Won!', weight: 5, amount: true },
  bust: { text: 'Busted', weight: 1 },
};

const ALIAS = { folded: 'fold', out: 'fold', won: 'win', 'all-in': 'allin' };

export function emoteKind(value) {
  if (value == null || value === '') return '';
  const kind = ALIAS[value] || value;
  return Object.hasOwn(EMOTE_WORD, kind) ? kind : '';
}

const sameHand = (ev, state) => state.handNumber == null || ev.handNumber == null || ev.handNumber === state.handNumber;

export function lastEvent(state) {
  const ev = state?.lastActions?.at?.(-1);
  return ev && sameHand(ev, state) ? ev : null;
}

/** This fly's latest action that still matters on the current street. */
export function eventFor(state, id) {
  const events = state?.lastActions || [];
  for (let i = events.length - 1; i >= 0; i--) {
    const ev = events[i];
    if (!sameHand(ev, state)) return null;
    if (ev.flyId !== id) continue;
    const stale = state.handLive && state.street && ev.street && ev.street !== state.street && i !== events.length - 1;
    return stale ? null : ev;
  }
  return null;
}

/** Folded, sitting out, or busted. A live all-in fly is still in. */
export function isOut(row, handLive) {
  if (!row) return false;
  if (row.folded || row.sittingOut) return true;
  return !(Number(row.stack) > 0) && !(handLive && row.allIn);
}

/** Folded, sitting out, or busted flies fade on the felt. */
export function flyMeshFaded(row, handLive) {
  return isOut(row, handLive);
}

/** Bust beats a win, a win beats the action. */
export function reactionFor(id, row, winners, state, forced = '') {
  const allIn = Boolean(row?.allIn && state?.handLive);
  if (row && Number(row.stack) === 0 && !allIn) return 'bust';
  if (winners?.has?.(id)) return 'win';
  if (allIn) return 'allin';
  if (forced === 'win' || forced === 'bust') return forced;
  if (row && (row.folded || row.sittingOut)) return 'fold';
  if (state?.lastActions) {
    if (!state.handLive) return '';
    const ev = eventFor(state, id);
    return ev ? (ev.allIn ? 'allin' : emoteKind(ev.action)) : '';
  }
  return forced;
}

export function amountFor(id, kind, state) {
  if (!EMOTE_WORD[kind]?.amount) return '';
  if (kind === 'win') {
    const w = state?.lastSettlement?.winners?.find((x) => x.id === id);
    return w?.amount ? `+${w.amount}` : '';
  }
  const ev = eventFor(state, id);
  const n = kind === 'raise' ? ev?.raiseTo ?? ev?.amount : ev?.amount;
  return n ? String(n) : '';
}

export function labelScale(distance, width, height) {
  const base = Math.min(0.92, Math.max(0.68, Math.min(width / 1500, height / 960)));
  const depth = Math.min(1.04, Math.max(0.86, (11 / Math.max(1, distance)) ** 0.28));
  return Math.round(Math.min(1.02, Math.max(0.64, base * depth)) * 50) / 50;
}

const overlaps = (a, b, gap) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

function overlapArea(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * Place boxes (top-left x, y) inside bounds without overlap. Higher `priority`
 * goes first and keeps its spot. Each later box takes the nearest free spot
 * beside the boxes already placed. `prefer` {dx, dy} breaks ties.
 */
export function layoutLabels(boxes, bounds, obstacles = [], gap = 4) {
  const clampX = (x, w) => Math.max(bounds.left, Math.min(bounds.right - w, x));
  const clampY = (y, h) => Math.max(bounds.top, Math.min(bounds.bottom - h, y));
  const placed = obstacles.slice();
  const out = new Array(boxes.length);
  const order = boxes.map((b, i) => i).sort((i, j) => (boxes[j].priority || 0) - (boxes[i].priority || 0) || i - j);

  for (const i of order) {
    const b = boxes[i];
    const x0 = clampX(b.x, b.w);
    const y0 = clampY(b.y, b.h);
    const probe = { x: x0, y: y0, w: b.w, h: b.h };
    const free = (x, y) => {
      probe.x = x; probe.y = y;
      for (const p of placed) if (overlaps(probe, p, gap - 0.01)) return false;
      return true;
    };
    let best = { x: x0, y: y0 };
    if (!free(x0, y0)) {
      const xs = [x0];
      const ys = [y0];
      for (const p of placed) {
        xs.push(clampX(p.x - b.w - gap, b.w), clampX(p.x + p.w + gap, b.w));
        ys.push(clampY(p.y - b.h - gap, b.h), clampY(p.y + p.h + gap, b.h));
      }
      let bestCost = Infinity;
      let fallback = null;
      let fallbackCost = Infinity;
      for (const x of xs) {
        for (const y of ys) {
          const dx = x - x0;
          const dy = y - y0;
          // Sideways drift costs more, so a label stays over its fly.
          let cost = Math.hypot(dx * 2.1, dy * 1.15);
          if (b.prefer && (dx * b.prefer.dx + dy * b.prefer.dy) < 0) cost *= 1.3;
          if (cost >= bestCost) continue;
          if (free(x, y)) {
            bestCost = cost;
            best = { x, y };
          } else if (bestCost === Infinity) {
            let area = cost;
            for (const p of placed) area += overlapArea(probe, p) * 10;
            if (area < fallbackCost) { fallbackCost = area; fallback = { x, y }; }
          }
        }
      }
      if (bestCost === Infinity && fallback) best = fallback;
    }
    const box = { ...b, x: best.x, y: best.y };
    placed.push(box);
    out[i] = box;
  }
  return out;
}
