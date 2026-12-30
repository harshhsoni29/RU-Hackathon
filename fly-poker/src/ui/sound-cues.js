/** Which UI SFX cue each game moment gets. Pure, so tests can read it. */

export const CUES = {
  tap: 'press', select: 'select', open: 'open', close: 'close', expand: 'expand', collapse: 'collapse',
  next: 'skip-next', prev: 'skip-previous', enter: 'start', shuffle: 'reorder', play: 'play', pause: 'pause',
  speed: 'seek', view: 'swipe', reset: 'retry', soundOn: 'toggle-on', error: 'error',
  stake: 'add-to-cart', unstake: 'remove-from-cart', rebuy: 'refund', offer: 'notification',
  deal: 'swipe', card: 'snap', check: 'release', call: 'drop', bet: 'snap', raise: 'double-click', allin: 'warning', fold: 'deselect',
  pot: 'receive', won: 'reward', lost: 'sleep',
  join: 'connect', leave: 'disconnect', copy: 'copy', lock: 'lock', hurry: 'focus',
  round: 'queued', finale: 'mention', streak: 'streak', longshot: 'bonus', boost: 'level-up',
  halftime: 'checkpoint', victory: 'achievement', finish: 'complete',
};

/** Table chatter sits under the player's own controls. */
export const QUIET = new Set(['check', 'call', 'bet', 'raise', 'fold', 'card', 'allin', 'deal']);

export function actionCue(action) {
  if (!action?.action) return null;
  if (action.allIn) return 'allin';
  return ['check', 'call', 'bet', 'raise', 'fold'].includes(action.action) ? action.action : null;
}

/** The one sound for a change in a party room. */
export function roomCue(before, after, me) {
  if (!after) return null;
  if (!before) return after.match ? 'enter' : 'join';
  const a = before.match;
  const b = after.match;
  if (!b) return after.members.length > before.members.length ? 'join' : null;
  if (!a || before.matchNo !== after.matchNo) return 'enter';
  const was = a.players.find((p) => p.id === me);
  const mine = b.players.find((p) => p.id === me);
  if (b.round !== a.round) return b.mode !== 'endless' && b.round === b.rounds ? 'finale' : 'round';
  if (b.phase === 'betting') return mine?.bet && !was?.bet ? 'lock' : null;
  if (a.phase === b.phase || (b.phase !== 'settled' && b.phase !== 'over')) return null;
  if (b.endReason === 'ended') return null;
  const res = b.last?.rows.find((r) => r.id === me);
  if (!res) return 'pot';
  if (!(res.paid > 0) || (res.legs > 1 && res.paid <= res.stake)) return 'lost';
  const odds = b.odds.find((o) => o.id === res.flyId)?.odds || 0;
  if (odds >= b.underdogOdds) return 'longshot';
  if (res.bonus) return 'boost';
  return mine?.streak > 1 ? 'streak' : 'won';
}

export function screenCue(name, room, me) {
  if (name === 'half') return 'halftime';
  if (name === 'end') return room?.match?.standings.find((r) => r.id === me)?.place === 1 ? 'victory' : 'finish';
  return null;
}
