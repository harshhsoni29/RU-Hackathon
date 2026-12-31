/**
 * Party match rules. Pure: every function returns a new match and reads no clock.
 *
 * Phases: betting -> playing -> settled -> betting ... -> over.
 * Nobody is knocked out. The richest player after the last round wins.
 * An endless match runs until the host ends it.
 */

import { CONTEXT, WIN_RATE } from './rates.js';

/** Every tunable number for a party match. */
export const PARTY_CONFIG = Object.freeze({
  mode: 'traditional',    // or 'endless'
  startingBankroll: 1000,
  rounds: 10,
  // Standard stake per round as a share of each player's bankroll; the last one repeats.
  stakeShares: Object.freeze([0.1, 0.1, 0.1, 0.11, 0.11, 0.13, 0.13, 0.14, 0.14, 0.16]),
  endlessShare: 0.1,      // endless matches keep one flat share
  minStake: 60,
  maxStakeTimes: 2.5,     // most a player may stake in one round, in standard stakes
  chipTimes: Object.freeze([0.25, 0.5, 1, 2]), // chip sizes, in standard stakes
  floor: 400,             // a player who drops below this is topped back up to it
  minPlayers: 2,
  maxPlayers: 24,
  quickPlaySize: 16,      // players in Quick play, bots included

  houseMargin: 0.05,
  minOdds: 1.5,
  maxOdds: 40,

  boostFrom: 0.1,         // catch-up boost starts this far behind the middle of the pack
  boostFull: 0.4,         // and is at full strength here
  boostMax: 0.5,          // extra share of winnings
  boostAfter: 2,          // no boost in the opening rounds
  underdogOdds: 8,        // a win at these odds or longer counts as a long shot

  betMs: 20000,           // time to pick
  hurryMs: 5000,          // the timer turns urgent here
  dealMs: 1700,           // time given to the deal
  stepMs: 820,            // time per fly action
  handMaxMs: 14000,       // long hands play faster to fit this
  tailMs: 1100,           // pause between the last action and the result
  holdMs: 5200,           // how long the result stays up
  halftimeMs: 9000,       // how long the halftime board stays up after the result
  botMs: Object.freeze([1200, 7000]),

  lobbyMs: 15000,         // how long a public lobby waits for more players
  rematchMs: 20000,       // pause before a public room starts its next match
  idleRounds: 4,          // missed picks in a row before a public room drops a player
});

/** Share of pots a fly wins, averaged over every lineup. Unknown flies fall back to their style. */
export const FLY_PRIOR = WIN_RATE;
export const STYLE_PRIOR = Object.freeze({
  'tight-aggressive': 0.103, 'loose-aggressive': 0.208, 'tight-passive': 0.044, 'loose-passive': 0.220,
  maniac: 0.348, copycat: 0.155, trap: 0.103, glass: 0.197,
});

export const MODES = Object.freeze(['traditional', 'endless']);

export function mergeConfig(extra = {}) {
  const cfg = { ...PARTY_CONFIG, ...extra };
  return cfg.mode === 'endless' ? { ...cfg, stakeShares: [cfg.endlessShare] } : cfg;
}

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const priorOf = (fly) => FLY_PRIOR[fly.id] || STYLE_PRIOR[fly.style] || 1 / 12;

/** How a fly's chances shift with the other flies at this table. */
function tableFactor(fly, flies) {
  let f = 1;
  for (const other of flies) if (other.id !== fly.id) f *= CONTEXT[fly.id]?.[other.id] ?? 1;
  return f;
}

/** A copycat's chances lean toward the flies it is likely to copy. */
function weightOf(fly, flies, scout) {
  const base = priorOf(fly) * tableFactor(fly, flies);
  const follow = scout?.[fly.id]?.follow;
  if (!follow) return base;
  let blend = 0;
  let total = 0;
  for (const other of flies) {
    const share = follow[other.id] || 0;
    blend += share * priorOf(other) * tableFactor(other, flies);
    total += share;
  }
  return total > 0 ? base + 0.6 * (blend / total - base) : base;
}

export function oddsFor(flies, config = PARTY_CONFIG, scout = null) {
  const cfg = mergeConfig(config);
  const priors = flies.map((fly) => weightOf(fly, flies, scout));
  const sum = priors.reduce((s, v) => s + v, 0) || 1;
  return flies.map((fly, i) => {
    const chance = priors[i] / sum;
    const odds = clamp(Math.round(((1 - cfg.houseMargin) / chance) * 10) / 10, cfg.minOdds, cfg.maxOdds);
    return { id: fly.id, name: fly.name, style: fly.style, chance, odds };
  });
}

