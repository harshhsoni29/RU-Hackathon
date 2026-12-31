#!/usr/bin/env node
/**
 * Headless balance simulator for Full Houseflies.
 *
 * Uses the live browser settings: 12-hand solo sessions with fresh stacks (solo.mjs),
 * measured-rate odds and payouts, DEFAULT_STYLES via sharedStyles (Node would otherwise
 * overlay config/styles.json), and party rules/bots/engine.
 *
 *   node scripts/balance.mjs
 *   node scripts/balance.mjs --sessions 400 --party 400 --json
 *   node scripts/balance.mjs --override maxOdds=2000 --override marginBps=0
 *
 * Does not write files, does not touch src/ui, and does not call the network.
 */
import { HOUSE, payoutFor, roundCap } from "../src/betting/house.js";
import { WIN_RATE } from "../src/betting/rates.js";
import { FLY_CATALOG } from "../src/brains/styles.js";
import { BOTS, botPick } from "../src/party/bots.js";
import { fliesFor, lineupFor, matchTable, mixSeed, runMatchRound, runRound, seeded } from "../src/party/engine.js";
import {
  FLY_PRIOR,
  PARTY_CONFIG,
  createMatch,
  lockRound,
  nextRound,
  oddsFor,
  placeBet,
  settleRound,
  standings,
} from "../src/party/rules.js";
import { makeRng } from "../src/poker/rng.js";
import { SOLO_HANDS, soloHands, soloOdds } from "./solo.mjs";

const CATALOG_IDS = FLY_CATALOG.map((fly) => fly.id);
const STYLE_OF = Object.fromEntries(FLY_CATALOG.map((fly) => [fly.id, fly.style]));

function parseArgs(argv) {
  const args = {
    seed: 1,
    sessions: 1500,
    party: 600,
    partyHands: 3600,
    overrides: {},
    json: false,
    quiet: false,
    skipOverrides: false,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === "--seed") args.seed = Number(next());
    else if (a === "--sessions") args.sessions = Number(next());
    else if (a === "--party") args.party = Number(next());
    else if (a === "--party-hands") args.partyHands = Number(next());
    else if (a === "--override") {
      const [key, value] = String(next()).split("=");
      args.overrides[key] = Number.isFinite(Number(value)) ? Number(value) : value;
    } else if (a === "--json") args.json = true;
    else if (a === "--quiet") args.quiet = true;
    else if (a === "--skip-overrides") args.skipOverrides = true;
    else throw new Error(`Unknown arg ${a}`);
  }
  return args;
}

function mix(seed, salt) {
  return mixSeed(seed >>> 0, salt >>> 0);
}

function mean(xs) {
  return xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : 0;
}

function median(xs) {
  if (!xs.length) return 0;
  const s = xs.slice().sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function pct(n, d) {
  return d ? n / d : 0;
}

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

function round3(n) {
  return Math.round(n * 1000) / 1000;
}

function se(xs) {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  const v = xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1);
  return Math.sqrt(v / xs.length);
}

function roiTracker() {
  return { staked: 0, returned: 0, hands: 0, hits: 0, rois: [] };
}

function noteRoi(track, staked, returned) {
  if (!(staked > 0)) return;
  track.staked += staked;
  track.returned += returned;
  track.hands += 1;
  if (returned > 0) track.hits += 1;
  track.rois.push(returned / staked - 1);
}

function summarizeRoi(track) {
  const roi = track.staked ? track.returned / track.staked - 1 : 0;
  const err = se(track.rois);
  return {
    hands: track.hands,
    hitRate: round4(pct(track.hits, track.hands)),
    roi: round4(roi),
    roiSe: round4(err),
    reliableEdge: track.hands >= 200 && roi - 1.96 * err > 0,
    reliableLoss: track.hands >= 200 && roi + 1.96 * err < 0,
  };
}

/** Index of the best price. Ties are broken at random. */
function pickExtreme(odds, better, rand) {
  const best = odds.reduce((a, b) => (better(b, a) ? b : a));
  const pool = odds.flatMap((o, i) => (o === best ? [i] : []));
  return pool[Math.floor(rand() * pool.length)];
}

const SOLO_PICKS = {
  favorite: ({ odds, rand }) => pickExtreme(odds, (a, b) => a < b, rand),
  longshot: ({ odds, rand }) => pickExtreme(odds, (a, b) => a > b, rand),
  random: ({ odds, rand }) => Math.floor(rand() * odds.length),
};

