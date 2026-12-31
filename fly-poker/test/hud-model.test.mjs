import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SPEEDS, nextSpeed, primaryAction, winnerSummary, seatStatus, keepBetline, streetLabel, createFpsGuard, sessionOver, sessionRecap,
} from '../src/ui/hud-model.js';

const seats = [{ id: 'a', name: 'Vera' }, { id: 'b', name: 'Buzz' }];

test('one primary action: deal between hands, next during a hand', () => {
  assert.deepEqual(primaryAction({ handLive: false, canDeal: true }), { kind: 'deal', label: 'Deal', enabled: true });
  assert.equal(primaryAction({ handLive: false, canDeal: true, handNumber: 2 }).label, 'Next hand');
  assert.deepEqual(primaryAction({ handLive: true, canDeal: false }), { kind: 'next', label: 'Next move', enabled: true });
  assert.equal(primaryAction({ handLive: true }, true).enabled, false);
  assert.deepEqual(primaryAction({ handLive: false, canDeal: false, handNumber: 9 }), { kind: 'new', label: 'New table', enabled: true });
  assert.equal(primaryAction({ handLive: false, canDeal: false, handNumber: 9 }, true).enabled, false);
});

test('speed cycles through every preset and gets faster', () => {
  let s = SPEEDS[0];
  for (let i = 1; i <= SPEEDS.length; i++) {
    s = nextSpeed(s.id);
    assert.equal(s.id, SPEEDS[i % SPEEDS.length].id);
  }
  for (let i = 1; i < SPEEDS.length; i++) assert.ok(SPEEDS[i].ms < SPEEDS[i - 1].ms);
  assert.ok(SPEEDS.includes(nextSpeed('nope')));
});

test('winner summary names the winner, the chips and the hand', () => {
  const state = { handLive: false, seats, lastSettlement: { handNumber: 3, showdown: true, winners: [{ id: 'a', name: 'Vera', amount: 120, handName: 'Two Pair' }] } };
  assert.deepEqual(winnerSummary(state), { hand: 3, ids: ['a'], names: 'Vera', verb: 'wins', amount: 120, detail: 'Two Pair' });
  assert.equal(winnerSummary({ ...state, handLive: true }), null);
  assert.equal(winnerSummary({ handLive: false, seats, lastSettlement: null }), null);
  const split = winnerSummary({ handLive: false, seats, lastSettlement: { handNumber: 4, showdown: false, winners: [{ id: 'a', amount: 10 }, { id: 'b', amount: 10 }] } });
  assert.equal(split.names, 'Vera & Buzz');
  assert.equal(split.verb, 'split');
  assert.equal(split.amount, 20);
  assert.equal(split.detail, 'Everyone else folded');
});

test('seat status speaks only when something is happening', () => {
  const live = { handLive: true };
  assert.equal(seatStatus({ stack: 100 }, live), '');
  assert.equal(seatStatus({ stack: 100, isActor: true }, live), 'To act');
  assert.equal(seatStatus({ stack: 100, folded: true }, live), 'Folded');
  assert.equal(seatStatus({ stack: 0, allIn: true }, live), 'All in');
  assert.equal(seatStatus({ stack: 0, sittingOut: true }, live), 'Out');
  assert.equal(seatStatus({ id: 'a', stack: 200 }, { handLive: false }, ['a']), 'Winner');
});

test('routine betting status is dropped, problems stay', () => {
  assert.equal(keepBetline('locked', 'Bets locked'), false);
  assert.equal(keepBetline('settled', 'Round settled'), false);
  assert.equal(keepBetline('open', 'Place your bets'), false);
  assert.equal(keepBetline('off', 'Betting paused'), false);
  assert.equal(keepBetline('offline', 'Betting offline'), true);
  assert.equal(keepBetline('idle', 'Could not open a round: nope'), true);
  assert.equal(keepBetline('offline', ''), false);
});

