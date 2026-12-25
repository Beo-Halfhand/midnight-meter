// A surprise of an earlier contract (a second call in one block that "ran out of gas budget" on an empty or short list), on Meter's 8 places: filled when
// the round opens, and, as a control, never written. How many of 8 first changes land in one block, and how close the worst one came:
// the smallest share of its declared budget with which it still lands after the seven others. Over 100% would be refused.
import { makeWorld } from '../test/sim.mjs'; import { W, H, honest, cast, names, step, changed } from '../test/own.mjs'; import { createInitialQueryContext, CostModel } from '@midnight-ntwrk/compact-runtime';
const get = (k) => [`  const was = seals.lookup(${k});\n`, `  const was = seals.member(${k}) ? seals.lookup(${k}) : default<Bytes<32>>;\n`];
const bare = await changed('bare', [['    seals.insert(i, default<Bytes<32>>);\n', ''], get('p'), get('place')]);
const lands = (w, x, f) => { const e = x.proofData, g = x.gas[0], s = (v) => BigInt(Math.floor(Number(v) * f)), qc = createInitialQueryContext(w._sim.getState(), w.address, Number(w.now), '00'.repeat(32)); try { qc.runTranscript({ gas: { readTime: s(g.readTime), computeTime: s(g.computeTime), bytesWritten: s(g.bytesWritten), bytesDeleted: 0n }, effects: e.finalQueryContext.effects, program: e.publicTranscript }, CostModel.initialCostModel()); return true; } catch { return false; } };
const need = (w, x) => { let lo = 0, hi = 4; if (!lands(w, x, hi)) return Infinity; for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (lands(w, x, m)) hi = m; else lo = m; } return hi; };
for (const [what, build] of [['filled when the round opens (Meter)', honest], ['never written (control)', bare]]) { let ok = 0, worst = 0, alone = 0; const T = 12;
  for (let t = 0; t < T; t++) { const d = cast(), w = await makeWorld({ build, witnesses: W, args: [d.terms] }); await w.call(d.org, 'openRound', names(d, w), w.now + 2n * H, w.now + 4n * H);
    const txs = await Promise.all(d.ppl.map((p, i) => w.build(step(p, 100n), 'change', BigInt(i)))); alone = Math.max(alone, need(w, txs[0])); for (const x of txs) { worst = Math.max(worst, need(w, x)); ok += w.land(x); } }
  console.log(`${what}: ${ok} of ${8 * T} landed. Budget needed: ${(100 * alone).toFixed(0)}% alone, ${(100 * worst).toFixed(0)}% at worst in a full block`); }
