import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createNeuromodulators,
  neuromodulatorBias,
  updateNeuromodulators,
} from '../src/brains/neuromodulators.js';

test('neuromodulator proxies start neutral and create no action bias', () => {
  const state = createNeuromodulators();
  assert.deepEqual(state, { octopamine: 0.5, reward: 0.5, punishment: 0.5 });
  assert.deepEqual(neuromodulatorBias(state), { fold: 0, check: 0, call: 0, bet: 0, raise: 0 });
});

test('neuromodulator update is bounded and has a deliberately small policy effect', () => {
  const state = createNeuromodulators();
  for (let i = 0; i < 30; i++) {
    updateNeuromodulators(state, { reward: 1, lostToHeat: true, aggression: 1 });
  }
  for (const value of Object.values(state)) assert.ok(value >= 0.12 && value <= 0.88);
  for (const value of Object.values(neuromodulatorBias(state))) assert.ok(Math.abs(value) <= 0.13);
  assert.ok(neuromodulatorBias(state).raise > 0, 'octopamine/reward should slightly favor raising');
  assert.ok(neuromodulatorBias(state).fold > 0, 'punishment should slightly favor folding');
});
