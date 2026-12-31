#!/usr/bin/env node
/**
 * Isolated backend / engine baselines for a later optimization pass.
 *
 *   node fly-poker/scripts/bench-backend.mjs
 *   node fly-poker/scripts/bench-backend.mjs --json
 *
 * Measures poker simulation, local betting, and the party engine.
 * Reads no .env files and opens no network ports.
 */
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { performance } from "node:perf_hooks";

const HERE = dirname(fileURLToPath(import.meta.url));
const FLY = resolve(HERE, "..");
const NAMES = ["Vera", "Buzz", "Nib", "Callie", "Mani", "Soni"];

const args = new Set(process.argv.slice(2));
const WANT_JSON = args.has("--json");

const pct = (xs, p) => {
  if (!xs.length) return null;
  const s = xs.slice().sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))];
};
const avg = (xs) => (xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : null);
const sum = (xs) => xs.reduce((s, v) => s + v, 0);
const f = (n, d = 3) => (n == null || !Number.isFinite(n) ? "n/a" : n.toFixed(d));
const time = (fn) => {
  const t = performance.now();
  const out = fn();
  return [performance.now() - t, out];
};
const stats = (xs) => ({
  n: xs.length,
  avg: avg(xs),
  p50: pct(xs, 0.5),
  p99: pct(xs, 0.99),
  max: xs.length ? Math.max(...xs) : null,
});

function log(line) {
  if (!WANT_JSON) console.log(line);
}

async function importFly(rel) {
  return import(pathToFileURL(join(FLY, rel)).href);
}

function createManualClock() {
  let t = 0;
  let nextId = 1;
  const timers = new Map();
  return {
    now: () => t,
    after(ms, fn) {
      const id = nextId++;
      timers.set(id, { at: t + Math.max(0, ms), fn });
      return id;
    },
    cancel(id) { timers.delete(id); },
    clear() { timers.clear(); },
    pause() {},
    resume() {},
    drain(limit = 20000) {
      let n = 0;
      while (timers.size) {
        if (++n > limit) throw new Error("manual clock drain limit");
        let pick = null;
        let soon = Infinity;
        for (const [id, timer] of timers) {
          if (timer.at < soon) { soon = timer.at; pick = id; }
        }
        t = Math.max(t, soon);
        const timer = timers.get(pick);
        timers.delete(pick);
        timer.fn();
      }
    },
  };
}

async function benchPoker() {
  const {
    createTable, dealHand, step, getPublicState, getFlyInspection, hashTable, sharedStyles, FLIES,
  } = await importFly("src/contract.js");
  const { estimateEquity } = await importFly("src/poker/equity.js");
  const { evaluate } = await importFly("src/poker/evaluator.js");
  const { lineupFor, fliesFor, roundTable, runRound, mixSeed } = await importFly("src/party/engine.js");

  const flies = FLIES;
  for (let i = 0; i < 40; i++) {
    const table = createTable({ seed: 1000 + i, flies, styles: sharedStyles(flies) });
    dealHand(table);
    while (table.phase === "betting") step(table);
  }

  const dealMs = [];
  const stepMs = [];
  const endMs = [];
  const handMs = [];
  const publicMs = [];
  const inspectMs = [];
  const hashMs = [];
  const tickMs = [];
  let actions = 0;
  let hands = 0;
  const HANDS = 400;
  const table = createTable({ seed: 42, flies, styles: sharedStyles(flies) });
  for (let h = 0; h < HANDS; h++) {
    const [d] = time(() => dealHand(table));
    dealMs.push(d);
    const tHand = performance.now();
    while (table.phase === "betting") {
      const actorId = table.flies[table.hand.actor].id;
      const t0 = performance.now();
      const action = step(table);
      const stepCost = performance.now() - t0;
      (action?.handEnded ? endMs : stepMs).push(stepCost);
      actions += 1;
      if (h < 80) {
        publicMs.push(time(() => getPublicState(table))[0]);
        inspectMs.push(time(() => getFlyInspection(table, actorId))[0]);
        hashMs.push(time(() => hashTable(table))[0]);
        tickMs.push(time(() => {
          getPublicState(table);
          getFlyInspection(table, actorId);
        })[0]);
      }
    }
    handMs.push(performance.now() - tHand + d);
    hands += 1;
    // Keep a full six-max table: the live game starts at 1,000 and later hands
    // otherwise shrink as seats bust, which understates per-hand cost.
    table.flies.forEach((fly) => { fly.stack = table.startingStack; });
  }

  const partyHands = [];
  let partyActions = 0;
  for (let i = 0; i < 300; i++) {
    const ids = lineupFor(i);
    const seed = mixSeed(7, i);
    const [ms, result] = time(() => runRound(ids, seed, 1));
    partyHands.push(ms);
    partyActions += result.actions;
  }

  const hole = [0, 13];
  const flop = [1, 14, 27];
  const eqPre = [];
  const eqFlop = [];
  const evalMs = [];
  for (let i = 0; i < 2000; i++) {
    eqPre.push(time(() => estimateEquity(hole, [], 5))[0]);
    eqFlop.push(time(() => estimateEquity(hole, flop, 3))[0]);
    evalMs.push(time(() => evaluate(hole.concat(flop)))[0]);
  }

  const createMs = [];
  for (let i = 0; i < 80; i++) {
    createMs.push(time(() => createTable({ seed: i + 1, flies: fliesFor(lineupFor(i)), styles: sharedStyles(flies) }))[0]);
  }
  const partyCreate = [];
  for (let i = 0; i < 80; i++) {
    partyCreate.push(time(() => roundTable(lineupFor(i), mixSeed(3, i), 1))[0]);
  }

  return {
    solo: {
      hands,
      actions,
      actionsPerHand: actions / hands,
      deal: stats(dealMs),
      step: stats(stepMs),
      handEndingStep: stats(endMs),
      wholeHand: stats(handMs),
      getPublicState: stats(publicMs),
      getFlyInspection: stats(inspectMs),
      hashTable: stats(hashMs),
      browserTickPublicPlusInspect: stats(tickMs),
      createTableSharedStyles: stats(createMs),
    },
    partyHand: {
      n: partyHands.length,
      actionsPerHand: partyActions / partyHands.length,
      wholeHand: stats(partyHands),
      createRoundTable: stats(partyCreate),
    },
    micro: {
      estimateEquityPreflop: stats(eqPre),
      estimateEquityFlop: stats(eqFlop),
      evaluate7: stats(evalMs),
    },
  };
}

