#!/usr/bin/env node
/**
 * Headless balance simulator for Full Houseflies.
 *
 * Uses the live browser settings: pickLineup roster, DEFAULT_STYLES via
 * sharedStyles (Node would otherwise overlay config/styles.json), stack 1000,
 * blinds 5/10, house.js odds and payouts, and party rules/bots/engine.
 *
 *   node scripts/balance.mjs
 *   node scripts/balance.mjs --games 40 --sessions 80 --party 400 --json
 *   node scripts/balance.mjs --override maxOdds=2000 --override marginBps=0
 *
 * Does not write files, does not touch src/ui, and does not call the network.
 */
import { HOUSE, payoutFor, priceOdds, roundCap } from "../src/betting/house.js";
import { pickLineup } from "../src/brains/roster.js";
import { FLY_CATALOG } from "../src/brains/styles.js";
import {
  createTable,
  dealHand,
  sharedStyles,
  step,
} from "../src/contract.js";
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

const CATALOG_IDS = FLY_CATALOG.map((fly) => fly.id);
const STYLE_OF = Object.fromEntries(FLY_CATALOG.map((fly) => [fly.id, fly.style]));
const NAME_OF = Object.fromEntries(FLY_CATALOG.map((fly) => [fly.id, fly.name]));

function parseArgs(argv) {
  const args = {
    seed: 1,
    games: 48,
    gameCap: 2000,
    sessions: 90,
    sessionHands: 140,
    party: 600,
    partyHands: 3600,
    warmup: 2400,
    openingTables: 400,
    overrides: {},
    json: false,
    quiet: false,
    skipOverrides: false,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === "--seed") args.seed = Number(next());
    else if (a === "--games") args.games = Number(next());
    else if (a === "--game-cap") args.gameCap = Number(next());
    else if (a === "--sessions") args.sessions = Number(next());
    else if (a === "--session-hands") args.sessionHands = Number(next());
    else if (a === "--party") args.party = Number(next());
    else if (a === "--party-hands") args.partyHands = Number(next());
    else if (a === "--warmup") args.warmup = Number(next());
    else if (a === "--opening-tables") args.openingTables = Number(next());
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

function emptyFlyStats() {
  return {
    seated: 0,
    dealt: 0,
    handWins: 0,
    gameWins: 0,
    busts: 0,
    games: 0,
  };
}

function add(map, key, n = 1) {
  map[key] = (map[key] || 0) + n;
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

function playHand(table) {
  dealHand(table);
  let guard = 0;
  while (table.phase === "betting") {
    step(table);
    guard += 1;
    if (guard > 260) throw new Error("hand exceeded the action cap");
  }
  return table.lastSettlement;
}

function soloWinners(table, settlement) {
  const ids = [...new Set((settlement?.winners || []).map((row) => row.id))];
  return ids.map((id) => table.flies.findIndex((fly) => fly.id === id) + 1).filter((seat) => seat > 0);
}

function liveFlies(table) {
  return table.flies.filter((fly) => fly.stack > 0);
}

function makeSoloTable(seed, flies, cfg) {
  return createTable({
    seed: seed >>> 0,
    flies,
    styles: sharedStyles(flies),
    startingStack: cfg.startingStack,
    smallBlind: cfg.smallBlind,
    bigBlind: cfg.bigBlind,
  });
}

function priceFromHistory(history, names, marginBps, maxOdds) {
  const key = [...names].sort().join("|");
  const wins = names.map(() => 0);
  let hands = 0;
  for (const row of history) {
    if (row.key !== key) continue;
    hands += 1;
    for (const seat of row.winners) wins[seat - 1] += 1 / row.winners.length;
  }
  return priceOdds(wins, hands, marginBps, maxOdds);
}

function catalogOdds(flies, rates, marginBps, maxOdds) {
  const raw = flies.map((fly) => Math.max(1e-6, rates[fly.id] || 1 / flies.length));
  const sum = raw.reduce((s, v) => s + v, 0);
  return flies.map((_, i) => {
    const p = raw[i] / sum;
    const priced = Math.trunc((10_000 / (p * (10_000 + marginBps))) * 100);
    return Math.max(101, Math.min(maxOdds, priced));
  });
}

function liveOdds(flies, rates, marginBps, maxOdds) {
  const live = flies.map((fly) => (fly.stack > 0 ? Math.max(1e-6, rates[fly.id] || 1 / 6) : 0));
  const sum = live.reduce((s, v) => s + v, 0) || 1;
  return flies.map((fly, i) => {
    if (fly.stack <= 0) return maxOdds;
    const p = live[i] / sum;
    const priced = Math.trunc((10_000 / (p * (10_000 + marginBps))) * 100);
    return Math.max(101, Math.min(maxOdds, priced));
  });
}

function liveHistoryOdds(history, flies, marginBps, maxOdds) {
  const liveIdx = flies.map((fly, i) => (fly.stack > 0 ? i : -1)).filter((i) => i >= 0);
  const key = [...flies.map((fly) => fly.name)].sort().join("|");
  const wins = liveIdx.map(() => 0);
  let hands = 0;
  for (const row of history) {
    if (row.key !== key) continue;
    hands += 1;
    for (let j = 0; j < liveIdx.length; j++) {
      const seat = liveIdx[j] + 1;
      if (row.winners.includes(seat)) wins[j] += 1 / row.winners.length;
    }
  }
  const priced = priceOdds(wins, hands, marginBps, maxOdds);
  return flies.map((fly, i) => {
    const at = liveIdx.indexOf(i);
    return at >= 0 ? priced[at] : maxOdds;
  });
}

function pickExtreme(odds, alive, better, rand) {
  const pool = [];
  let best = null;
  for (let i = 0; i < odds.length; i++) {
    if (alive && !alive[i]) continue;
    if (best == null || better(odds[i], best)) {
      best = odds[i];
      pool.length = 0;
      pool.push(i);
    } else if (odds[i] === best) pool.push(i);
  }
  if (!pool.length) return -1;
  if (pool.length === 1 || !rand) return pool[0];
  return pool[Math.floor(rand() * pool.length)];
}

function pickFavorite(odds, alive, rand) {
  return pickExtreme(odds, alive, (a, b) => a < b, rand);
}

function pickLongshot(odds, alive, rand) {
  return pickExtreme(odds, alive, (a, b) => a > b, rand);
}

function settleBet(stake, oddsHundredths, winnerSeats, seat) {
  const winners = new Set(winnerSeats);
  if (!winners.has(seat)) return 0;
  return payoutFor(stake, oddsHundredths, winners.size);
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

function defaultConfig(overrides = {}) {
  return {
    startingStack: overrides.startingStack ?? 1000,
    smallBlind: overrides.smallBlind ?? 5,
    bigBlind: overrides.bigBlind ?? 10,
    marginBps: overrides.marginBps ?? HOUSE.MARGIN_BPS,
    maxOdds: overrides.maxOdds ?? HOUSE.MAX_ODDS,
    startingBalance: overrides.startingBalance ?? HOUSE.STARTING_BALANCE,
    typicalStake: overrides.typicalStake ?? 500,
    priceMode: overrides.priceMode ?? "history",
    skipBusted: overrides.skipBusted == null ? true : Boolean(overrides.skipBusted),
    partyMaxOdds: overrides.partyMaxOdds ?? PARTY_CONFIG.maxOdds,
    partyMinOdds: overrides.partyMinOdds ?? PARTY_CONFIG.minOdds,
    partyMargin: overrides.partyMargin ?? PARTY_CONFIG.houseMargin,
  };
}

function measureCatalogRates(seed, hands, cfg) {
  const rates = Object.fromEntries(CATALOG_IDS.map((id) => [id, { dealt: 0, wins: 0 }]));
  const rng = makeRng(mix(seed, 91));
  let played = 0;
  let table = null;
  let flies = null;
  while (played < hands) {
    if (!table || liveFlies(table).length < 2) {
      flies = pickLineup(() => rng.next());
      table = makeSoloTable(mix(seed, 1000 + played), flies, cfg);
    }
    const alive = table.flies.map((fly) => fly.stack > 0);
    const settlement = playHand(table);
    const winners = new Set((settlement.winners || []).map((row) => row.id));
    const k = Math.max(1, winners.size);
    for (let i = 0; i < table.flies.length; i++) {
      if (!alive[i]) continue;
      const fly = table.flies[i];
      rates[fly.id].dealt += 1;
      if (winners.has(fly.id)) rates[fly.id].wins += 1 / k;
    }
    played += 1;
  }
  const winRate = {};
  for (const id of CATALOG_IDS) {
    winRate[id] = rates[id].dealt ? rates[id].wins / rates[id].dealt : 1 / 6;
  }
  return { winRate, raw: rates, hands: played };
}

function runSoloGames(args, cfg, rates) {
  const flies = Object.fromEntries(CATALOG_IDS.map((id) => [id, emptyFlyStats()]));
  const styles = {};
  const handsPerGame = [];
  const firstBustAt = [];
  let finished = 0;
  let unfinished = 0;
  let totalHands = 0;
  let preflop = 0;
  let boardShown = 0;
  let showdowns = 0;
  let splitHands = 0;
  let handsWithBustedSeat = 0;
  let twoPlayerHands = 0;
  let sixLiveHands = 0;

  for (let g = 0; g < args.games; g++) {
    const rng = makeRng(mix(args.seed, 2000 + g));
    const lineup = pickLineup(() => rng.next());
    const table = makeSoloTable(mix(args.seed, 3000 + g), lineup, cfg);
    for (const fly of lineup) {
      flies[fly.id].seated += 1;
      flies[fly.id].games += 1;
      add(styles, fly.style, 0);
    }
    let hands = 0;
    let firstBust = 0;
    const history = [];
    while (liveFlies(table).length >= 2 && hands < args.gameCap) {
      const alive = table.flies.map((fly) => fly.stack > 0);
      const settlement = playHand(table);
      hands += 1;
      totalHands += 1;
      const winnerSeats = soloWinners(table, settlement);
      if (!settlement.board?.length) preflop += 1;
      if (settlement.board?.length) boardShown += 1;
      if (settlement.showdown) showdowns += 1;
      if (winnerSeats.length > 1) splitHands += 1;
      if (alive.some((ok) => !ok)) handsWithBustedSeat += 1;
      if (alive.filter(Boolean).length === 2) twoPlayerHands += 1;
      if (alive.every(Boolean)) sixLiveHands += 1;
      const names = lineup.map((fly) => fly.name);
      history.push({ key: [...names].sort().join("|"), winners: winnerSeats });
      if (history.length > HOUSE.ODDS_HISTORY) history.shift();
      const winners = new Set((settlement.winners || []).map((row) => row.id));
      const k = Math.max(1, winners.size);
      for (let i = 0; i < table.flies.length; i++) {
        const fly = table.flies[i];
        if (!alive[i]) continue;
        flies[fly.id].dealt += 1;
        if (winners.has(fly.id)) flies[fly.id].handWins += 1 / k;
      }
      if (!firstBust && table.flies.some((fly) => fly.stack <= 0)) firstBust = hands;
    }
    handsPerGame.push(hands);
    if (firstBust) firstBustAt.push(firstBust);
    const aliveNow = liveFlies(table);
    if (aliveNow.length < 2) finished += 1;
    else unfinished += 1;
    const winner = aliveNow.length === 1
      ? aliveNow[0]
      : table.flies.slice().sort((a, b) => b.stack - a.stack)[0];
    flies[winner.id].gameWins += 1;
    for (const fly of table.flies) {
      if (fly.stack <= 0) flies[fly.id].busts += 1;
    }
  }

  const perFly = CATALOG_IDS.map((id) => {
    const row = flies[id];
    return {
      id,
      name: NAME_OF[id],
      style: STYLE_OF[id],
      seated: row.seated,
      dealt: row.dealt,
      handWinRate: round4(pct(row.handWins, row.dealt)),
      bustRate: round4(pct(row.busts, row.games)),
      gameWinRate: round4(pct(row.gameWins, row.games)),
      gameWinRateWhenSeated: round4(pct(row.gameWins, row.seated)),
    };
  });

  const perStyle = {};
  for (const row of perFly) {
    const slot = perStyle[row.style] || { dealt: 0, wins: 0, seated: 0, gameWins: 0, busts: 0, games: 0 };
    slot.dealt += row.dealt;
    slot.wins += row.handWinRate * row.dealt;
    slot.seated += row.seated;
    slot.gameWins += row.gameWinRateWhenSeated * row.seated;
    slot.busts += row.bustRate * row.seated;
    slot.games += row.seated;
    perStyle[row.style] = slot;
  }

  return {
    games: args.games,
    finished,
    unfinished,
    unfinishedRate: round4(pct(unfinished, args.games)),
    hands: totalHands,
    handsPerGameMean: round3(mean(handsPerGame)),
    handsPerGameMedian: median(handsPerGame),
    firstBustMedian: median(firstBustAt),
    firstBustMean: round3(mean(firstBustAt)),
    preflopEndRate: round4(pct(preflop, totalHands)),
    boardShownRate: round4(pct(boardShown, totalHands)),
    showdownRate: round4(pct(showdowns, totalHands)),
    splitRate: round4(pct(splitHands, totalHands)),
    handsWithBustedSeatRate: round4(pct(handsWithBustedSeat, totalHands)),
    twoPlayerHandRate: round4(pct(twoPlayerHands, totalHands)),
    sixLiveHandRate: round4(pct(sixLiveHands, totalHands)),
    perFly,
    perStyle: Object.fromEntries(Object.entries(perStyle).map(([style, slot]) => [style, {
      handWinRate: round4(pct(slot.wins, slot.dealt)),
      gameWinRateWhenSeated: round4(pct(slot.gameWins, slot.seated)),
      bustRate: round4(pct(slot.busts, slot.games)),
    }])),
    catalogWinRate: rates.winRate,
  };
}

function strategyFns(cfg) {
  return {
    favorite: (ctx) => pickFavorite(ctx.odds, cfg.skipBusted ? ctx.alive : null, ctx.rand),
    longshot: (ctx) => pickLongshot(ctx.odds, cfg.skipBusted ? ctx.alive : null, ctx.rand),
    random: (ctx) => {
      const pool = ctx.alive.map((ok, i) => (ok || !cfg.skipBusted ? i : -1)).filter((i) => i >= 0);
      return pool[Math.floor(ctx.rand() * pool.length)];
    },
    soni: (ctx) => {
      const i = ctx.flies.findIndex((fly) => fly.id === "soni");
      if (i < 0 || (cfg.skipBusted && !ctx.alive[i])) return -1;
      return i;
    },
    maniac: (ctx) => {
      const i = ctx.flies.findIndex((fly) => fly.style === "maniac" && fly.stack > 0);
      return i >= 0 ? i : pickFavorite(ctx.odds, true);
    },
    nit: (ctx) => {
      const i = ctx.flies.findIndex((fly) => fly.style === "tight-passive" && fly.stack > 0);
      return i >= 0 ? i : pickLongshot(ctx.odds, true);
    },
  };
}

function runBettingSessions(args, cfg, rates) {
  const names = [
    "favorite", "longshot", "random", "spread", "soni", "maniac", "nit",
    ...CATALOG_IDS.map((id) => `always:${id}`),
  ];
  const tracks = Object.fromEntries(names.map((name) => [name, roiTracker()]));
  const bank = {
    typicalFavorite: [],
    typicalRandom: [],
    typicalLongshot: [],
    maxFavorite: [],
    minRandom: [],
  };
  let hands = 0;
  let openingEqual = 0;
  let openingHands = 0;
  let overroundSum = 0;
  let liveOverroundSum = 0;
  let pricedHands = 0;
  let sixLiveHands = 0;
  let firstHandFavoriteRoi = [];
  const sixLive = {
    favorite: roiTracker(),
    longshot: roiTracker(),
    random: roiTracker(),
    spread: roiTracker(),
    maniac: roiTracker(),
  };
  const openOdds = priceOdds([0, 0, 0, 0, 0, 0], 0, cfg.marginBps, cfg.maxOdds);

  for (let s = 0; s < args.sessions; s++) {
    const rng = makeRng(mix(args.seed, 4000 + s));
    let lineup = pickLineup(() => rng.next());
    let table = makeSoloTable(mix(args.seed, 5000 + s), lineup, cfg);
    const history = [];
    const wallets = {
      typicalFavorite: cfg.startingBalance,
      typicalRandom: cfg.startingBalance,
      typicalLongshot: cfg.startingBalance,
      maxFavorite: cfg.startingBalance,
      minRandom: cfg.startingBalance,
    };
    const broke = {
      typicalFavorite: false,
      typicalRandom: false,
      typicalLongshot: false,
      maxFavorite: false,
      minRandom: false,
    };
    const pickers = strategyFns(cfg);
    const sessionRand = makeRng(mix(args.seed, 6000 + s));

    for (let h = 0; h < args.sessionHands; h++) {
      if (liveFlies(table).length < 2) {
        lineup = pickLineup(() => rng.next());
        table = makeSoloTable(mix(args.seed, 7000 + s * 100 + h), lineup, cfg);
        history.length = 0;
      }
      const flies = table.flies;
      const alive = flies.map((fly) => fly.stack > 0);
      let odds;
      if (cfg.priceMode === "catalog") odds = catalogOdds(flies, rates.sixMaxWinRate || rates.winRate, cfg.marginBps, cfg.maxOdds);
      else if (cfg.priceMode === "live") odds = liveOdds(flies, rates.sixMaxWinRate || rates.winRate, cfg.marginBps, cfg.maxOdds);
      else if (cfg.priceMode === "live-history") odds = liveHistoryOdds(history, flies, cfg.marginBps, cfg.maxOdds);
      else odds = priceFromHistory(history, flies.map((fly) => fly.name), cfg.marginBps, cfg.maxOdds);

      if (h === 0) {
        openingHands += 1;
        if (odds.every((o) => o === openOdds[0])) openingEqual += 1;
      }
      overroundSum += odds.reduce((sum, o) => sum + 100 / o, 0);
      liveOverroundSum += odds.reduce((sum, o, i) => sum + (alive[i] ? 100 / o : 0), 0);
      pricedHands += 1;
      const sixUp = alive.every(Boolean);

      const ctx = { odds, flies, alive, rand: () => sessionRand.next() };
      const winnerPreviewStake = 100;
      const settlement = playHand(table);
      const winnerSeats = soloWinners(table, settlement);
      hands += 1;
      history.push({
        key: [...flies.map((fly) => fly.name)].sort().join("|"),
        winners: winnerSeats,
      });
      if (history.length > HOUSE.ODDS_HISTORY) history.shift();

      const apply = (name, index) => {
        if (index == null || index < 0) return;
        const paid = settleBet(winnerPreviewStake, odds[index], winnerSeats, index + 1);
        noteRoi(tracks[name], winnerPreviewStake, paid);
      };
      apply("favorite", pickers.favorite(ctx));
      apply("longshot", pickers.longshot(ctx));
      apply("random", pickers.random(ctx));
      apply("soni", pickers.soni(ctx));
      apply("maniac", pickers.maniac(ctx));
      apply("nit", pickers.nit(ctx));
      for (let i = 0; i < flies.length; i++) {
        if (cfg.skipBusted && !alive[i]) continue;
        apply(`always:${flies[i].id}`, i);
      }

      let spreadStake = 0;
      let spreadPaid = 0;
      for (let i = 0; i < flies.length; i++) {
        if (cfg.skipBusted && !alive[i]) continue;
        spreadStake += winnerPreviewStake;
        spreadPaid += settleBet(winnerPreviewStake, odds[i], winnerSeats, i + 1);
      }
      noteRoi(tracks.spread, spreadStake, spreadPaid);

      if (sixUp) {
        sixLiveHands += 1;
        const fav = pickers.favorite(ctx);
        const dog = pickers.longshot(ctx);
        const rnd = pickers.random(ctx);
        const man = pickers.maniac(ctx);
        noteRoi(sixLive.favorite, winnerPreviewStake, settleBet(winnerPreviewStake, odds[fav], winnerSeats, fav + 1));
        noteRoi(sixLive.longshot, winnerPreviewStake, settleBet(winnerPreviewStake, odds[dog], winnerSeats, dog + 1));
        noteRoi(sixLive.random, winnerPreviewStake, settleBet(winnerPreviewStake, odds[rnd], winnerSeats, rnd + 1));
        if (man >= 0 && alive[man]) {
          noteRoi(sixLive.maniac, winnerPreviewStake, settleBet(winnerPreviewStake, odds[man], winnerSeats, man + 1));
        }
        let sixSpreadStake = 0;
        let sixSpreadPaid = 0;
        for (let i = 0; i < flies.length; i++) {
          sixSpreadStake += winnerPreviewStake;
          sixSpreadPaid += settleBet(winnerPreviewStake, odds[i], winnerSeats, i + 1);
        }
        noteRoi(sixLive.spread, sixSpreadStake, sixSpreadPaid);
      }

      if (h === 0) {
        const fav = pickFavorite(odds, alive, () => sessionRand.next());
        firstHandFavoriteRoi.push(
          settleBet(winnerPreviewStake, odds[fav], winnerSeats, fav + 1) / winnerPreviewStake - 1,
        );
      }

      const placeTypical = (walletKey, index, stakeWanted) => {
        if (broke[walletKey] || index < 0) return;
        const cap = roundCap(wallets[walletKey], 0);
        const stake = Math.min(stakeWanted, cap, wallets[walletKey], HOUSE.MAX_BET);
        if (stake < HOUSE.MIN_BET) {
          broke[walletKey] = true;
          return;
        }
        wallets[walletKey] -= stake;
        wallets[walletKey] += settleBet(stake, odds[index], winnerSeats, index + 1);
        if (wallets[walletKey] < HOUSE.MIN_BET) broke[walletKey] = true;
      };
      placeTypical("typicalFavorite", pickers.favorite(ctx), cfg.typicalStake);
      placeTypical("typicalRandom", pickers.random(ctx), cfg.typicalStake);
      placeTypical("typicalLongshot", pickers.longshot(ctx), cfg.typicalStake);
      placeTypical("maxFavorite", pickers.favorite(ctx), roundCap(wallets.maxFavorite, 0));
      placeTypical("minRandom", pickers.random(ctx), HOUSE.MIN_BET);
    }

    for (const key of Object.keys(bank)) bank[key].push(broke[key] ? 1 : 0);
  }

  const strategies = {};
  for (const name of names) strategies[name] = summarizeRoi(tracks[name]);

  return {
    sessions: args.sessions,
    sessionHands: args.sessionHands,
    hands,
    openingEqualRate: round4(pct(openingEqual, openingHands)),
    openingOdds: openOdds[0] / 100,
    meanOverround: round4(overroundSum / pricedHands),
    meanLiveOverround: round4(liveOverroundSum / pricedHands),
    sixLiveHands,
    sixLiveShare: round4(pct(sixLiveHands, hands)),
    firstHandFavoriteRoi: round4(mean(firstHandFavoriteRoi)),
    strategies,
    sixLiveStrategies: Object.fromEntries(Object.entries(sixLive).map(([name, track]) => [name, summarizeRoi(track)])),
    brokeRate: Object.fromEntries(Object.entries(bank).map(([key, rows]) => [key, round4(mean(rows))])),
  };
}

function partyConfig(cfg, rates, mode) {
  const extra = {
    minOdds: cfg.partyMinOdds,
    maxOdds: cfg.partyMaxOdds,
    houseMargin: cfg.partyMargin,
  };
  return extra;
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

function runOpeningMarket(args, cfg, rates) {
  const tracks = {
    favorite: roiTracker(),
    longshot: roiTracker(),
    random: roiTracker(),
    spread: roiTracker(),
    maniac: roiTracker(),
    nit: roiTracker(),
    soni: roiTracker(),
  };
  const perFly = Object.fromEntries(CATALOG_IDS.map((id) => [id, roiTracker()]));
  let hands = 0;
  let firstHands = 0;
  const firstTracks = {
    favorite: roiTracker(),
    maniac: roiTracker(),
    random: roiTracker(),
    spread: roiTracker(),
  };
  const openOdds = priceOdds([0, 0, 0, 0, 0, 0], 0, cfg.marginBps, cfg.maxOdds);
  for (let t = 0; t < args.openingTables; t++) {
    const rng = makeRng(mix(args.seed, 11000 + t));
    const lineup = pickLineup(() => rng.next());
    const table = makeSoloTable(mix(args.seed, 12000 + t), lineup, cfg);
    const history = [];
    const rand = makeRng(mix(args.seed, 13000 + t));
    const pickers = strategyFns(cfg);
    let guard = 0;
    while (liveFlies(table).length === 6 && guard < 40) {
      const flies = table.flies;
      const alive = flies.map(() => true);
      let odds;
      if (cfg.priceMode === "catalog") odds = catalogOdds(flies, rates.sixMaxWinRate || rates.winRate, cfg.marginBps, cfg.maxOdds);
      else odds = priceFromHistory(history, flies.map((fly) => fly.name), cfg.marginBps, cfg.maxOdds);
      const ctx = { odds, flies, alive, rand: () => rand.next() };
      const settlement = playHand(table);
      const winnerSeats = soloWinners(table, settlement);
      history.push({
        key: [...flies.map((fly) => fly.name)].sort().join("|"),
        winners: winnerSeats,
      });
      hands += 1;
      guard += 1;
      const apply = (track, index) => {
        if (index == null || index < 0) return;
        noteRoi(track, 100, settleBet(100, odds[index], winnerSeats, index + 1));
      };
      apply(tracks.favorite, pickers.favorite(ctx));
      apply(tracks.longshot, pickers.longshot(ctx));
      apply(tracks.random, pickers.random(ctx));
      apply(tracks.maniac, pickers.maniac(ctx));
      apply(tracks.nit, pickers.nit(ctx));
      apply(tracks.soni, pickers.soni(ctx));
      let spreadPaid = 0;
      for (let i = 0; i < flies.length; i++) {
        spreadPaid += settleBet(100, odds[i], winnerSeats, i + 1);
        apply(perFly[flies[i].id], i);
      }
      noteRoi(tracks.spread, 600, spreadPaid);
      if (guard === 1) {
        firstHands += 1;
        apply(firstTracks.favorite, pickers.favorite(ctx));
        apply(firstTracks.maniac, pickers.maniac(ctx));
        apply(firstTracks.random, pickers.random(ctx));
        let firstSpread = 0;
        for (let i = 0; i < flies.length; i++) firstSpread += settleBet(100, openOdds[i], winnerSeats, i + 1);
        noteRoi(firstTracks.spread, 600, firstSpread);
      }
    }
  }
  return {
    tables: args.openingTables,
    hands,
    firstHands,
    strategies: Object.fromEntries(Object.entries(tracks).map(([name, track]) => [name, summarizeRoi(track)])),
    firstHand: Object.fromEntries(Object.entries(firstTracks).map(([name, track]) => [name, summarizeRoi(track)])),
    perFly: Object.fromEntries(Object.entries(perFly).map(([id, track]) => [id, summarizeRoi(track)])),
  };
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

function runOverrideExperiments(args, cfg, rates) {
  const experiments = [
    { name: "raise-max-odds-20x", patch: { maxOdds: 2000 } },
    { name: "catalog-open-odds", patch: { priceMode: "catalog" } },
    { name: "live-stack-odds", patch: { priceMode: "live" } },
    { name: "live-history-odds", patch: { priceMode: "live-history" } },
    { name: "zero-margin", patch: { marginBps: 0 } },
    { name: "party-measured-priors", patch: { partyPriors: "measured" } },
    { name: "party-max-odds-20", patch: { partyMaxOdds: 20 } },
    { name: "opening-catalog-odds", patch: { priceMode: "catalog" } },
  ];
  const out = [];
  const slim = {
    ...args,
    games: 0,
    sessions: Math.max(24, Math.round(args.sessions / 3)),
    sessionHands: args.sessionHands,
    party: Math.max(120, Math.round(args.party / 3)),
    partyHands: 0,
  };
  for (const exp of experiments) {
    const next = defaultConfig({ ...args.overrides, ...exp.patch });
    if (exp.name === "opening-catalog-odds") {
      const opening = runOpeningMarket({ ...args, openingTables: Math.max(160, Math.round(args.openingTables / 2)) }, next, rates);
      out.push({
        name: exp.name,
        favorite: opening.strategies.favorite,
        longshot: opening.strategies.longshot,
        random: opening.strategies.random,
        spread: opening.strategies.spread,
        maniac: opening.strategies.maniac,
        nit: opening.strategies.nit,
      });
      continue;
    }
    if (exp.patch.partyPriors === "measured") {
      const party = runPartyMatches(slim, next, rates, "measured");
      out.push({
        name: exp.name,
        partyFavoriteWinRate: party.humans.favorite.winRate,
        partyMeasuredWinRate: party.humans.measured.winRate,
        partyLongshotWinRate: party.humans.longshot.winRate,
      });
      continue;
    }
    if (exp.name.startsWith("party-")) {
      const hands = runPartyHands({ ...args, partyHands: Math.max(600, Math.round(args.partyHands / 3)) }, next);
      out.push({ name: exp.name, strategies: hands.strategies });
      continue;
    }
    const betting = runBettingSessions(slim, next, rates);
    out.push({
      name: exp.name,
      favorite: betting.strategies.favorite,
      longshot: betting.strategies.longshot,
      random: betting.strategies.random,
      spread: betting.strategies.spread,
      maniac: betting.strategies.maniac,
      nit: betting.strategies.nit,
      brokeTypicalFavorite: betting.brokeRate.typicalFavorite,
    });
  }
  return out;
}

function printReport(report) {
  const lines = [];
  const p = (label, value) => lines.push(`${label}: ${value}`);
  lines.push("Full Houseflies balance run");
  lines.push(`elapsed ${report.elapsedMs} ms`);
  lines.push("");
  lines.push("== Solo tournaments ==");
  const solo = report.solo;
  p("games", `${solo.games} (${solo.finished} finished, ${solo.unfinished} hit cap)`);
  p("hands / game mean, median", `${solo.handsPerGameMean}, ${solo.handsPerGameMedian}`);
  p("first bust median hand", solo.firstBustMedian);
  p("preflop-end / board shown / showdown", `${solo.preflopEndRate} / ${solo.boardShownRate} / ${solo.showdownRate}`);
  p("hands with a busted seat", solo.handsWithBustedSeatRate);
  p("six-live / two-player hands", `${solo.sixLiveHandRate} / ${solo.twoPlayerHandRate}`);
  lines.push("fly  seated  handWin  bust  gameWinWhenSeated");
  for (const row of solo.perFly) {
    lines.push(`${row.id.padEnd(6)} ${String(row.seated).padStart(6)}  ${row.handWinRate.toFixed(3)}   ${row.bustRate.toFixed(3)}  ${row.gameWinRateWhenSeated.toFixed(3)}`);
  }
  lines.push("");
  lines.push("== Solo betting sessions ==");
  const bet = report.betting;
  p("opening equal-odds rate", bet.openingEqualRate);
  p("opening odds", bet.openingOdds);
  p("mean overround (sum 1/odds)", bet.meanOverround);
  p("mean live-seat overround", bet.meanLiveOverround);
  p("six-live hand share", bet.sixLiveShare);
  p("first-hand favorite ROI", bet.firstHandFavoriteRoi);
  for (const [name, row] of Object.entries(bet.strategies)) {
    if (name.startsWith("always:") && row.hands < 50) continue;
    lines.push(`${name.padEnd(16)} ROI ${row.roi.toFixed(3)} ± ${row.roiSe.toFixed(3)}  hit ${row.hitRate.toFixed(3)}  n=${row.hands}${row.reliableEdge ? "  EDGE" : ""}`);
  }
  lines.push("six-live only:");
  for (const [name, row] of Object.entries(bet.sixLiveStrategies)) {
    lines.push(`  ${name.padEnd(14)} ROI ${row.roi.toFixed(3)} ± ${row.roiSe.toFixed(3)}  hit ${row.hitRate.toFixed(3)}  n=${row.hands}${row.reliableEdge ? "  EDGE" : ""}`);
  }
  p("broke rates", JSON.stringify(bet.brokeRate));
  lines.push("");
  lines.push("== Opening six-live market ==");
  p("tables / hands / first hands", `${report.opening.tables} / ${report.opening.hands} / ${report.opening.firstHands}`);
  for (const [name, row] of Object.entries(report.opening.strategies)) {
    lines.push(`${name.padEnd(16)} ROI ${row.roi.toFixed(3)} ± ${row.roiSe.toFixed(3)}  hit ${row.hitRate.toFixed(3)}  n=${row.hands}${row.reliableEdge ? "  EDGE" : ""}`);
  }
  lines.push("first hand:");
  for (const [name, row] of Object.entries(report.opening.firstHand)) {
    lines.push(`  ${name.padEnd(14)} ROI ${row.roi.toFixed(3)} ± ${row.roiSe.toFixed(3)}  n=${row.hands}${row.reliableEdge ? "  EDGE" : ""}`);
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
  lines.push("== Party matches (1 human + 3 bots) ==");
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
  const rates = measureCatalogRates(args.seed, args.warmup, cfg);
  const partyHands = runPartyHands(args, cfg);
  rates.partyWinRate = partyHands.partyWinRate;
  rates.sixMaxWinRate = partyHands.partyWinRate;
  const solo = runSoloGames(args, cfg, rates);
  const betting = runBettingSessions(args, cfg, rates);
  const opening = runOpeningMarket(args, cfg, rates);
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
    warmup: { hands: rates.hands, winRate: Object.fromEntries(Object.entries(rates.winRate).map(([k, v]) => [k, round4(v)])) },
    solo,
    betting,
    opening,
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
