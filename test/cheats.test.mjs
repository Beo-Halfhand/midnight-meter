// A cheat edits their own client: every assert in it is gone. The honest circuit, whose key the chain holds, must refuse what it builds.
// This runs the circuit's own checker. That a node then refuses a forged proof is something only a real node can show.
import test, { after } from 'node:test'; import assert from 'node:assert/strict';
import { makeChecker, cheatBuild, bytes32 } from './kit.mjs'; import { W, BUILD, H, Z, P, meter, opened, put, step, auditor, names } from './own.mjs';
const ck = makeChecker(BUILD), evil = await cheatBuild(BUILD), C = () => new evil.Contract(W);
const fooled = async (d, who, circuit, ...a) => { const tx = await d.w.buildWith(C(), who, circuit, ...a); assert.equal(await ck.refuses(circuit, tx), 'refused'); };
const fine = async (d, who, circuit, ...a) => ck.passes(circuit, await d.w.buildWith(C(), who, circuit, ...a));   // the same cheat client, behaving: must be accepted
const full = async (list) => { const d = await opened(); for (const [i, x] of list.entries()) if (x !== null) await put(d, i, x); d.w.wait(2n * H); return d; };
test('change: somebody else, too much, more than there is, another start', async () => { const d = await opened(); await put(d, 0, 100n); const me = d.ppl[0];
  await fine(d, step(me, 150n), 'change', 0n); await fine(d, step(me, 100n, true), 'change', 0n);
  await fooled(d, step({ ...me, sk: bytes32() }, 1n), 'change', 0n); await fooled(d, step({ ...me, sk: d.ppl[1].sk }, 1n), 'change', 0n);
  await fooled(d, step(me, 151n), 'change', 0n); await fooled(d, step(me, 101n, true), 'change', 0n);
  await fooled(d, step({ ...me, at: { ...me.at, amount: 99n } }, 1n), 'change', 0n); await fooled(d, step({ ...me, at: { nonce: bytes32(), amount: 100n } }, 1n), 'change', 0n);
  await fooled(d, step({ ...d.ppl[1], at: { nonce: bytes32(), amount: 5n } }, 1n), 'change', 1n); });
test('change: after the close', async () => { const d = await full([100n]); await fooled(d, step(d.ppl[0], 1n), 'change', 0n); });
test('openRound: a stranger, a running round, bad dates, bad names', async () => { const d = await meter(), n = names(d, d.w), c = d.w.now + 2n * H, p = c + H; await fine(d, d.org, 'openRound', n, c, p);
  await fooled(d, d.aud, 'openRound', n, c, p); await fooled(d, d.org, 'openRound', n, d.w.now + H - 1n, p); await fooled(d, d.org, 'openRound', n, c, c + H - 1n); await fooled(d, d.org, 'openRound', n, c, d.w.now + 5184001n);
  await fooled(d, d.org, 'openRound', n.with(3, new Uint8Array(32)), c, p); await fooled(d, d.org, 'openRound', n.with(7, n[0]), c, p); await d.w.call(d.org, 'openRound', n, c, p); await fooled(d, d.org, 'openRound', n, c + H, p + H); });
test('prove: a stranger, a wrong amount at each place, 4 people', async () => { const d = await full([200n, 100n, 100n, 100n, 100n, 100n, 40n, 9n]); await fine(d, auditor(d), 'prove');   // 749
  await fooled(d, auditor({ ...d, aud: d.org }), 'prove');
  for (let i = 0; i < 8; i++) { const all = auditor(d).all; all[i] = { ...all[i], amount: all[i].amount + 1n }; await fooled(d, auditor(d, all), 'prove'); }
  const e = await full([250n, 250n, 250n, 250n]); await fooled(e, auditor(e), 'prove'); const f = await full([250n, 250n, 250n, 250n, 0n]); await fooled(f, auditor(f), 'prove'); });
test('prove: too early, too late, the other answer', async () => { const d = await opened(); for (const i of [0, 1, 2, 3, 4]) await put(d, i, 150n); await fooled(d, auditor(d), 'prove'); d.w.wait(2n * H); await fine(d, auditor(d), 'prove');
  const tx = await d.w.build(auditor(d), 'prove'), t = structuredClone(tx.proofData.publicTranscript); let hit = 0;   // 750 = met. Write "not met" in the public part instead
  const flip = (x) => { if (x instanceof Uint8Array) return; if (Array.isArray(x)) return x.forEach(flip); if (x && typeof x === 'object') { if (Array.isArray(x.value) && x.value.length === 5) { const v = x.value[4]; if (v instanceof Uint8Array && v.length === 1 && v[0] === 1) { x.value[4] = new Uint8Array([2]); hit++; } } Object.values(x).forEach(flip); } }; flip(t);
  assert.equal(hit, 1); assert.equal(await ck.refuses('prove', { circuit: 'prove', proofData: { input: tx.proofData.input, output: tx.proofData.output, publicTranscript: t, privateTranscriptOutputs: tx.proofData.privateTranscriptOutputs } }), 'refused');
  d.w.wait(2n * H); await fooled(d, auditor(d), 'prove'); });