async function benchLocalBetting() {
  const { createLocalHouse } = await importFly("src/betting/local.js");
  const { memoryStore } = await importFly("src/betting/house.js");
  const { localTransport } = await importFly("src/betting/client.js");
  const { createSession } = await importFly("src/betting/session.js");

  const house = createLocalHouse({ storage: memoryStore(), npcCount: 100 });
  for (let i = 0; i < 20; i++) {
    const r = house.openRound({ players: NAMES, window_seconds: 10 });
    house.placeBet({ round_id: r.id, seat: 1, amount: 500 });
    house.lock(r.id);
    house.settle([1], r.id);
  }

  const open = [], bet = [], poll = [], lock = [], settle = [], round = [];
  const ROUNDS = 250;
  for (let i = 0; i < ROUNDS; i++) {
    const t0 = performance.now();
    const [o, opened] = time(() => house.openRound({ players: NAMES, window_seconds: 10 }));
    open.push(o);
    bet.push(time(() => house.placeBet({ round_id: opened.id, seat: (i % 6) + 1, amount: 500 }))[0]);
    poll.push(time(() => house.latest())[0]);
    lock.push(time(() => house.lock(opened.id))[0]);
    settle.push(time(() => house.settle([(i % 6) + 1], opened.id))[0]);
    round.push(performance.now() - t0);
  }

  const sessionHouse = createLocalHouse({ storage: memoryStore(), npcCount: 100 });
  const session = createSession(localTransport(sessionHouse), { players: NAMES });
  const sessionRound = [];
  for (let i = 0; i < 80; i++) {
    const t0 = performance.now();
    await session.open(10);
    await session.placeBet((i % 6) + 1, 500);
    await session.lock();
    await session.settle([(i % 6) + 1]);
    sessionRound.push(performance.now() - t0);
  }

  return {
    npcCount: 100,
    rounds: ROUNDS,
    open: stats(open),
    placeBet: stats(bet),
    pollLatest: stats(poll),
    lock: stats(lock),
    settle: stats(settle),
    fullRound: stats(round),
    sessionFullRound: stats(sessionRound),
  };
}