const soloPaid = (stake, odds, seats, pick) => (seats.includes(pick + 1) ? payoutFor(stake, odds[pick], seats.length) : 0);

const soloTableOptions = (cfg) => ({ startingStack: cfg.startingStack, smallBlind: cfg.smallBlind, bigBlind: cfg.bigBlind });

/** Hand shape, win rates and betting returns over 12-hand solo sessions, priced as the browser prices them. */
function runSolo(args, cfg) {
  const flies = Object.fromEntries(CATALOG_IDS.map((id) => [id, { dealt: 0, wins: 0, track: roiTracker() }]));
  const tracks = Object.fromEntries([...Object.keys(SOLO_PICKS), "spread"].map((name) => [name, roiTracker()]));
  const rand = makeRng(mix(args.seed, 6000));
  const next = () => rand.next();
  const shape = { preflop: 0, showdowns: 0, splits: 0, atMaxOdds: 0 };
  let hands = 0;
  let overround = 0;
  for (const { flies: lineup, settlement, seats } of soloHands({
    seed: mix(args.seed, 4000), hands: args.sessions * SOLO_HANDS, tableOptions: soloTableOptions(cfg),
  })) {
    const odds = soloOdds(lineup, cfg);
    hands += 1;
    overround += odds.reduce((sum, o) => sum + 100 / o, 0);
    if (!settlement.board?.length) shape.preflop += 1;
    if (settlement.showdown) shape.showdowns += 1;
    if (seats.length > 1) shape.splits += 1;
    if (odds.some((o) => o >= cfg.maxOdds)) shape.atMaxOdds += 1;
    for (const [name, pick] of Object.entries(SOLO_PICKS)) noteRoi(tracks[name], 100, soloPaid(100, odds, seats, pick({ odds, rand: next })));
    noteRoi(tracks.spread, 100 * lineup.length, lineup.reduce((sum, _, i) => sum + soloPaid(100, odds, seats, i), 0));
    lineup.forEach((fly, i) => {
      const row = flies[fly.id];
      row.dealt += 1;
      if (seats.includes(i + 1)) row.wins += 1 / seats.length;
      noteRoi(row.track, 100, soloPaid(100, odds, seats, i));
    });
  }
  return {
    sessions: args.sessions,
    hands,
    preflopEndRate: round4(pct(shape.preflop, hands)),
    showdownRate: round4(pct(shape.showdowns, hands)),
    splitRate: round4(pct(shape.splits, hands)),
    meanOverround: round4(overround / hands),
    handsWithACappedPrice: round4(pct(shape.atMaxOdds, hands)),
    strategies: Object.fromEntries(Object.entries(tracks).map(([name, track]) => [name, summarizeRoi(track)])),
    perFly: CATALOG_IDS.map((id) => ({
      id,
      style: STYLE_OF[id],
      dealt: flies[id].dealt,
      winRate: round4(pct(flies[id].wins, flies[id].dealt)),
      listedRate: WIN_RATE[id],
      always: summarizeRoi(flies[id].track),
    })),
  };
}

/** What one session does to a new player's bankroll, betting every hand the same way. */
function runBankrolls(args, cfg) {
  const plans = {
    "favorite, typical stake": ["favorite", () => cfg.typicalStake],
    "random, typical stake": ["random", () => cfg.typicalStake],
    "longshot, typical stake": ["longshot", () => cfg.typicalStake],
    "favorite, largest stake": ["favorite", (bank) => roundCap(bank, 0)],
  };
  const ends = Object.fromEntries(Object.keys(plans).map((name) => [name, []]));
  const rand = makeRng(mix(args.seed, 6500));
  const next = () => rand.next();
  let banks = null;
  const finish = () => { if (banks) for (const name of Object.keys(plans)) ends[name].push(banks[name]); };
  for (const { hand, flies, seats } of soloHands({
    seed: mix(args.seed, 5000), hands: args.sessions * SOLO_HANDS, tableOptions: soloTableOptions(cfg),
  })) {
    if (hand === 1) {
      finish();
      banks = Object.fromEntries(Object.keys(plans).map((name) => [name, cfg.startingBalance]));
    }
    const odds = soloOdds(flies, cfg);
    for (const [name, [strategy, stakeFor]] of Object.entries(plans)) {
      const stake = Math.min(stakeFor(banks[name]), roundCap(banks[name], 0), banks[name], HOUSE.MAX_BET);
      if (stake < HOUSE.MIN_BET) continue;
      banks[name] += soloPaid(stake, odds, seats, SOLO_PICKS[strategy]({ odds, rand: next })) - stake;
    }
  }
  finish();
  return Object.fromEntries(Object.entries(ends).map(([name, rows]) => [name, {
    medianBank: median(rows),
    aheadRate: round4(pct(rows.filter((bank) => bank > cfg.startingBalance).length, rows.length)),
    brokeRate: round4(pct(rows.filter((bank) => bank < HOUSE.MIN_BET).length, rows.length)),
  }]));
}

