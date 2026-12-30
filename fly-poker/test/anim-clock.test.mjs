/** Frame-rate independent animation jobs that always resolve. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createJobPump, damp, easeInOut, easeOut, easeOutBack } from '../src/ui/world/props/clock.js';

function fakePump() {
  const env = { now: 1000, hidden: false, frames: [], timers: [] };
  env.pump = createJobPump({
    now: () => env.now,
    schedule: (fn) => env.frames.push(fn),
    cancel() {},
    hidden: () => env.hidden,
    later: (fn) => env.timers.push(fn),
    unlater() {},
  });
  env.frame = (ms) => {
    env.now += ms;
    const list = env.frames.splice(0);
    for (const fn of list) fn(env.now);
  };
  return env;
}

test('easing hits both ends exactly', () => {
  for (const ease of [easeOut, easeInOut, easeOutBack]) {
    assert.equal(ease(0), 0);
    assert.equal(ease(1), 1);
  }
  assert.ok(easeOut(0.5) > 0.5);
});

test('damping covers the same ground at 30 and 120 fps', () => {
  const run = (fps) => {
    let v = 0;
    for (let i = 0; i < fps; i++) v = damp(v, 1, 5, 1 / fps);
    return v;
  };
  assert.ok(Math.abs(run(30) - run(120)) < 1e-9);
});

test('progress follows elapsed time and waits out the delay', async () => {
  const env = fakePump();
  const seen = [];
  const done = env.pump.run({ delay: 0.5, duration: 1, apply: (u) => seen.push(u) });
  env.frame(250);
  assert.equal(seen.at(-1), 0);
  env.frame(750);
  assert.equal(seen.at(-1), 0.5);
  env.frame(600);
  await done;
  assert.equal(seen.at(-1), 1);
  assert.equal(env.pump.size, 0);
});

test('hiding the tab finishes jobs and resolves', async () => {
  const env = fakePump();
  let last = 0;
  const done = env.pump.run({ duration: 5, apply: (u) => { last = u; } });
  env.hidden = true;
  env.pump.flush();
  await done;
  assert.equal(last, 1);
  await env.pump.run({ duration: 5, apply: (u) => { last = u + 1; } });
  assert.equal(last, 2);
});

test('a watchdog finishes jobs when frames stop arriving', async () => {
  const env = fakePump();
  const done = env.pump.run({ duration: 1, apply() {} });
  env.now += 5000;
  for (const fn of env.timers.splice(0)) fn();
  await done;
  assert.equal(env.pump.size, 0);
});

test('a throwing job still resolves and does not block others', async () => {
  const env = fakePump();
  let ok = 0;
  const a = env.pump.run({ duration: 0.1, apply: (u) => { if (u > 0) throw new Error('boom'); } });
  const b = env.pump.run({ duration: 0.1, apply: (u) => { ok = u; } });
  const warn = console.warn;
  console.warn = () => {};
  env.frame(200);
  console.warn = warn;
  await Promise.all([a, b]);
  assert.equal(ok, 1);
});
