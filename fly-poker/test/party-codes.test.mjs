import assert from "node:assert/strict";
import test from "node:test";
import { isRoomCode, makeRoomCode, normalizeRoomCode, roomFromSearch, roomLink } from "../src/party/codes.js";
import { makeRng } from "../src/poker/rng.js";

test("room codes are four letters and skip ambiguous glyphs", () => {
  const rng = makeRng(9);
  const seen = new Set();
  for (let i = 0; i < 80; i++) {
    const code = makeRoomCode(() => rng.next());
    assert.equal(code.length, 4);
    assert.match(code, /^[A-HJ-NP-Z]{4}$/);
    assert.equal(isRoomCode(code), true);
    seen.add(code);
  }
  assert.ok(seen.size > 40);
  assert.equal(isRoomCode("ABIO"), false);
  assert.equal(isRoomCode("AB1O"), false);
  assert.equal(normalizeRoomCode(" abcd "), "ABCD");
  assert.equal(normalizeRoomCode("abio"), null);
});

test("?room=CODE links round-trip", () => {
  assert.equal(roomFromSearch("?room=wxyz"), "WXYZ");
  assert.equal(roomFromSearch("room=WXYZ&x=1"), "WXYZ");
  assert.equal(roomFromSearch("?room=ABIO"), null);
  const link = roomLink("WXYZ", { origin: "http://127.0.0.1:5173", pathname: "/" });
  assert.equal(link, "http://127.0.0.1:5173/?room=WXYZ");
});