function runOverrideExperiments(args, cfg, rates) {
  const solo = (patch) => runSolo({ ...args, sessions: Math.round(args.sessions / 2) }, { ...cfg, ...patch }).strategies;
  const party = (patch) => runPartyHands({ ...args, partyHands: Math.max(600, Math.round(args.partyHands / 3)) }, { ...cfg, ...patch }).strategies;
  const matches = runPartyMatches({ ...args, party: Math.max(120, Math.round(args.party / 3)) }, cfg, rates, "measured").humans;
  return [
    { name: "solo-max-odds-20x", ...solo({ maxOdds: 2000 }) },
    { name: "solo-zero-margin", ...solo({ marginBps: 0 }) },
    { name: "party-max-odds-20", ...party({ partyMaxOdds: 20 }) },
    {
      name: "party-measured-priors",
      favoriteWinRate: matches.favorite.winRate,
      measuredWinRate: matches.measured.winRate,
      longshotWinRate: matches.longshot.winRate,
    },
  ];
}

function defaultConfig(overrides = {}) {
  return {
    startingStack: overrides.startingStack ?? 1000,
    smallBlind: overrides.smallBlind ?? 5,
    bigBlind: overrides.bigBlind ?? 10,
    marginBps: overrides.marginBps ?? HOUSE.MARGIN_BPS,
    maxOdds: overrides.maxOdds ?? HOUSE.MAX_ODDS,
    startingBalance: overrides.startingBalance ?? HOUSE.STARTING_BALANCE,
    typicalStake: overrides.typicalStake ?? 500,
    partyMaxOdds: overrides.partyMaxOdds ?? PARTY_CONFIG.maxOdds,
    partyMinOdds: overrides.partyMinOdds ?? PARTY_CONFIG.minOdds,
    partyMargin: overrides.partyMargin ?? PARTY_CONFIG.houseMargin,
  };
}

function measuredPartyOdds(flies, rates, cfg) {
  const priors = flies.map((fly) => Math.max(0.05, rates.partyWinRate?.[fly.id] || rates.winRate[fly.id] || 1));
  const sum = priors.reduce((s, v) => s + v, 0) || 1;
  return flies.map((fly, i) => {
    const chance = priors[i] / sum;
    const odds = Math.max(cfg.partyMinOdds, Math.min(cfg.partyMaxOdds, Math.round(((1 - cfg.partyMargin) / chance) * 10) / 10));
    return { id: fly.id, name: fly.name, style: fly.style, chance, odds };
  });
}

function choosePartyFly(strategy, match, rand, rates) {
  const odds = match.odds;
  if (strategy === "favorite") {
    return odds.slice().sort((a, b) => a.odds - b.odds || b.chance - a.chance)[0].id;
  }
  if (strategy === "longshot") {
    return odds.slice().sort((a, b) => b.odds - a.odds || a.chance - b.chance)[0].id;
  }
  if (strategy === "random") return odds[Math.floor(rand() * odds.length)].id;
  if (strategy === "soni") return odds.find((row) => row.id === "soni")?.id || odds[0].id;
  if (strategy === "prior") {
    return odds.slice().sort((a, b) => (FLY_PRIOR[b.id] || 0) - (FLY_PRIOR[a.id] || 0))[0].id;
  }
  if (strategy === "measured") {
    return odds.slice().sort((a, b) => (rates.partyWinRate?.[b.id] || 0) - (rates.partyWinRate?.[a.id] || 0))[0].id;
  }
  return odds[0].id;
}