export function shareFor(config, round) {
  const { stakeShares } = config;
  return stakeShares[Math.min(round, stakeShares.length) - 1];
}

export function stakeFor(config, round, bankroll) {
  const want = Math.max(config.minStake, Math.round((bankroll * shareFor(config, round)) / 5) * 5);
  return Math.min(bankroll, want);
}

const fives = (n) => Math.max(5, Math.round(n / 5) * 5);

/** Most a player may put down in one round, across every fly. */
export function capFor(config, round, bankroll) {
  return Math.min(bankroll, fives(stakeFor(config, round, bankroll) * config.maxStakeTimes));
}

export function chipsFor(config, round, bankroll) {
  const base = stakeFor(config, round, bankroll);
  return [...new Set(config.chipTimes.map((k) => fives(base * k)))];
}

/** Every fly in a bet. A plain single pick has no `legs`. */
export const legsOf = (bet) => (bet ? bet.legs || [{ flyId: bet.flyId, stake: bet.stake }] : []);

export const halftimeAfter = (rounds) => (rounds >= 2 ? Math.floor(rounds / 2) : 0);

/** Extra share of winnings for a player behind the middle of the pack. */
export function boostFor(config, round, bankroll, middle) {
  if (round <= config.boostAfter || middle <= 0) return 0;
  const gap = 1 - bankroll / middle;
  if (gap < config.boostFrom) return 0;
  const k = clamp((gap - config.boostFrom) / (config.boostFull - config.boostFrom), 0, 1);
  return Math.round(config.boostMax * (1 / 3 + (2 / 3) * k) * 20) / 20;
}

function withBoosts(players, config, round) {
  const banks = players.map((p) => p.bankroll).sort((a, b) => a - b);
  // In a two-player match the trailer is measured against the leader.
  const middle = banks[Math.floor(banks.length / 2)];
  return players.map((p) => ({ ...p, boost: boostFor(config, round, p.bankroll, middle) }));
}

const newPlayer = (p, seat, cfg) => ({
  id: p.id, name: p.name, bot: Boolean(p.bot), seat,
  bankroll: cfg.startingBankroll, out: false, bet: null, delta: 0, boost: 0,
  played: 0, peak: cfg.startingBankroll,
  hits: 0, streak: 0, bestStreak: 0, bestOdds: 0, bestWin: 0, worstPlace: 1, moved: 0, rescued: 0,
});

export function createMatch({ players, flies, config } = {}) {
  const cfg = mergeConfig(config);
  if (!players?.length) throw new Error('A match needs players');
  if (!flies || flies.length < 2) throw new Error('A match needs flies');
  return {
    config: cfg,
    flies: flies.map(({ id, name, style }) => ({ id, name, style })),
    odds: oddsFor(flies, cfg),
    players: players.map((p, seat) => newPlayer(p, seat, cfg)),
    round: 1,
    phase: 'betting',
    last: null,
    endReason: null,
  };
}

function need(match, phase) {
  if (match.phase !== phase) throw new Error(phase === 'betting' ? 'Betting is closed' : `Match is not in ${phase}`);
}

function bettor(match, playerId) {
  need(match, 'betting');
  const player = match.players.find((p) => p.id === playerId);
  if (!player) throw new Error('You are watching this match');
  if (player.bet) throw new Error('Your pick is locked');
  return player;
}

const seated = (match, flyId) => {
  if (!match.odds.some((row) => row.id === flyId)) throw new Error('That fly is not at this table');
};
const swap = (match, player, change) => ({ ...match, players: match.players.map((p) => (p === player ? { ...p, ...change } : p)) });

/** Check a slip of [{ flyId, stake }] and fold it into one bet. `flyId` names the biggest leg. */
function slipBet(match, player, legs) {
  if (!Array.isArray(legs) || !legs.length) throw new Error('Put chips on a fly first');
  const seen = new Set();
  for (const leg of legs) {
    seated(match, leg?.flyId);
    if (seen.has(leg.flyId)) throw new Error('Each fly goes on the slip once');
    seen.add(leg.flyId);
    if (!Number.isInteger(leg.stake) || leg.stake <= 0) throw new Error('That stake is not valid');
  }
  const clean = legs.map(({ flyId, stake }) => ({ flyId, stake })).sort((a, b) => b.stake - a.stake);
  const stake = clean.reduce((s, l) => s + l.stake, 0);
  if (stake > capFor(match.config, match.round, player.bankroll)) throw new Error('That is over the limit for this round');
  return { flyId: clean[0].flyId, stake, legs: clean };
}