test('street label', () => {
  assert.equal(streetLabel({ handLive: true, street: 'flop' }), 'Flop');
  assert.equal(streetLabel({ handLive: false, canDeal: true }), 'Ready');
  assert.equal(streetLabel({ handLive: false, canDeal: true, handNumber: 1 }), 'Hand over');
  assert.equal(streetLabel({ handLive: false, canDeal: false, handNumber: 1 }), 'Session over');
});

test('fps guard ignores blips and does not flap', () => {
  const g = createFpsGuard();
  for (let i = 0; i < 14; i++) g.sample(60);
  assert.equal(g.sample(10), false);
  for (let i = 0; i < 20; i++) assert.equal(g.sample(i % 2 ? 42 : 50), false);
  g.sample(18);
  g.sample(18);
  assert.equal(g.slow, false, 'two slow windows are still a burst');
  g.sample(18);
  assert.equal(g.slow, true);
  for (let i = 0; i < 20; i++) assert.equal(g.sample(i % 2 ? 36 : 50), true);
  for (let i = 0; i < 12; i++) g.sample(60);
  assert.equal(g.slow, false);
  for (let i = 0; i < 3; i++) g.sample(18);
  assert.equal(g.slow, true);
  for (let i = 0; i < 12; i++) g.sample(60);
  assert.equal(g.slow, false, 'a later relapse can recover');
});

test('fps guard skips the loading warm-up', () => {
  const g = createFpsGuard();
  for (let i = 0; i < 10; i++) assert.equal(g.sample(5), false);
});

test('fps guard trips within three slow samples after warm-up', () => {
  const g = createFpsGuard();
  for (let i = 0; i < 10; i++) g.sample(60);
  assert.equal(g.sample(20), false);
  assert.equal(g.sample(20), false);
  assert.equal(g.sample(20), true);
});

test('fps guard treats a steady 30 Hz cap as healthy', () => {
  const g = createFpsGuard();
  for (let i = 0; i < 24; i++) g.sample(30);
  assert.equal(g.slow, false);
});

test('fps guard still trips if a 60 Hz session later falls below 30', () => {
  const g = createFpsGuard();
  for (let i = 0; i < 14; i++) g.sample(60);
  for (let i = 0; i < 3; i++) g.sample(20);
  assert.equal(g.slow, true);
});


test('winning hand text reads after "won with" and stays empty without a showdown', async () => {
  const { winningHand } = await import('../src/ui/hud-model.js');
  assert.equal(winningHand({ showdown: true, winners: [{ handName: 'Two Pair' }] }), 'Two Pair');
  assert.equal(winningHand({ showdown: false, winners: [{ handName: null }] }), '');
  assert.equal(winningHand(null), '');
});

test('turn line says who acts, then who won', async () => {
  const { turnLine } = await import('../src/ui/hud-model.js');
  assert.equal(turnLine({ handLive: true, seats: [{ name: 'Vera', isActor: true }] }), 'Vera to act');
  assert.equal(turnLine({ handLive: false, seats, lastSettlement: { handNumber: 1, winners: [{ id: 'a', amount: 5 }] } }), 'Vera wins');
  assert.equal(turnLine({ handLive: false, seats }), '');
});

test('a session is over only after a hand, once no more can be dealt', () => {
  assert.equal(sessionOver({ handNumber: 12, canDeal: false, handLive: false }), true);
  assert.equal(sessionOver({ handNumber: 12, canDeal: false, handLive: true }), false);
  assert.equal(sessionOver({ handNumber: 3, canDeal: true, handLive: false }), false);
  assert.equal(sessionOver({ handNumber: 0, canDeal: false, handLive: false }), false);
});

test('the session recap gives the net result and how many bets paid', () => {
  assert.equal(sessionRecap({}), 'No bets this session');
  assert.equal(sessionRecap({ bets: 5, paid: 2, net: 123450 }), 'Up $1,234.50 · 2 of 5 bets paid');
  assert.equal(sessionRecap({ bets: 1, paid: 0, net: -500 }), 'Down $5 · 0 of 1 bet paid');
  assert.equal(sessionRecap({ bets: 2, paid: 1, net: 0 }), 'Broke even · 1 of 2 bets paid');
});