async function benchParty() {
  const { createRoomHost } = await importFly("src/party/host.js");
  const { createMatch, lockRound, settleRound, placeBet } = await importFly("src/party/rules.js");
  const { FLIES } = await importFly("src/contract.js");
  const { runRound, lineupFor, mixSeed, fliesFor } = await importFly("src/party/engine.js");
  const { createLocalTransport } = await importFly("src/party/transport/local.js");

  const rulesMs = [];
  for (let i = 0; i < 400; i++) {
    const ids = lineupFor(i + 20);
    const flies = fliesFor(ids);
    const players = [
      { id: "a", name: "Ada" }, { id: "b", name: "Bea" },
      { id: "c", name: "Cyd" }, { id: "d", name: "Dee" },
    ];
    rulesMs.push(time(() => {
      let match = createMatch({ players, flies });
      match = placeBet(match, "a", ids[0]);
      match = placeBet(match, "b", ids[1]);
      match = placeBet(match, "c", ids[2]);
      match = placeBet(match, "d", ids[3]);
      match = lockRound(match, () => 0);
      const result = runRound(ids, mixSeed(11, i), 1);
      settleRound(match, result.winners);
    })[0]);
  }

  const hostRound = [];
  const hostMatch = [];
  for (let m = 0; m < 12; m++) {
    const clock = createManualClock();
    const host = createRoomHost({
      code: "TEST",
      seed: 50 + m,
      clock,
      send: () => {},
      config: { betMs: 20, dealMs: 1, stepMs: 1, handMaxMs: 20, tailMs: 1, holdMs: 1, botMs: [1, 2] },
    });
    host.join("human", "You");
    host.addBot();
    host.addBot();
    host.addBot();
    const tMatch = performance.now();
    host.start();
    let guard = 0;
    while (guard++ < 40) {
      const t0 = performance.now();
      try { host.receive("human", { type: "bet", round: guard, flyId: "vera" }); } catch { /* phase moved */ }
      clock.drain();
      hostRound.push(performance.now() - t0);
      if (!host) break;
    }
    host.close();
    hostMatch.push(performance.now() - tMatch);
  }

  const localJoin = [];
  for (let i = 0; i < 8; i++) {
    const t0 = performance.now();
    const transport = createLocalTransport({
      seed: 90 + i,
      config: { betMs: 5, dealMs: 1, stepMs: 1, handMaxMs: 8, tailMs: 1, holdMs: 1, botMs: [1, 2] },
    });
    await transport.join({ nickname: "Bench" });
    localJoin.push(performance.now() - t0);
    transport.leave();
  }

  return {
    rulesPlusHand: stats(rulesMs),
    hostDrainSlice: stats(hostRound),
    hostMatchManualClock: stats(hostMatch),
    localQuickPlayJoin: stats(localJoin),
  };
}

function printStats(label, s, unit = "ms") {
  if (!s) return;
  log(`  ${label.padEnd(28)} avg ${f(s.avg)}  p50 ${f(s.p50)}  p99 ${f(s.p99)}  max ${f(s.max)} ${unit}  n=${s.n}`);
}

async function main() {
  const started = performance.now();
  log("Full Houseflies backend prep bench");
  log(`node ${process.version}`);
  log("");

  log("poker / table");
  const poker = await benchPoker();
  printStats("dealHand", poker.solo.deal);
  printStats("step", poker.solo.step);
  printStats("hand-ending step", poker.solo.handEndingStep);
  printStats("whole hand", poker.solo.wholeHand);
  printStats("getPublicState", poker.solo.getPublicState);
  printStats("getFlyInspection", poker.solo.getFlyInspection);
  printStats("hashTable", poker.solo.hashTable);
  printStats("public+inspect tick", poker.solo.browserTickPublicPlusInspect);
  log(`  actions/hand ${f(poker.solo.actionsPerHand, 2)}`);
  printStats("party runRound", poker.partyHand.wholeHand);
  printStats("estimateEquity pre", poker.micro.estimateEquityPreflop);
  printStats("estimateEquity flop", poker.micro.estimateEquityFlop);
  log("");

  log("local betting (100 NPCs, in-memory)");
  const betting = await benchLocalBetting();
  printStats("openRound", betting.open);
  printStats("placeBet", betting.placeBet);
  printStats("latest/poll", betting.pollLatest);
  printStats("lock", betting.lock);
  printStats("settle", betting.settle);
  printStats("full local round", betting.fullRound);
  printStats("session full round", betting.sessionFullRound);
  log("");

  log("party engine / host");
  const party = await benchParty();
  printStats("rules+runRound", party.rulesPlusHand);
  printStats("host match (manual clock)", party.hostMatchManualClock);
  printStats("local quick-play join", party.localQuickPlayJoin);
  log("");

  const elapsedMs = performance.now() - started;
  log("");
  log(`elapsed ${f(elapsedMs, 1)} ms`);

  const report = {
    measuredAt: new Date().toISOString(),
    elapsedMs,
    runtime: { node: process.version },
    poker,
    betting,
    party,
  };
  if (WANT_JSON) console.log(JSON.stringify(report, null, 2));
  if (elapsedMs > 30000) {
    console.error(`warning: bench ran ${f(elapsedMs, 0)} ms (target < 30000)`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
