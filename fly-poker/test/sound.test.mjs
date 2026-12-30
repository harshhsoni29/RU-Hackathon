import assert from "node:assert/strict";
import test from "node:test";
import { FLIES } from "../src/contract.js";
import { createMatch, lockRound, nextRound, placeBet, publicMatch, settleRound } from "../src/party/rules.js";
import { CUES, actionCue, roomCue, screenCue } from "../src/ui/sound-cues.js";
import { createRecipe, cueNames } from "../src/vendor/uisfx.js";

const players = [{ id: "a", name: "Ada" }, { id: "b", name: "Bea" }];
const room = (m, me = "a") => ({ matchNo: 1, members: players, match: m && publicMatch(m, me) });

test("every cue is a one-shot in the zen pack", () => {
  for (const cue of Object.values(CUES)) {
    assert.ok(cueNames.includes(cue), cue);
    assert.equal(createRecipe("zen", cue).loop, false, cue);
  }
});

test("table actions map to cues", () => {
  assert.equal(actionCue({ action: "raise" }), "raise");
  assert.equal(actionCue({ action: "raise", allIn: true }), "allin");
  assert.equal(actionCue({ action: "other" }), null);
});

test("a party match sounds once per change", () => {
  const m0 = createMatch({ players, flies: FLIES, config: { rounds: 2 } });
  const m1 = placeBet(m0, "a", "mani");
  const m2 = lockRound(m1, () => 0);
  const m3 = settleRound(m2, ["mani"]);
  const m4 = nextRound(m3);
  assert.equal(roomCue(null, room(null), "a"), "join");
  assert.equal(roomCue(room(null), room(m0), "a"), "enter");
  assert.equal(roomCue(room(m0), room(m0), "a"), null);
  assert.equal(roomCue(room(m0), room(m1), "a"), "lock");
  assert.equal(roomCue(room(m0, "b"), room(m1, "b"), "b"), null);
  assert.equal(roomCue(room(m1), room(m2), "a"), null);
  assert.equal(roomCue(room(m2), room(m3), "a"), "won");
  assert.equal(roomCue(room(m2, "b"), room(m3, "b"), "b"), "lost");
  assert.equal(roomCue(room(m3), room(m4), "a"), "finale");
  assert.equal(screenCue("end", room(m3), "a"), "victory");
  assert.equal(screenCue("end", room(m3), "b"), "finish");
});
