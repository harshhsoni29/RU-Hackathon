import test from 'node:test';
import assert from 'node:assert/strict';
import { createTable, dealHand, step, getFlyInspection } from '../src/contract.js';
import { graphOf, MOVES } from '../src/ui/brain/words.js';
import { pickRoutes, pickChanges, layoutRoutes, layoutChanges, hopCurve, changeCurve, layerOf, MAX_ROUTES, MOTOR_TIPS } from '../src/ui/brain/routes.js';

function decisions(seed = 7, count = 12) {
  const table = createTable({ seed });
  const out = [];
  while (out.length < count) {
    if (table.phase !== 'betting') dealHand(table);
    const insp = getFlyInspection(table, table.flies[table.hand.actor].id);
    if (insp.decision?.action) out.push({ g: graphOf(insp), chosen: 40 + MOVES.indexOf(insp.decision.action) });
    step(table);
  }
  return out;
}
const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 1e-9;

function check(g, motor) {
  const picked = pickRoutes(g, motor);
  assert.equal(picked.motor, motor);
  assert.ok(picked.routes.length >= 3 && picked.routes.length <= MAX_ROUTES, `${picked.routes.length} routes`);
  for (const r of picked.routes) {
    assert.equal(layerOf(g.nodes[r.nodes[0]]), 0);
    assert.equal(r.nodes.at(-1), motor);
    r.edges.forEach((e, i) => {
      assert.ok(g.edges.includes(e));
      if (i) assert.equal(e.from, r.edges[i - 1].to);
    });
  }
  const spots = layoutRoutes(g, picked);
  for (const l of picked.lines) {
    const a = spots.get(l.from);
    const b = spots.get(l.to);
    if (b.layer < 4) assert.equal(a.side, b.side, 'routes stay in one hemisphere');
    const pts = hopCurve(a, b);
    assert.ok(near(pts[0], a.p) && near(pts.at(-1), b.p));
  }
  assert.ok(near(spots.get(motor).p, MOTOR_TIPS[motor - 40]));
  return picked;
}

test('routes are real connected paths into the chosen move', () => {
  for (const { g, chosen } of decisions()) check(g, chosen);
});

test('the strongest input gets a route', () => {
  for (const { g, chosen } of decisions(11)) {
    const wired = g.nodes.map((_, i) => i).filter((i) => i < 12 && g.edges.some((e) => e.from === i));
    const top = wired.sort((a, b) => g.act[b] - g.act[a])[0];
    const picked = pickRoutes(g, chosen);
    assert.ok(picked.inputs.some((i) => g.act[i] >= g.act[top] * 0.5));
  }
});

test('every move, and a silent brain, still gets routes', () => {
  const { g } = decisions(3, 1)[0];
  for (let m = 40; m < 45; m++) {
    check(g, m);
    check({ ...g, act: g.act.map(() => 0) }, m);
  }
  assert.equal(pickRoutes(g, -1).routes.length, 0);
});

test('change picking keeps the strongest rewired edges of both kinds', () => {
  const { g } = decisions(7, 1)[0];
  const changes = new Map(g.edges.filter((_, i) => i % 5 === 0).map((e, i) => [e.i, (i % 2 ? 1 : -1) * (0.1 + i * 0.02)]));
  const rows = pickChanges(g, changes);
  assert.equal(rows.length, 10);
  assert.ok(rows.some((r) => r.delta > 0) && rows.some((r) => r.delta < 0));
  const spots = layoutChanges(g, rows);
  for (const r of rows) assert.ok(changeCurve(spots.get(r.from), spots.get(r.to)).every((p) => Number.isFinite(p.x)));
  const onlyUp = pickChanges(g, new Map([...changes].map(([k, v]) => [k, Math.abs(v)])));
  assert.equal(onlyUp.length, 10);
});