/** Lock in a bet: one fly at the standard stake, or a slip of chosen amounts. */
export function placeBet(match, playerId, pick) {
  const player = bettor(match, playerId);
  if (Array.isArray(pick)) return swap(match, player, { bet: slipBet(match, player, pick), slip: null });
  seated(match, pick);
  return swap(match, player, { bet: { flyId: pick, stake: stakeFor(match.config, match.round, player.bankroll) }, slip: null });
}

/** Hold an unlocked slip, so the timer locks in what was put down. */
export function setSlip(match, playerId, legs) {
  const player = bettor(match, playerId);
  return swap(match, player, { slip: legs?.length ? slipBet(match, player, legs) : null });
}

export const allLocked = (match) => match.players.every((p) => p.bet);

/** Close betting and take stakes. `rand` picks for anyone who ran out of time. */
export function lockRound(match, rand) {
  need(match, 'betting');
  const players = match.players.map((p) => {
    const bet = p.bet || p.slip || {
      flyId: match.odds[Math.min(match.odds.length - 1, Math.floor(rand() * match.odds.length))].id,
      stake: stakeFor(match.config, match.round, p.bankroll),
      auto: true,
    };
    return { ...p, bet, slip: null, bankroll: p.bankroll - bet.stake };
  });
  return { ...match, phase: 'playing', players };
}

/** Total returned on a win. The boost applies to the profit only. */
export function payoutFor(odds, stake, winnerCount, boost = 0) {
  const paid = (stake * odds) / winnerCount;
  return Math.round(paid + Math.max(0, paid - stake) * boost);
}

const placesOf = (players) => Object.fromEntries(standings({ players }).map((r) => [r.id, r.place]));

export function settleRound(match, winnerIds) {
  need(match, 'playing');
  const winners = [...new Set(winnerIds || [])];
  if (!winners.length) throw new Error('A round needs a winner');
  const cfg = match.config;
  const endless = cfg.mode === 'endless';
  const over = !endless && match.round >= cfg.rounds;
  const before = placesOf(match.players.map((p) => ({ ...p, bankroll: p.bankroll + p.bet.stake })));
  const rows = [];
  const players = match.players.map((p) => {
    const { stake } = p.bet;
    const legs = legsOf(p.bet);
    const oddsOf = (id) => match.odds.find((row) => row.id === id).odds;
    const won = legs.filter((l) => winners.includes(l.flyId));
    const back = won.reduce((s, l) => s + payoutFor(oddsOf(l.flyId), l.stake, winners.length), 0);
    // The boost tops up the profit of the whole slip, so covering the table earns nothing.
    const bonus = Math.round(back + Math.max(0, back - stake) * p.boost) - back;
    const paid = back + bonus;
    const hit = won.length > 0 && (legs.length === 1 || paid > stake);
    const odds = Math.max(0, ...won.map((l) => oddsOf(l.flyId)));
    const flyId = won.find((l) => oddsOf(l.flyId) === odds)?.flyId || p.bet.flyId;
    const left = p.bankroll + paid;
    const rescue = over ? 0 : Math.max(0, cfg.floor - left);
    const streak = hit ? p.streak + 1 : 0;
    rows.push({ id: p.id, flyId, stake, paid, bonus, rescue, auto: Boolean(p.bet.auto), legs: legs.length });
    return {
      ...p, bankroll: left + rescue, bet: null, delta: paid - stake,
      played: p.played + 1, peak: Math.max(p.peak, left + rescue),
      hits: p.hits + (hit ? 1 : 0), streak, bestStreak: Math.max(p.bestStreak, streak),
      bestOdds: hit && !p.bet.auto ? Math.max(p.bestOdds, odds) : p.bestOdds,
      bestWin: Math.max(p.bestWin, paid - stake),
      rescued: p.rescued + rescue,
    };
  });
  const after = placesOf(players);
  const ranked = players.map((p) => ({
    ...p, moved: before[p.id] - after[p.id], worstPlace: Math.max(p.worstPlace, after[p.id]),
  }));
  return {
    ...match, players: ranked, endReason: over ? 'rounds' : null,
    phase: over ? 'over' : 'settled',
    last: { round: match.round, winners, rows, eliminated: [], halftime: !over && !endless && match.round === halftimeAfter(cfg.rounds) },
  };
}

