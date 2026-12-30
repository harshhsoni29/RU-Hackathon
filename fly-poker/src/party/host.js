/**
 * The authority for one room. No DOM: it runs inside the local transport, inside the
 * hosting tab of the BroadcastChannel transport, and could run unchanged on a Node server.
 * It plays each hand headlessly and keeps its own clock, so no client's animation can stall it.
 */
import { botFor, botSlip } from './bots.js';
import { createClock } from './clock.js';
import { fliesFor, lineupFor, matchTable, mixSeed, replayMatch, runMatchRound, scoutTable, seeded } from './engine.js';
import { MODES, allLocked, capFor, setSlip, stakeFor, createMatch, endMatch, lockRound, mergeConfig, nextRound, placeBet, publicMatch, settleRound } from './rules.js';
import { MSG, cleanName, message, validateIntent } from './schema.js';

const PHASE_MSG = { betting: MSG.ROUND, playing: MSG.LOCK, settled: MSG.SETTLE, over: MSG.END };

/**
 * `open` makes a public room: nobody owns it, it starts by itself and bots fill empty seats.
 * Off a server, a player alone in one can start at will, is never dropped and ends the whole run.
 */
export function createRoomHost({ code = null, config, mode, seed, send, open = false, online = false, onDrop, clock = createClock(), snapshot = null }) {
  const cfg = mergeConfig(config);
  let nextMode = MODES.includes(mode) ? mode : cfg.mode;
  const endless = () => match?.config.mode === 'endless';
  const base = ((snapshot?.base ?? seed) ?? Math.floor(Math.random() * 2 ** 32)) >>> 0;
  let randCalls = 0;
  const rng = seeded(mixSeed(base, 0xB07));
  const rand = () => { randCalls += 1; return rng(); };
  let members = [];
  let ownerId = null;
  let match = null;
  let matchNo = 0;
  let matchSeed = 0;
  let lineup = [];
  let hand = null;       // public hand info, only after lock
  let result = null;     // private until settle
  let phaseAt = 0;
  let phaseMs = 0;
  let botCount = 0;
  let closed = false;
  let form = {};
  let stacks = {};
  let table = null;
  let seeds = [];        // seeds of rounds already settled
  let scout = {};
  const idle = new Map();
  const jobs = new Map(); // timer id -> { kind, playerId? } so a snapshot can rebind work
  const humans = () => members.filter((m) => !m.bot).length;
  const solo = () => open && !online && humans() === 1;

  function later(ms, job, fn) {
    const id = clock.after(ms, fn);
    jobs.set(id, job);
    return id;
  }

  function uniqueName(name) {
    let out = name;
    for (let n = 2; members.some((m) => m.name.toLowerCase() === out.toLowerCase()); n++) out = `${name.slice(0, 11)} ${n}`;
    return out;
  }

  function view(viewerId) {
    const elapsed = clock.now() - phaseAt;
    return {
      code,
      ownerId,
      open,
      online,
      solo: solo(),
      maxPlayers: cfg.maxPlayers,
      minPlayers: cfg.minPlayers,
      members: members.map(({ id, name, bot }) => ({ id, name, bot })),
      matchNo,
      mode: nextMode,
      lineup,
      match: match ? publicMatch(match, viewerId) : null,
      hand: hand && { ...hand, elapsedMs: elapsed },
      leftMs: (match && match.phase !== 'over') || (open && phaseMs) ? Math.max(0, phaseMs - elapsed) : 0,
      form: { ...form },
      stacks: { ...stacks },
      seeds: seeds.slice(),
      scout,
    };
  }

  const kind = () => (match ? PHASE_MSG[match.phase] : MSG.LOBBY);
  const push = (id) => send(id, message(kind(), { room: view(id) }));
  const broadcast = () => { for (const m of members) if (!m.bot) push(m.id); };

  function enterPhase(ms, then) {
    clock.clear();
    jobs.clear();
    pending = false;
    phaseAt = clock.now();
    phaseMs = ms;
    if (then) later(ms, { kind: then === lock ? 'lock' : then === settle ? 'settle' : then === advance ? 'advance' : then === start ? 'start' : 'phase' }, then);
  }

  function openRound() {
    hand = null;
    result = null;
    enterPhase(cfg.betMs, lock);
    for (const p of match.players) {
      const member = members.find((m) => m.id === p.id);
      if (!member?.bot) continue;
      const [lo, hi] = cfg.botMs;
      later(lo + rand() * (hi - lo), { kind: 'bot', playerId: p.id }, () => botBet(p.id));
    }
    broadcast();
  }

  function botBet(playerId) {
    if (match?.phase !== 'betting') return;
    const member = members.find((m) => m.id === playerId);
    if (!member?.bot) return;
    const { config, round } = match;
    const player = match.players.find((p) => p.id === playerId);
    if (!player || player.bet) return;
    match = placeBet(match, playerId, botSlip(match, playerId, member.nerve, rand, stakeFor(config, round, player.bankroll), capFor(config, round, player.bankroll)));
    afterBet(true);
  }

  let pending = false;
  function afterBet(fromBot = false) {
    const waiting = match.players.some((p) => !p.bet && members.some((m) => m.id === p.id));
    if (allLocked(match) || !waiting) lock();
    else if (!fromBot) broadcast();
    else if (!pending) {
      // Bots locking in together share one update.
      pending = true;
      later(Math.min(250, cfg.botMs[1] / 4), { kind: 'flush' }, () => { pending = false; broadcast(); });
    }
  }

  function lock() {
    if (match?.phase !== 'betting') return;
    match = lockRound(match, rand);
    let dealSeed = mixSeed(matchSeed, match.round);
    for (let tries = 0; ; tries++) {
      try {
        result = runMatchRound(table, dealSeed, match.round);
        break;
      } catch (error) {
        if (tries > 5) throw error;
        table = replayMatch(lineup, seeds);
        dealSeed = mixSeed(dealSeed, 1000 + tries);
      }
    }
    const stepMs = Math.min(cfg.stepMs, cfg.handMaxMs / Math.max(1, result.actions));
    hand = { round: match.round, seed: dealSeed, actions: result.actions, seq: result.seq, dealMs: cfg.dealMs, stepMs };
    enterPhase(cfg.dealMs + stepMs * result.actions + cfg.tailMs, settle);
    broadcast();
  }

  function settle() {
    match = settleRound(match, result.winners);
    hand = { ...hand, hash: result.hash, handName: result.handName };
    stacks = { ...(result.stacks || {}) };
    seeds.push(hand.seed);
    scout = result.scout;
    for (const id of lineup) {
      const row = form[id] || { played: 0, wins: 0, recent: [] };
      row.played += 1;
      if (result.winners.includes(id)) row.wins += 1;
      row.recent = [...row.recent, result.winners.includes(id) ? 'W' : '–'].slice(-5);
      form[id] = { ...row, recent: row.recent.slice() };
    }
    if (match.phase === 'over') {
      if (open && !solo()) enterPhase(cfg.rematchMs, start);
      else enterPhase(0);
    }
    else enterPhase(cfg.holdMs + (match.last.halftime ? cfg.halftimeMs : 0), advance);
    broadcast();
    if (open && online) dropIdle();
  }

  function dropIdle() {
    for (const row of match.last.rows) {
      if (!members.some((m) => m.id === row.id && !m.bot)) continue;
      const n = row.auto ? (idle.get(row.id) || 0) + 1 : 0;
      idle.set(row.id, n);
      if (n < cfg.idleRounds) continue;
      send(row.id, message(MSG.CLOSED, { reason: 'You were away for a while, so you left the lobby.' }));
      remove(row.id);
      onDrop?.(row.id);
    }
  }

  function remove(id) {
    members = members.filter((m) => m.id !== id);
    idle.delete(id);
    if (online && ownerId === id) ownerId = members.find((m) => !m.bot)?.id ?? null;
  }

  function advance() {
    // An endless match has no next one to wait for, so newcomers join between rounds.
    match = nextRound(match, scout, endless() ? members : null);
    openRound();
  }

  function addBot() {
    if (members.length >= cfg.maxPlayers) throw new Error('The room is full');
    const bot = botFor(botCount);
    botCount += 1;
    members.push({ id: `bot-${botCount}`, name: uniqueName(bot.name), bot: true, nerve: bot.nerve });
  }

  function start() {
    if (match && match.phase !== 'over') throw new Error('A match is already running');
    if (open) {
      members = members.filter((m) => !m.bot);
      if (!members.length) return;
      while (members.length < Math.max(cfg.minPlayers, cfg.quickPlaySize)) addBot();
    }
    if (members.length < cfg.minPlayers) throw new Error(`Need ${cfg.minPlayers} players. Invite someone or add a bot.`);
    matchNo += 1;
    matchSeed = mixSeed(base, matchNo);
    lineup = lineupFor(matchSeed);
    form = Object.fromEntries(lineup.map((id) => [id, { played: 0, wins: 0, recent: [] }]));
    table = matchTable(lineup);
    seeds = [];
    scout = scoutTable(table);
    stacks = Object.fromEntries(lineup.map((id) => [id, table.startingStack]));
    match = createMatch({ players: members, flies: fliesFor(lineup), config: { ...config, mode: nextMode } });
    openRound();
  }

  function bindJob(job) {
    if (!job) return null;
    if (job.kind === 'lock') return lock;
    if (job.kind === 'settle') return settle;
    if (job.kind === 'advance') return advance;
    if (job.kind === 'start') return start;
    if (job.kind === 'flush') return () => { pending = false; broadcast(); };
    if (job.kind === 'bot') return () => botBet(job.playerId);
    return null;
  }

  function rebuildTable() {
    if (!lineup.length) { table = null; return; }
    table = replayMatch(lineup, seeds);
    if (hand?.seed && match && match.phase !== 'betting' && !seeds.includes(hand.seed)) {
      result = runMatchRound(table, hand.seed, match.round);
    }
  }

  function takeSnapshot() {
    const timers = clock.snapshot?.() || { nextId: 1, timers: [] };
    return {
      v: 1, nextMode, base, randCalls, members, ownerId, match, matchNo, matchSeed, lineup,
      hand, result, phaseAt, phaseMs, botCount, closed, form, stacks, seeds, scout, pending,
      idle: [...idle.entries()],
      jobs: [...jobs.entries()].map(([id, job]) => ({ id, ...job })),
      clock: timers,
    };
  }

  function applySnapshot(s) {
    nextMode = s.nextMode;
    members = s.members || [];
    ownerId = s.ownerId ?? null;
    match = s.match || null;
    matchNo = s.matchNo || 0;
    matchSeed = s.matchSeed || 0;
    lineup = s.lineup || [];
    hand = s.hand || null;
    result = s.result || null;
    phaseAt = s.phaseAt || 0;
    phaseMs = s.phaseMs || 0;
    botCount = s.botCount || 0;
    closed = Boolean(s.closed);
    form = s.form || {};
    stacks = s.stacks || {};
    seeds = s.seeds || [];
    scout = s.scout || {};
    pending = Boolean(s.pending);
    idle.clear();
    for (const [id, n] of s.idle || []) idle.set(id, n);
    jobs.clear();
    for (const row of s.jobs || []) jobs.set(row.id, { kind: row.kind, playerId: row.playerId });
    const want = s.randCalls || 0;
    randCalls = 0;
    while (randCalls < want) rand();
    rebuildTable();
    clock.restore?.(s.clock, (id) => bindJob(jobs.get(id)));
  }

  if (snapshot) applySnapshot(snapshot);

  return {
    snapshot: takeSnapshot,
    tick() { clock.tick?.(); },
    view,
    join(id, nickname) {
      if (closed) throw new Error('This room has closed');
      if (!members.some((m) => m.id === id)) {
        if (open && members.length >= cfg.maxPlayers && humans() < cfg.maxPlayers) {
          const bot = members.findLast((m) => m.bot);
          members = members.filter((m) => m !== bot);
        }
        if (members.length >= cfg.maxPlayers) throw new Error('The room is full');
        members.push({ id, name: uniqueName(cleanName(nickname)), bot: false });
        if (!open) ownerId ??= id;
        else if (!match && !phaseMs) enterPhase(cfg.lobbyMs, start);
        else if (match?.phase === 'over' && !phaseMs) enterPhase(cfg.rematchMs, start);
      }
      broadcast();
    },
    addBot,
    start,
    status() {
      const running = Boolean(match) && match.phase !== 'over';
      return { mode: nextMode, humans: humans(), running, round: match?.round || 0 };
    },
    receive(id, intent) {
      if (closed || !members.some((m) => m.id === id)) return;
      try {
        const check = validateIntent(intent);
        if (!check.ok) throw new Error(check.error);
        if (intent.type === MSG.BET) {
          if (!match || intent.round !== match.round) throw new Error('That round is over');
          match = placeBet(match, id, intent.legs || intent.flyId);
          afterBet();
          return;
        }
        if (intent.type === MSG.SLIP) {
          // A slip that arrives late is simply dropped.
          if (match?.phase === 'betting' && intent.round === match.round && !match.players.find((p) => p.id === id)?.bet) match = setSlip(match, id, intent.legs);
          return;
        }
        if (intent.type === MSG.SKIP) {
          // Only a match with a single person may cut the halftime break short.
          if (match?.phase === 'settled' && match.last.halftime && members.filter((m) => !m.bot).length === 1) {
            advance();
          }
          return;
        }
        if (solo() && intent.type === MSG.START) { start(); return; }
        if (solo() && intent.type === MSG.FINISH && endless()) {
          match = endMatch(match);
          hand = result = null;
          enterPhase(0);
          broadcast();
          return;
        }
        if (open && intent.type === MSG.FINISH && endless()) {
          // In a public room this ends only the caller's own run.
          const mine = endMatch(match);
          send(id, message(MSG.END, { room: { ...view(id), match: publicMatch(mine, id), hand: null, leftMs: 0 } }));
          remove(id);
          onDrop?.(id);
          if (match.phase === 'betting') afterBet();
          else broadcast();
          return;
        }
        if (open) throw new Error('Public lobbies run by themselves');
        if (id !== ownerId) throw new Error('Only the host can do that');
        if (intent.type === MSG.START) start();
        else if (intent.type === MSG.FINISH) {
          if (!match) throw new Error('No match is running');
          match = endMatch(match);
          hand = result = null;
          enterPhase(0);
          broadcast();
        } else if (intent.type === MSG.MODE) {
          if (match && match.phase !== 'over') throw new Error('A match is already running');
          nextMode = intent.mode;
          broadcast();
        }
        else {
          if (match && match.phase !== 'over') throw new Error('A match is already running');
          addBot();
          broadcast();
        }
      } catch (error) {
        send(id, message(MSG.ERROR, { error: error.message }));
      }
    },
    leave(id) {
      if (closed || !members.some((m) => m.id === id)) return;
      remove(id);
      if (match?.phase === 'betting') afterBet();
      else broadcast();
    },
    pause: () => clock.pause(),
    resume: () => { clock.resume(); broadcast(); },
    close(reason = 'The host closed the room') {
      if (closed) return;
      closed = true;
      clock.clear();
      jobs.clear();
      for (const m of members) if (!m.bot) send(m.id, message(MSG.CLOSED, { reason }));
      members = [];
    },
  };
}
