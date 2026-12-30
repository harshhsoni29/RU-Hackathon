import assert from "node:assert/strict";
import test from "node:test";
import { createLocalTransport } from "../src/party/transport/local.js";
import { createChannelTransport } from "../src/party/transport/channel.js";
import { MSG, validateIntent, validateMessage } from "../src/party/schema.js";

const fast = { rounds: 3, betMs: 40, dealMs: 1, stepMs: 0, handMaxMs: 5, tailMs: 1, holdMs: 5, halftimeMs: 5, quickPlaySize: 4, botMs: [0, 5] };

function watch(transport) {
  const seen = [];
  transport.onMessage((msg) => seen.push(msg));
  const until = async (pred, ms = 4000) => {
    const end = Date.now() + ms;
    for (;;) {
      const hit = seen.find(pred);
      if (hit) return hit;
      if (Date.now() > end) throw new Error(`timed out; saw ${seen.map((m) => m.type).join(",")}`);
      await new Promise((r) => setTimeout(r, 5));
    }
  };
  return { seen, until, type: (type) => until((m) => m.type === type) };
}

test("schema accepts known messages and rejects junk", () => {
  assert.equal(validateIntent({ type: MSG.BET, round: 1, flyId: "vera" }).ok, true);
  assert.equal(validateIntent({ type: MSG.BET, round: 1 }).ok, false);
  assert.equal(validateIntent({ type: MSG.END }).ok, false, "clients cannot send host messages");
  assert.equal(validateMessage({ v: 1, type: MSG.CLOSED, reason: "x" }).ok, true);
  assert.equal(validateMessage({ v: 99, type: MSG.CLOSED }).ok, false);
  assert.equal(validateMessage({ v: 1, type: MSG.LOCK }).ok, false);
  assert.equal(validateMessage(null).ok, false);
});

test("local transport plays a whole match against bots, then a rematch", async () => {
  const t = createLocalTransport({ config: fast, seed: 7 });
  const w = watch(t);
  const { playerId } = await t.join({ nickname: "Ada" });
  t.onMessage((msg) => {
    if (msg.type === MSG.ROUND) t.send({ type: MSG.BET, round: msg.room.match.round, flyId: msg.room.match.odds[0].id });
  });
  const first = await w.type(MSG.ROUND);
  assert.equal(first.room.match.players.length, 4);
  assert.equal(first.room.hand, null, "the deal seed is withheld until lock");
  const lock = await w.type(MSG.LOCK);
  assert.equal(lock.room.match.players.find((p) => p.id === playerId).bet.auto, undefined);
  const end = await w.type(MSG.END);
  assert.equal(end.room.match.phase, "over");
  t.send({ type: MSG.START });
  await w.until((m) => m.type === MSG.ROUND && m.room.matchNo === 2);
  t.leave();
});

test("two clients share a room over BroadcastChannel", async () => {
  const host = createChannelTransport({ config: { ...fast, betMs: 2000 }, seed: 3 });
  const guest = createChannelTransport();
  const hw = watch(host);
  const gw = watch(guest);
  try {
    await host.join({ code: "KYTE", nickname: "Ada", host: true });
    const { playerId } = await guest.join({ code: "KYTE", nickname: "Bea" });
    await hw.until((m) => m.room?.members.length === 2);
    guest.send({ type: MSG.START });
    await gw.type(MSG.ERROR);
    host.send({ type: MSG.START });
    const open = await gw.type(MSG.ROUND);
    const flyId = open.room.match.odds[1].id;
    guest.send({ type: MSG.BET, round: 1, flyId });
    const seen = await hw.until((m) => m.room?.match?.players.find((p) => p.id === playerId)?.bet);
    assert.deepEqual(seen.room.match.players.find((p) => p.id === playerId).bet, { locked: true });
    host.send({ type: MSG.BET, round: 1, flyId });
    const lock = await gw.type(MSG.LOCK);
    assert.equal(lock.room.match.players.find((p) => p.id === playerId).bet.flyId, flyId);

    const late = createChannelTransport();
    const lw = watch(late);
    const lateJoin = await late.join({ code: "KYTE", nickname: "Cyd" });
    const caught = await lw.until((m) => m.room?.match);
    assert.ok(caught.room.members.some((m) => m.id === lateJoin.playerId));
    assert.ok(!caught.room.match.players.some((p) => p.id === lateJoin.playerId), "late joiners watch");
    late.leave();
    host.leave();
    await gw.type(MSG.CLOSED);
  } finally {
    host.leave();
    guest.leave();
  }
});

test("joining a room nobody hosts fails", async () => {
  const guest = createChannelTransport({ joinMs: 80 });
  await assert.rejects(guest.join({ code: "ZZZZ", nickname: "Bea" }), /ZZZZ/);
});

test("a lone player can skip halftime", async () => {
  const t = createLocalTransport({ config: { ...fast, halftimeMs: 60000 }, seed: 7 });
  const w = watch(t);
  try {
    await t.join({ nickname: "Ada" });
    const half = await w.until((m) => m.room?.match?.phase === "settled" && m.room.match.last.halftime);
    assert.equal(half.room.seeds.length, 1);
    assert.equal(Object.keys(half.room.scout).length, 6);
    t.send({ type: MSG.SKIP });
    await w.until((m) => m.type === MSG.ROUND && m.room.match.round === 2);
  } finally {
    t.leave();
  }
});

test("the host picks endless mode, seats late joiners and ends the run", async () => {
  const host = createChannelTransport({ config: { ...fast, rounds: 2, holdMs: 20, betMs: 60 }, seed: 5 });
  const guest = createChannelTransport();
  const hw = watch(host);
  const gw = watch(guest);
  try {
    await host.join({ code: "ENDL", nickname: "Ada", host: true });
    host.send({ type: MSG.MODE, mode: "endless" });
    host.send({ type: MSG.ADD_BOT });
    host.send({ type: MSG.START });
    const open = await hw.type(MSG.ROUND);
    assert.equal(open.room.match.mode, "endless");
    const { playerId } = await guest.join({ code: "ENDL", nickname: "Bea" });
    await gw.until((m) => m.room?.match?.players.some((p) => p.id === playerId));
    guest.send({ type: MSG.FINISH });
    await gw.type(MSG.ERROR);
    await hw.until((m) => m.room?.match?.round >= 4);
    host.send({ type: MSG.FINISH });
    const end = await gw.type(MSG.END);
    assert.equal(end.room.match.endReason, "ended");
  } finally {
    host.leave();
    guest.leave();
  }
});
