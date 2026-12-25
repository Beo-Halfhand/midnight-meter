// A plain model of the rules against the contract, over seeded random sequences. Part of "amounts", apart to keep files short.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { meter, start, pure, refused, NO, PLACES, NONE, MET, NOT_MET, UNPROVEN, bytes32, eq, isAnswer, seeded } from './helpers.mjs';

for (const seed of [1, 2, 3, 4, 5, 6]) test(`a plain model agrees over 3 rounds of random changes, seed ${seed}`, async () => {
  const r = seeded(seed * 7919), maxEach = BigInt(r.int(10, 40)), goal = 2n * maxEach + BigInt(r.int(4, Number(maxEach)));
  const m = await meter({ goal, maxEach }), past = [];
  const seen = { [MET]: 0, [NOT_MET]: 0, [UNPROVEN]: 0 };
  for (let round = 0; round < 3; round++) {
    await m.round();
    const model = Array(8).fill(0n), touched = Array(8).fill(false), active = r.next() < 0.2 ? r.int(3, 5) : r.int(6, 8), lean = r.next();
    for (let n = 0; n < 26; n++) {
      const i = r.int(0, active - 1), out = r.next() < 0.45 * (1 - lean / 2), size = BigInt(r.int(0, Number(maxEach) + 3)), kind = r.next();
      const by = out ? -size : size;
      if (kind < 0.08) { const mine = { ...m.open[i], amount: m.open[i].amount + 1n }; assert.ok(await refused(() => m.build(i, by, { mine }), touched[i] ? NO.notSealed : NO.nothingSealed)); continue; }
      if (kind < 0.12) { assert.ok(await refused(() => m.build(i, by, { as: m.people[(i + 1) % 8] }), NO.notYours)); continue; }
      const next = model[i] + by;
      if (next < 0n) assert.ok(await refused(() => m.build(i, by), NO.tooMuchOut), `seed ${seed}, ${model[i]} ${by}`);
      else if (next > maxEach) assert.ok(await refused(() => m.build(i, by), NO.overLimit), `seed ${seed}, ${model[i]} + ${by}`);
      else { await m.change(i, by, { step: [out, size] }); model[i] = next; touched[i] = true; }
      eq(m.w.state().seals.lookup(BigInt(i)), touched[i] ? pure.sealOf(m.open[i], BigInt(i), m.number, m.w.self) : new Uint8Array(32));
    }
    m.toClose();
    const count = model.filter((x) => x > 0n).length, sum = model.reduce((a, b) => a + b, 0n);
    let expected;
    if (count < 5) { assert.ok(await refused(() => m.buildProve(), NO.tooFew), `seed ${seed}: ${model}`); expected = UNPROVEN; }
    else if (r.next() < 0.1) expected = UNPROVEN; // a silent auditor
    else { await m.prove(); expected = sum >= goal ? MET : NOT_MET; }
    if (expected === UNPROVEN) { isAnswer(await m.ask(), m, NONE); m.w.at(m.proveBy); }
    past.push({ about: m.about, proveBy: m.proveBy, expected, text: `seed ${seed} round ${m.number}: ${model} goal ${goal}` });
    seen[expected]++;
    for (const p of past) { const v = await m.ask(p.about); assert.equal(v.answer, p.expected, p.text); isAnswer(v, m, p.expected, p); }
  }
});
for (const seed of [11, 12, 13, 14]) test(`random final amounts close to the goal, seed ${seed}`, async () => {
  const r = seeded(seed * 104729), maxEach = 100n, goal = BigInt(r.int(204, 300));
  for (let n = 0; n < 6; n++) {
    const m = await start({ goal, maxEach });
    const a = PLACES.map(() => (r.next() < 0.25 ? 0n : BigInt(r.int(1, 60))));
    let gap = goal + BigInt(r.int(-1, 1)) - a.reduce((x, y) => x + y, 0n); // steer the sum to goal - 1, goal or goal + 1
    for (const i of PLACES) { const t = a[i] + gap < 0n ? 0n : a[i] + gap > maxEach ? maxEach : a[i] + gap; gap -= t - a[i]; a[i] = t; }
    await m.fill(a); m.toClose();
    const sum = a.reduce((x, y) => x + y, 0n), count = a.filter((x) => x > 0n).length;
    if (count < 5) { assert.ok(await refused(() => m.buildProve(), NO.tooFew), String(a)); continue; }
    await m.prove(); isAnswer(await m.ask(), m, sum >= goal ? MET : NOT_MET);
  }
});