function runPartyHands(args, cfg) {
  const stats = Object.fromEntries(CATALOG_IDS.map((id) => [id, { dealt: 0, wins: 0 }]));
  let hands = 0;
  const ev = { favorite: roiTracker(), longshot: roiTracker(), random: roiTracker(), prior: roiTracker() };
  for (let i = 0; i < args.partyHands; i++) {
    const seed = mix(args.seed, 8000 + i);
    const ids = lineupFor(seed);
    const flies = fliesFor(ids);
    const priced = oddsFor(flies, {
      ...PARTY_CONFIG,
      minOdds: cfg.partyMinOdds,
      maxOdds: cfg.partyMaxOdds,
      houseMargin: cfg.partyMargin,
    });
    const result = runRound(ids, mix(seed, 17), 1 + (i % 6));
    hands += 1;
    const winners = new Set(result.winners);
    const k = Math.max(1, winners.size);
    for (const id of ids) {
      stats[id].dealt += 1;
      if (winners.has(id)) stats[id].wins += 1 / k;
    }
    const rand = seeded(mix(seed, 99));
    const fake = { odds: priced };
    for (const name of Object.keys(ev)) {
      const flyId = choosePartyFly(name, fake, rand, { partyWinRate: {} });
      const row = priced.find((item) => item.id === flyId);
      const paid = winners.has(flyId) ? Math.round((100 * row.odds) / k) : 0;
      noteRoi(ev[name], 100, paid);
    }
  }
  const partyWinRate = {};
  for (const id of CATALOG_IDS) partyWinRate[id] = stats[id].dealt ? stats[id].wins / stats[id].dealt : 0;
  const listed = {};
  for (const id of CATALOG_IDS) {
    const chance = (FLY_PRIOR[id] || 1);
    listed[id] = chance;
  }
  return {
    hands,
    partyWinRate,
    perFly: CATALOG_IDS.map((id) => ({
      id,
      dealt: stats[id].dealt,
      handWinRate: round4(partyWinRate[id]),
      listedPrior: FLY_PRIOR[id],
    })),
    strategies: Object.fromEntries(Object.entries(ev).map(([name, track]) => [name, summarizeRoi(track)])),
    listedPriors: listed,
  };
}

function playPartyMatch({ seed, players, cfg, rates, priceMode }) {
  const rand = seeded(mix(seed, 0xb07));
  const lineup = lineupFor(seed);
  const flies = fliesFor(lineup);
  const config = {
    ...PARTY_CONFIG,
    minOdds: cfg.partyMinOdds,
    maxOdds: cfg.partyMaxOdds,
    houseMargin: cfg.partyMargin,
  };
  let match = createMatch({ players, flies, config });
  const matchBoard = matchTable(lineup);
  if (priceMode === "measured") match = { ...match, odds: measuredPartyOdds(flies, rates, cfg) };
  const history = [];
  let lastPlaceComeback = 0;
  let trailComeback = 0;
  const startBank = Object.fromEntries(match.players.map((p) => [p.id, p.bankroll]));
  const meta = Object.fromEntries(players.map((p) => [p.id, p]));

  while (match.phase !== "over") {
    for (const player of match.players) {
      if (player.out) continue;
      const info = meta[player.id];
      const flyId = info.bot
        ? botPick(match, player.id, info.nerve, rand)
        : choosePartyFly(info.strategy, match, rand, rates);
      match = placeBet(match, player.id, flyId);
    }
    match = lockRound(match, rand);
    const result = runMatchRound(matchBoard, mixSeed(seed, match.round), match.round);
    match = settleRound(match, result.winners);
    const ranks = standings(match);
    history.push({
      round: match.last.round,
      banks: Object.fromEntries(match.players.map((p) => [p.id, p.bankroll])),
      lastIds: ranks.filter((row) => row.place === ranks[ranks.length - 1].place).map((row) => row.id),
      leader: Math.max(...match.players.map((p) => p.bankroll)),
    });
    if (match.phase === "settled") match = nextRound(match, priceMode === "measured" ? null : result.scout);
  }

  const table = standings(match);
  const winner = table[0];
  const winnerWasLast = history.some((row) => row.lastIds.includes(winner.id) && row.round < match.round);
  const winnerTrailed = history.some((row) => (row.leader - (row.banks[winner.id] || 0)) >= 300);
  if (winnerWasLast) lastPlaceComeback = 1;
  if (winnerTrailed) trailComeback = 1;
  return {
    winner,
    table,
    rounds: match.round,
    endReason: match.endReason,
    knockedOut: match.players.filter((p) => p.out).length,
    lastPlaceComeback,
    trailComeback,
    startBank,
  };
}

