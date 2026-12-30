/** Engine timing for docs/MULTIPLAYER.md. Run: node src/party/bench.mjs */
import { createTable, dealHand, fastForward, getFlyInspection, getPublicState, hashTable, sharedStyles, step } from '../contract.js';
import { fliesFor, lineupFor, mixSeed, roundTable, runRound } from './engine.js';

const pct = (xs, p) => xs[Math.min(xs.length - 1, Math.floor(xs.length * p))];
const avg = (xs) => xs.reduce((s, v) => s + v, 0) / xs.length;
const f = (n) => n.toFixed(3);
const time = (fn) => { const t = performance.now(); fn(); return performance.now() - t; };

for (let i = 0; i < 100; i++) runRound(lineupFor(i), i, 1);

const steps = [], ends = [], hands = [], reads = [], looks = [], hashes = [];
let actions = 0;
for (let i = 0; i < 1000; i++) {
  const ids = lineupFor(i);
  const seed = mixSeed(42, i);
  hands.push(time(() => { actions += runRound(ids, seed, 1).actions; }));
  const table = dealHand(roundTable(ids, seed, 1));
  while (table.phase === 'betting') {
    if (i < 100) {
      looks.push(time(() => getFlyInspection(table, table.flies[table.hand.actor].id)));
      reads.push(time(() => getPublicState(table)));
      hashes.push(time(() => hashTable(table)));
    }
    let a;
    const ms = time(() => { a = step(table); });
    (a.handEnded ? ends : steps).push(ms);
  }
}
const flies = fliesFor(lineupFor(1));
const long = createTable({ seed: 5, flies, styles: sharedStyles(flies), startingStack: 100000 });
const longMs = time(() => fastForward(long, 5000));
steps.sort((a, b) => a - b); ends.sort((a, b) => a - b); hands.sort((a, b) => a - b);
console.log(`step            avg ${f(avg(steps))}  p99 ${f(pct(steps, 0.99))}  max ${f(steps.at(-1))} ms`);
console.log(`hand-ending     avg ${f(avg(ends))}  p99 ${f(pct(ends, 0.99))}  max ${f(ends.at(-1))} ms`);
console.log(`whole hand      avg ${f(avg(hands))}  p99 ${f(pct(hands, 0.99))}  max ${f(hands.at(-1))} ms  (${(actions / 1000).toFixed(1)} actions)`);
console.log(`getPublicState  avg ${f(avg(reads))} ms`);
console.log(`getFlyInspection avg ${f(avg(looks))} ms`);
console.log(`hashTable       avg ${f(avg(hashes))} ms`);
console.log(`fastForward     ${long.seq} ticks (${long.handNumber} hands) in ${f(longMs)} ms`);
