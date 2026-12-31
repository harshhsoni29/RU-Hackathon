import test from "node:test";
import assert from "node:assert/strict";
import { FLY_CATALOG } from "../src/brains/styles.js";
import { GUIDE, MAP_SPOTS, guideFor, oddsTier } from "../src/ui/flyguide-data.js";
import { PARTY_CONFIG, oddsFor } from "../src/party/rules.js";
import { guideFacts, sideShell, sideView } from "../src/party/views.js";

test("every fly has a complete guide card", () => {
  assert.deepEqual(GUIDE.map((f) => f.id), FLY_CATALOG.map((f) => f.id));
  for (const f of GUIDE) {
    assert.ok(f.nick && f.about && f.styleLabel, f.id);
    assert.ok(f.win > 0 && f.win < 1, f.id);
    assert.ok(f.odds >= PARTY_CONFIG.minOdds && f.odds <= PARTY_CONFIG.maxOdds, f.id);
    assert.ok(f.x >= 0 && f.x <= 1 && f.y >= 0 && f.y <= 1, f.id);
    for (const t of f.traits) assert.ok(t.pips >= 1 && t.pips <= 5, `${f.id} ${t.key}`);
  }
  assert.equal(guideFor("nope"), GUIDE[0]);
});

test("long shots in the guide match the party rule", () => {
  assert.equal(oddsTier(PARTY_CONFIG.underdogOdds), "Long shot");
  assert.notEqual(oddsTier(PARTY_CONFIG.underdogOdds - 0.1), "Long shot");
});

test("the sidebar opens the guide with live match facts", () => {
  const odds = oddsFor(FLY_CATALOG.slice(0, 6));
  const room = { match: { phase: "betting", odds, players: [] }, form: { vera: { wins: 1, played: 3, recent: [] } }, scout: { vera: { changed: true } } };
  assert.match(sideShell(), /data-act="guide"/);
  assert.match(sideView(room, "me", "flies", {}), /data-act="guide" data-pick="vera"/);
  assert.deepEqual(guideFacts(room, "vera"), { odds: odds[0].odds, chance: odds[0].chance, wins: 1, played: 3, note: "New habit" });
  assert.equal(guideFacts(room, "moss"), null);
});

test("dots on the style map stay apart and inside the plot", () => {
  const dots = GUIDE.map((f) => MAP_SPOTS[f.id]);
  dots.forEach((a, i) => {
    assert.ok(a.x >= 0 && a.x <= 1 && a.y >= 0 && a.y <= 1);
    for (const b of dots.slice(i + 1)) assert.ok(Math.hypot((a.x - b.x) * 168, (a.y - b.y) * 122) > 20);
  });
});