function runPartyMatches(args, cfg, rates, priceMode = "listed") {
  const humanStrategies = ["favorite", "longshot", "random", "prior", "measured", "soni"];
  const byStrategy = {};
  for (const strategy of humanStrategies) {
    byStrategy[strategy] = { matches: 0, wins: 0, top2: 0, bank: 0, busts: 0, places: [] };
  }
  const bots = Object.fromEntries(BOTS.map((bot) => [bot.name, { matches: 0, wins: 0, bank: 0, busts: 0 }]));
  let matches = 0;
  let early = 0;
  let knockouts = 0;
  let lastPlaceComebacks = 0;
  let trailComebacks = 0;
  let roundsSum = 0;

  for (let i = 0; i < args.party; i++) {
    const strategy = humanStrategies[i % humanStrategies.length];
    const seed = mix(args.seed, 9000 + i);
    const players = [{ id: "human", name: "You", bot: false, strategy }];
    for (let b = 0; b < PARTY_CONFIG.quickPlaySize - 1; b++) {
      const bot = BOTS[(i + b) % BOTS.length];
      players.push({ id: `bot-${b + 1}`, name: bot.name, bot: true, nerve: bot.nerve, strategy: "bot" });
    }
    const result = playPartyMatch({ seed, players, cfg, rates, priceMode });
    matches += 1;
    roundsSum += result.rounds;
    if (result.endReason === "last") early += 1;
    knockouts += result.knockedOut;
    lastPlaceComebacks += result.lastPlaceComeback;
    trailComebacks += result.trailComeback;
    const human = result.table.find((row) => row.id === "human");
    const slot = byStrategy[strategy];
    slot.matches += 1;
    slot.bank += human.bankroll;
    slot.places.push(human.place);
    if (human.place === 1) slot.wins += 1;
    if (human.place <= 2) slot.top2 += 1;
    if (human.out) slot.busts += 1;
    for (const row of result.table) {
      if (row.id === "human") continue;
      const bot = bots[row.name] || (bots[row.name] = { matches: 0, wins: 0, bank: 0, busts: 0 });
      bot.matches += 1;
      bot.bank += row.bankroll;
      if (row.place === 1) bot.wins += 1;
      if (row.out) bot.busts += 1;
    }
  }

  const summarizeHuman = (slot) => ({
    matches: slot.matches,
    winRate: round4(pct(slot.wins, slot.matches)),
    top2Rate: round4(pct(slot.top2, slot.matches)),
    bustRate: round4(pct(slot.busts, slot.matches)),
    meanBankroll: round3(slot.bank / slot.matches),
    meanPlace: round3(mean(slot.places)),
  });

  return {
    matches,
    priceMode,
    meanRounds: round3(roundsSum / matches),
    earlyEndRate: round4(pct(early, matches)),
    meanKnockouts: round3(knockouts / matches),
    lastPlaceComebackRate: round4(pct(lastPlaceComebacks, matches)),
    trailComebackRate: round4(pct(trailComebacks, matches)),
    humans: Object.fromEntries(Object.entries(byStrategy).map(([name, slot]) => [name, summarizeHuman(slot)])),
    bots: Object.fromEntries(Object.entries(bots).map(([name, slot]) => [name, {
      matches: slot.matches,
      winRate: round4(pct(slot.wins, slot.matches)),
      bustRate: round4(pct(slot.busts, slot.matches)),
      meanBankroll: round3(slot.matches ? slot.bank / slot.matches : 0),
    }])),
  };
}

