/** Pure decisions behind the HUD: which action leads, what to say, and when frames count as slow. */

export const SPEEDS = Object.freeze([
  { id: 'slow', label: '½×', name: 'Slow', ms: 1400 },
  { id: 'mid', label: '1×', name: 'Normal', ms: 700 },
  { id: 'fast', label: '2×', name: 'Fast', ms: 300 },
]);
export const DEFAULT_SPEED = SPEEDS[1];

export function nextSpeed(id) {
  const i = SPEEDS.findIndex((s) => s.id === id);
  return i < 0 ? DEFAULT_SPEED : SPEEDS[(i + 1) % SPEEDS.length];
}

/** No more hands can be dealt here: the session's hand limit is reached, or only one fly has chips. */
export function sessionOver(state) {
  return Boolean(state?.handNumber) && !state.handLive && !state.canDeal;
}

export function primaryAction(state, busy = false) {
  if (state?.handLive) return { kind: 'next', label: 'Next move', enabled: !busy };
  if (sessionOver(state)) return { kind: 'new', label: 'New table', enabled: !busy };
  return { kind: 'deal', label: state?.handNumber ? 'Next hand' : 'Deal', enabled: Boolean(state?.canDeal) && !busy };
}

export function streetLabel(state) {
  if (state?.handLive) {
    const s = String(state.street || 'Hand');
    return s[0].toUpperCase() + s.slice(1);
  }
  if (!state?.handNumber) return 'Ready';
  return state.canDeal ? 'Hand over' : 'Session over';
}

/** How the player's bets went across the session. Amounts are in cents. */
export function sessionRecap({ bets = 0, paid = 0, net = 0 } = {}) {
  if (!bets) return 'No bets this session';
  const sum = Math.abs(net) / 100;
  const dollars = `$${sum.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(sum) ? 0 : 2, maximumFractionDigits: 2 })}`;
  const result = net > 0 ? `Up ${dollars}` : net < 0 ? `Down ${dollars}` : 'Broke even';
  return `${result} · ${paid} of ${bets} ${bets === 1 ? 'bet' : 'bets'} paid`;
}

export function winnerSummary(state) {
  const s = state?.lastSettlement;
  if (state?.handLive || !s?.winners?.length) return null;
  const nameOf = (w) => w.name || state.seats?.find((seat) => seat.id === w.id)?.name || w.id;
  const handName = s.winners.find((w) => w.handName)?.handName;
  return {
    hand: s.handNumber,
    ids: s.winners.map((w) => w.id),
    names: s.winners.map(nameOf).join(' & '),
    verb: s.winners.length > 1 ? 'split' : 'wins',
    amount: s.winners.reduce((sum, w) => sum + (w.amount || 0), 0),
    detail: handName || (s.showdown ? 'Showdown' : 'Everyone else folded'),
  };
}

/** What the header says at the public table, where nobody deals by hand. */
export function sharedTableWords(state) {
  if (state?.handLive) return { street: streetLabel(state), sub: turnLine(state) || 'Hand in play' };
  const won = winnerSummary(state);
  if (won) return { street: 'Hand over', sub: `${won.names} ${won.verb} · next hand soon` };
  return { street: 'Place bets', sub: 'Pick a fly before the deal' };
}

export function seatStatus(seat, state, winnerIds = []) {
  if (winnerIds.includes(seat.id)) return 'Winner';
  if (seat.sittingOut) return 'Out';
  if (seat.allIn) return 'All in';
  if (seat.stack === 0) return 'Out';
  if (seat.folded) return 'Folded';
  if (state?.handLive && seat.isActor) return 'To act';
  return '';
}

/** The betting controls already say whether bets are open, so only trouble earns a line. */
export function keepBetline(phase, text) {
  if (!text) return false;
  return phase === 'offline' || /^could not/i.test(text);
}

/** Feed frames-per-second samples. Brief bursts are ignored; a 30 Hz cap is treated as healthy. */
export function createFpsGuard({ low = 34, high = 48, enter = 3, leave = 12, warmup = 10 } = {}) {
  let seen = 0;
  let run = 0;
  let recover = 0;
  let cap30 = 0;
  let saw60 = false;
  const guard = {
    slow: false,
    sample(fps) {
      if (fps >= 45) saw60 = true;
      if (fps >= 27 && fps <= 33) cap30 = Math.min(12, cap30 + 1);
      else if (fps >= 40) cap30 = Math.max(0, cap30 - 1);
      const capped = cap30 >= 6 || !saw60;
      const lo = capped ? 24 : low;
      const hi = capped ? 28 : high;
      if (++seen <= warmup) return guard.slow;
      if (!guard.slow) {
        run = fps < lo ? run + 1 : 0;
        if (run >= enter) { guard.slow = true; run = 0; recover = 0; }
      } else {
        recover = fps > hi ? recover + 1 : 0;
        if (recover >= leave) { guard.slow = false; recover = 0; }
      }
      return guard.slow;
    },
  };
  return guard;
}

/** Only a real hand name: betting.js quotes this after "won with". */
export function winningHand(settlement) {
  if (!settlement?.showdown) return '';
  return settlement.winners?.find((w) => w.handName)?.handName || '';
}

export function turnLine(state) {
  const actor = state?.seats?.find((seat) => seat.isActor);
  if (actor) return `${actor.name} to act`;
  const won = winnerSummary(state);
  return won ? `${won.names} ${won.verb}` : '';
}