/**
 * `scout` is what the flies learned so far; it moves the copycat's odds.
 * `roster`, when given, is who plays next: newcomers join with a fresh bankroll.
 */
export function nextRound(match, scout = null, roster = null) {
  need(match, 'settled');
  const round = match.round + 1;
  let players = match.players.map((p) => ({ ...p, delta: 0 }));
  if (roster?.length) {
    const here = new Set(roster.map((m) => m.id));
    const seated = new Set(players.map((p) => p.id));
    let seat = Math.max(...players.map((p) => p.seat)) + 1;
    players = [
      ...players.filter((p) => here.has(p.id)),
      ...roster.filter((m) => !seated.has(m.id)).map((m) => newPlayer(m, seat++, match.config)),
    ];
  }
  return {
    ...match, round, phase: 'betting',
    odds: scout ? oddsFor(match.flies, match.config, scout) : match.odds,
    players: withBoosts(players, match.config, round),
  };
}

/** Stop an endless match. A round still in progress is called off and its stakes returned. */
export function endMatch(match) {
  if (match.config.mode !== 'endless' || match.phase === 'over') throw new Error('This match cannot be ended');
  if (!match.last) throw new Error('Finish one round first');
  const live = match.phase !== 'settled';
  return {
    ...match, phase: 'over', endReason: 'ended', round: match.last.round,
    players: match.players.filter((p) => p.played > 0).map((p) => ({
      ...p, bet: null, slip: null, boost: 0,
      bankroll: p.bankroll + (match.phase === 'playing' && p.bet ? p.bet.stake : 0),
      delta: live ? 0 : p.delta,
    })),
  };
}

/** Richest first. Ties share a place. While a hand plays, stakes still count as held. */
export function standings(match) {
  const held = (p) => p.bankroll + (match.phase === 'playing' && p.bet ? p.bet.stake : 0);
  const sorted = match.players.slice().sort((a, b) => held(b) - held(a) || a.seat - b.seat);
  let place = 0;
  return sorted.map((p, i) => {
    if (i === 0 || held(sorted[i - 1]) !== held(p)) place = i + 1;
    return { id: p.id, name: p.name, bot: p.bot, bankroll: held(p), out: false, delta: p.delta, place };
  });
}

/** End-of-match honours. Each goes to one player, and only when someone earned it. */
export function awards(match) {
  const place = placesOf(match.players);
  const out = [];
  const give = (key, score, min) => {
    let best = null;
    for (const p of match.players) if (score(p) >= min && (!best || score(p) > score(best))) best = p;
    if (best) out.push({ key, id: best.id, name: best.name, value: score(best) });
  };
  give('reads', (p) => p.hits, 2);
  give('longshot', (p) => p.bestOdds, match.config.underdogOdds);
  give('comeback', (p) => p.worstPlace - place[p.id], Math.max(2, Math.ceil(match.players.length / 4)));
  give('streak', (p) => p.bestStreak, 2);
  return out;
}

/** What one viewer may see: other picks stay hidden while betting is open. */
export function publicMatch(match, viewerId) {
  const { config, flies, ...rest } = match;
  const endless = config.mode === 'endless';
  return {
    ...rest,
    mode: config.mode,
    rounds: endless ? (match.phase === 'over' ? match.round : 0) : config.rounds, // 0 while an endless match runs
    halftime: endless ? 0 : halftimeAfter(config.rounds),
    share: shareFor(config, match.round),
    nextShare: shareFor(config, match.round + 1),
    floor: config.floor,
    start: config.startingBankroll,
    underdogOdds: config.underdogOdds,
    betMs: config.betMs,
    hurryMs: config.hurryMs,
    holdMs: config.holdMs,
    standings: standings(match),
    awards: match.phase === 'over' ? awards(match) : [],
    players: match.players.map((p) => ({
      ...p,
      stake: stakeFor(config, match.round, p.bankroll),
      cap: capFor(config, match.round, p.bankroll),
      chips: chipsFor(config, match.round, p.bankroll),
      slip: p.id === viewerId ? p.slip || null : null,
      bet: !p.bet ? null : match.phase === 'betting' && p.id !== viewerId ? { locked: true } : { ...p.bet },
    })),
  };
}