function printReport(report) {
  const lines = [];
  const p = (label, value) => lines.push(`${label}: ${value}`);
  lines.push("Full Houseflies balance run");
  lines.push(`elapsed ${report.elapsedMs} ms`);
  lines.push("");
  const roi = (row) => `ROI ${row.roi.toFixed(3)} ± ${row.roiSe.toFixed(3)}  hit ${row.hitRate.toFixed(3)}  n=${row.hands}${row.reliableEdge ? "  EDGE" : ""}`;
  const { solo } = report;
  lines.push("== Solo sessions ==");
  p("sessions / hands", `${solo.sessions} / ${solo.hands}`);
  p("preflop-end / showdown / split", `${solo.preflopEndRate} / ${solo.showdownRate} / ${solo.splitRate}`);
  p("mean overround (sum 1/odds)", solo.meanOverround);
  p("hands with a capped price", solo.handsWithACappedPrice);
  for (const [name, row] of Object.entries(solo.strategies)) lines.push(`${name.padEnd(10)} ${roi(row)}`);
  lines.push("fly     win rate  listed  betting on it every hand");
  for (const row of solo.perFly) {
    lines.push(`${row.id.padEnd(6)}  ${row.winRate.toFixed(3)}     ${row.listedRate.toFixed(3)}   ${roi(row.always)}`);
  }
  lines.push("bankroll after one session:");
  for (const [name, row] of Object.entries(report.bankrolls)) {
    lines.push(`  ${name.padEnd(24)} median $${(row.medianBank / 100).toFixed(2)}  ahead ${row.aheadRate.toFixed(3)}  broke ${row.brokeRate.toFixed(3)}`);
  }
  lines.push("");
  lines.push("== Party hands ==");
  for (const row of report.partyHands.perFly) {
    lines.push(`${row.id.padEnd(6)} win ${row.handWinRate.toFixed(3)}  listed prior ${row.listedPrior}`);
  }
  for (const [name, row] of Object.entries(report.partyHands.strategies)) {
    lines.push(`party ${name.padEnd(10)} ROI ${row.roi.toFixed(3)} ± ${row.roiSe.toFixed(3)}`);
  }
  lines.push("");
  lines.push(`== Party matches (1 human + ${PARTY_CONFIG.quickPlaySize - 1} bots) ==`);
  const party = report.partyMatches;
  p("early end / mean KOs / last-place comeback / trail-300 comeback",
    `${party.earlyEndRate} / ${party.meanKnockouts} / ${party.lastPlaceComebackRate} / ${party.trailComebackRate}`);
  for (const [name, row] of Object.entries(party.humans)) {
    lines.push(`human ${name.padEnd(10)} win ${row.winRate.toFixed(3)}  place ${row.meanPlace}  bank ${row.meanBankroll}  bust ${row.bustRate.toFixed(3)}`);
  }
  lines.push("");
  lines.push("== Override experiments ==");
  for (const row of report.overrides) lines.push(JSON.stringify(row));
  return lines.join("\n");
}

function main() {
  const args = parseArgs(process.argv);
  const cfg = defaultConfig(args.overrides);
  const t0 = performance.now();
  const partyHands = runPartyHands(args, cfg);
  const rates = { winRate: WIN_RATE, partyWinRate: partyHands.partyWinRate };
  const solo = runSolo(args, cfg);
  const bankrolls = runBankrolls(args, cfg);
  const partyMatches = runPartyMatches(args, cfg, rates, "listed");
  const overrides = args.skipOverrides ? [] : runOverrideExperiments(args, cfg, rates);
  const report = {
    elapsedMs: Math.round(performance.now() - t0),
    settings: {
      startingStack: cfg.startingStack,
      blinds: [cfg.smallBlind, cfg.bigBlind],
      marginBps: cfg.marginBps,
      maxOdds: cfg.maxOdds,
      startingBalance: cfg.startingBalance,
      typicalStake: cfg.typicalStake,
      party: {
        startingBankroll: PARTY_CONFIG.startingBankroll,
        rounds: PARTY_CONFIG.rounds,
        stakes: PARTY_CONFIG.stakes,
        minOdds: cfg.partyMinOdds,
        maxOdds: cfg.partyMaxOdds,
        houseMargin: cfg.partyMargin,
        quickPlaySize: PARTY_CONFIG.quickPlaySize,
      },
      styles: "sharedStyles / DEFAULT_STYLES (live browser)",
      roster: "pickLineup, Soni always seated",
    },
    solo,
    bankrolls,
    partyHands: {
      hands: partyHands.hands,
      perFly: partyHands.perFly,
      strategies: partyHands.strategies,
    },
    partyMatches,
    overrides,
  };
  if (args.json) console.log(JSON.stringify(report, null, 2));
  else if (!args.quiet) console.log(printReport(report));
}

main();
