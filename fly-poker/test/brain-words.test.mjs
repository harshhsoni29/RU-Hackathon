import test from 'node:test';
import assert from 'node:assert/strict';
import { createTable, dealHand, getFlyInspection, step } from '../src/contract.js';
import * as W from '../src/ui/brain/words.js';

test('inspection keeps the cards seen at decision time and counts every rewired connection', () => {
  const table = createTable({ seed: 7 });
  for (let i = 0; i < 12; i++) {
    dealHand(table);
    while (table.phase === 'betting') step(table);
  }
  let taught = 0;
  for (const fly of table.flies) {
    const insp = getFlyInspection(table, fly.id);
    if (!insp.decision) continue;
    assert.equal(insp.situation.hole.length, 2);
    const shares = W.leans(insp.decision);
    assert.ok(Math.abs(shares.reduce((a, r) => a + r.share, 0) - 1) < 1e-9);
    assert.ok(W.activePath(W.graphOf(insp), insp.decision.action).size > 0);
    for (const row of insp.profile.history) {
      const record = insp.learning.recent.find((r) => r.handNumber === row.handNumber);
      assert.equal(row.delta, record.chipsDelta);
      assert.equal(W.shiftsOf(record).size, record.rewired);
      if (record.rewired > 5) taught++;
      const facts = W.lessonLine(W.lessonOf(record, insp));
      assert.doesNotMatch(facts, /->|\b[skcdm]\d\b|undefined|NaN/);
    }
  }
  assert.ok(taught > 0);
});

test('numbers and urgency read plainly', () => {
  assert.equal(W.num(undefined), '—');
  assert.equal(W.num(1250), '1,250');
  assert.equal(W.num(2500000), '2.5M');
  assert.equal(W.signed(-40), '−40');
  assert.equal(W.urgency({ stack: 50, bigBlind: 10 }), 'Short stack');
  assert.equal(W.urgency({ stack: 0 }), 'Out of chips');
  const t = W.ticks(0, 980);
  assert.ok(t[0] <= 0 && t.at(-1) >= 980);
});

test('chart labels stay short, distinct, and keep a fuller tip', () => {
  assert.equal(W.SENSES.length, 12);
  assert.equal(W.SENSE_TIPS.length, W.SENSES.length);
  const labels = [...W.SENSES, ...W.LAYERS.map((l) => l.name)];
  for (const label of labels) {
    assert.ok(label.length <= 16, `${label} is ${label.length} characters`);
  }
  assert.equal(new Set(W.SENSES).size, W.SENSES.length);
  assert.ok(W.SENSE_TIPS.every((tip, i) => tip && tip !== W.SENSES[i]));
  assert.ok(W.SENSES.every((label) => !/^(Strength|Late street|Stack risk|Board risk|Invested|Bluff room|Call price)$/.test(label)));
  const table = createTable({ seed: 3 });
  dealHand(table);
  while (table.phase === 'betting') step(table);
  const insp = getFlyInspection(table, table.flies[0].id);
  for (const row of W.traitRows(insp)) {
    assert.ok(row.name.length <= 16, `${row.name} is ${row.name.length} characters`);
    assert.ok(W.TRAIT_TIPS[row.key]);
    assert.notEqual(row.name, 'Folding');
  }
  assert.ok(W.urgency({ stack: 50, bigBlind: 10 }).length <= 16);
});

test('every move has its own shape and every node a plain name', () => {
  const shapes = W.MOVES.map((m) => W.MOVE_GLYPH[m]);
  assert.ok(shapes.every(Boolean));
  assert.equal(new Set(shapes).size, W.MOVES.length);
  const table = createTable({ seed: 5 });
  const insp = getFlyInspection(table, table.flies[0].id);
  for (const n of insp.nodes) {
    const name = W.nodeName(n);
    assert.ok(name && !/\d|inhibitory|Kenyon|Descending/.test(name), name);
  }
  assert.equal(W.nodeName(insp.nodes[0]), W.SENSES[0]);
  assert.equal(W.nodeName(insp.nodes[40]), 'Fold');
});

test('the learning lesson does not repeat its headline', () => {
  const l = W.lessonOf({ chipsDelta: -40, rewire: 0.5, habit: 'call', lean: -0.1, deltas: [{ parameter: 'bluff', delta: 0.01, why: '' }] }, { name: 'Vera' });
  assert.equal(W.lessonLine(l), 'Lost on a bluff. It’s now a little less inclined to call and more willing to bluff.');
  assert.equal(W.lessonLine(W.lessonOf({ chipsDelta: 20 }, { name: 'Vera' })), 'Nothing in its play changed.');
  assert.equal(W.lessonLine(W.lessonOf({ chipsDelta: 0 }, { name: 'Vera' })), 'Nothing in its play changed.');
});

test('gauges fill whole segments and trends have a direction', () => {
  assert.equal(W.pips(0, 10), 0);
  assert.equal(W.pips(0.02, 10), 1);
  assert.equal(W.pips(0.5, 10), 5);
  assert.equal(W.pips(2, 10), 10);
  assert.equal(W.pips(undefined, 10), 0);
  assert.equal(W.trendOf({ before: 0.2, after: 0.3 }), 'up');
  assert.equal(W.trendOf({ before: 0.3, after: 0.2 }), 'down');
  assert.equal(W.trendOf({ before: 0.3, after: 0.3 }), 'same');
});

test('the cut readouts are gone from the panel', async () => {
  const { readFile, access } = await import('node:fs/promises');
  const src = await readFile(new URL('../src/ui/brain.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /narrat|Details|rivalWord/i);
  await assert.rejects(access(new URL('../src/ui/brain/narrate.js', import.meta.url)));
  for (const gone of ['factsOf', 'detailName', 'rivalWord']) assert.equal(W[gone], undefined);
});
