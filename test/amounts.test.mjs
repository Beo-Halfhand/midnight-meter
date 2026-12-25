// Changes in and out, the limit, and the counting.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { start, pure, refused, NO, U64, ZERO, PLACES, MET, NOT_MET, bytes32, hex, eq, neq, isAnswer } from './helpers.mjs';

/** Fill, close, prove, and return the answer (or the refusal the caller expects). */
const answerOf = async (amounts, o) => { const m = await start(o); await m.fill(amounts); return result(m); };
/** The same from where a chain stands, after some more changes, on a fork so that it can be used again. */
const then = async (m, ...changes) => { const f = await m.fork(); for (const [i, by] of changes) await f.change(i, by); return result(f); };
const result = async (m) => { m.toClose(); await m.prove(); const v = await m.ask(); isAnswer(v, m, v.answer); return v.answer; };
const at = (pairs) => { const a = Array(8).fill(undefined); for (const [i, v] of pairs) a[i] = v; return a; };
const ring = (k, n) => Array.from({ length: n }, (_, i) => (k + i) % 8);

// ---------- one person's amount ----------
test('in and out, as often as they like; the seal is the sealed new total each time', async () => {
  const m = await start();
  for (const by of [100n, 50n, -30n, 0n, -120n, 0n, 250n, -250n, 1n, -1n, 249n, 1n]) {
    const c = await m.change(3, by);
    eq(m.w.state().seals.lookup(3n), pure.sealOf(c.next, 3n, 1n, m.w.self));
  }
  assert.equal(m.open[3].amount, 250n);
  for (const i of PLACES) if (i !== 3) eq(m.w.state().seals.lookup(BigInt(i)), ZERO);
});
test('the limit: exactly max in one go or in steps, one more is refused', async () => {
  const m = await start();
  assert.ok(await refused(() => m.build(0, 251n), NO.overLimit)); await m.change(0, 250n);
  assert.ok(await refused(() => m.build(0, 1n), NO.overLimit)); await m.change(0, 0n);
  await m.change(1, 249n); assert.ok(await refused(() => m.build(1, 2n), NO.overLimit)); await m.change(1, 1n);
  await m.change(1, -1n); await m.change(1, 1n);
});
test('taking out: exactly all is fine, one more is refused, at every size', async () => {
  const m = await start();
  for (const have of [1n, 2n, 137n, 250n]) {
    await m.change(0, have);
    assert.ok(await refused(() => m.build(0, -(have + 1n)), NO.tooMuchOut));
    await m.change(0, -have); assert.equal(m.open[0].amount, 0n);
    assert.ok(await refused(() => m.build(0, -1n), NO.tooMuchOut));
  }
});
test('a first change can\'t take anything out', async () => {
  const m = await start();
  for (const by of [-1n, -250n, -U64]) assert.ok(await refused(() => m.build(0, by), NO.tooMuchOut));
});
test('very large steps don\'t wrap round, in or out', async () => {
  const m = await start(); await m.change(0, 200n);
  for (const by of [U64, U64 - 199n, U64 - 200n, U64 - 150n, 2n ** 63n]) {
    assert.ok(await refused(() => m.build(0, by), NO.overLimit), `in ${by}`);
    assert.ok(await refused(() => m.build(0, -by), NO.tooMuchOut), `out ${by}`);
  }
});
test('the largest limit: max, max + 1, and a step that would wrap', async () => {
  const maxEach = 2n ** 63n - 3n, m = await start({ goal: U64, maxEach });
  assert.ok(await refused(() => m.build(0, maxEach + 1n), NO.overLimit)); await m.change(0, maxEach);
  assert.ok(await refused(() => m.build(0, 1n), NO.overLimit)); assert.ok(await refused(() => m.build(0, U64), NO.overLimit));
  assert.ok(await refused(() => m.build(0, -(maxEach + 1n)), NO.tooMuchOut)); await m.change(0, -maxEach);
});
test('a change of 0 works first, later, in either direction, and gives a new seal', async () => {
  const m = await start();
  await m.change(0, 0n); const a = m.w.state().seals.lookup(0n); neq(a, ZERO);
  await m.change(0, 0n, { step: [true, 0n] }); const b = m.w.state().seals.lookup(0n); neq(a, b);
  await m.change(0, 40n); const c = m.w.state().seals.lookup(0n);
  await m.change(0, 0n); neq(m.w.state().seals.lookup(0n), c); assert.equal(m.open[0].amount, 40n);
});

test('the very same seal again (same random bytes, same amount) is refused, whatever the step says', async () => {
  const m = await start();
  for (const have of [0n, 100n]) { // after a first change of 0, and with something in
    await m.change(0, have); const { nonce } = m.open[0], seal = m.w.state().seals.lookup(0n);
    for (const out of [false, true]) assert.ok(await refused(() => m.build(0, 0n, { step: [out, 0n], fresh: nonce }), NO.sameSeal));
    eq(m.w.state().seals.lookup(0n), seal); await m.change(0, 0n); neq(m.w.state().seals.lookup(0n), seal);
  }
});
test('the very same seal is refused at every place', async () => {
  const m = await start({}, PLACES.map(() => 100n));
  for (const i of PLACES) assert.ok(await refused(() => m.build(i, 0n, { fresh: m.open[i].nonce }), NO.sameSeal));
});

// ---------- lying about what is there ----------
test('before the first change nobody can claim an amount', async () => {
  const m = await start();
  for (const amount of [1n, 250n, U64]) for (const by of [0n, 1n, -1n]) {
    assert.ok(await refused(() => m.build(0, by, { mine: { nonce: bytes32(), amount } }), NO.nothingSealed));
    assert.ok(await refused(() => m.build(0, by, { mine: { nonce: ZERO, amount } }), NO.nothingSealed));
  }
});
test('a wrong old amount, a wrong nonce, or somebody else\'s opening is refused', async () => {
  const m = await start(); await m.change(0, 100n); await m.change(1, 100n);
  const { nonce, amount } = m.open[0]; const near = nonce.slice(); near[31] ^= 1; const near0 = nonce.slice(); near0[0] ^= 1;
  for (const mine of [{ nonce, amount: 101n }, { nonce, amount: 99n }, { nonce, amount: 0n }, { nonce, amount: 250n }, { nonce: near, amount }, { nonce: near0, amount }, { nonce: bytes32(), amount }, { nonce: ZERO, amount: 0n }, m.open[1]]) {
    for (const by of [0n, 1n]) assert.ok(await refused(() => m.build(0, by, { mine }), NO.notSealed));
  }
  await m.change(0, 1n);
});
test('an amount already replaced can\'t be claimed again', async () => {
  const m = await start(); await m.change(0, 200n); const old = m.open[0]; await m.change(0, -200n);
  assert.ok(await refused(() => m.build(0, -200n, { mine: old }), NO.notSealed));
  assert.ok(await refused(() => m.build(0, 0n, { mine: old }), NO.notSealed));
});
test('last round\'s amount is worth nothing in the next one', async () => {
  const m = await start(); await m.change(0, 200n); const old = m.open[0];
  m.w.at(m.proveBy); await m.round();
  for (const by of [-200n, 0n, 1n]) assert.ok(await refused(() => m.build(0, by, { mine: old }), NO.nothingSealed));
  await m.change(0, 10n);
  assert.ok(await refused(() => m.build(0, -50n, { mine: old }), NO.notSealed));
});
test('the same amount and random part in another contract, round or place is another seal', () => {
  const o = { nonce: bytes32(), amount: 100n }, A = bytes32(), B = bytes32();
  const all = [...PLACES.flatMap((p) => [1n, 2n].flatMap((n) => [A, B].map((s) => hex(pure.sealOf(o, BigInt(p), n, s))))),
    hex(pure.sealOf({ ...o, amount: 101n }, 0n, 1n, A)), hex(pure.sealOf({ ...o, nonce: bytes32() }, 0n, 1n, A))];
  assert.equal(new Set(all).size, all.length);
});

test('each witness is asked once, so a client can\'t give two different answers inside one proof', async () => {
  const m = await start(), asked = {}, p = {};
  for (const i of PLACES) await m.change(i, 200n);
  await m.change(0, -5n, { asked }); assert.deepEqual(asked, { secret: 1, mine: 1, step: 1, fresh: 1 });
  m.toClose(); await m.prove({ asked: p }); assert.deepEqual(p, { secret: 1, openings: 1 });
});

// ---------- one block ----------
test('right after openRound, all 8 first changes built on one state land, in any order', async () => {
  for (const order of [PLACES, [...PLACES].reverse(), [3, 7, 0, 5, 1, 6, 2, 4]]) {
    const m = await start();
    const built = await Promise.all(PLACES.map((i) => m.build(i, 94n - (i < 2 ? 1n : 0n)))); // 6*94 + 2*93 = 750
    for (const i of order) assert.equal(m.land(built[i]), true, `place ${i}: ${m.w.lastLandError}`);
    m.toClose(); await m.prove(); isAnswer(await m.ask(), m, MET);
  }
});
test('later in the round too: in, out and 0 from 8 people in one block', async () => {
  const m = await start(); await m.fill([100n, 100n, 100n, 100n, 100n, 100n, undefined, undefined]);
  const built = await Promise.all([[0, 150n], [1, -100n], [2, 0n], [3, 50n], [4, -1n], [5, 1n], [6, 100n], [7, 0n]].map(([i, by]) => m.build(i, by)));
  for (const c of built) assert.equal(m.land(c), true, m.w.lastLandError);
  assert.deepEqual(m.open.map((o) => o.amount), [250n, 0n, 100n, 150n, 99n, 101n, 100n, 0n]); // 800
  m.toClose(); await m.prove(); isAnswer(await m.ask(), m, MET);
});
test('the same person twice in one block: only the first counts', async () => {
  for (const first of [true, false]) { // on an untouched place, and on one with something in
    const m = await start(); if (!first) await m.change(0, 10n);
    const a = await m.build(0, 100n), b = await m.build(0, 100n);
    assert.equal(m.land(a), true); assert.equal(m.land(b), false);
    eq(m.w.state().seals.lookup(0n), pure.sealOf(a.next, 0n, 1n, m.w.self));
    await m.change(0, 50n); // and their book still fits
  }
});
test('the same person takes everything out twice in one block: only once', async () => {
  const m = await start(); await m.change(0, 100n);
  const a = await m.build(0, -100n), b = await m.build(0, -100n);
  assert.equal(m.land(a), true); assert.equal(m.land(b), false); assert.equal(m.land(a), false, 'nor by sending it again');
});

// ---------- how many people ----------
for (const [n, people] of [[4, [0, 1, 2, 3]], [4, [4, 5, 6, 7]], [4, [0, 2, 5, 7]], [3, [1, 4, 6]], [1, [0]], [0, []]])
  test(`${n} people with something in (${people.join(', ') || 'nobody'}): no answer, even far over the goal`, async () => {
    const m = await start(); await m.fill(at(people.map((i) => [i, 250n]))); m.toClose();
    assert.ok(await refused(() => m.buildProve(), NO.tooFew)); isAnswer(await m.ask(), m, 0);
  });
/** Four people with 250 each, none of them at place k, so that k is the one that decides. */
const fourWithout = (k) => start({}, at((k < 4 ? [4, 5, 6, 7] : [0, 1, 2, 3]).map((i) => [i, 250n])));
for (const k of PLACES) test(`4 people and a fifth at place ${k}: the fifth makes it an answer`, async () => {
  const m = await fourWithout(k); const without = await m.fork(); without.toClose();
  assert.ok(await refused(() => without.buildProve(), NO.tooFew)); assert.equal(await then(m, [k, 1n]), MET);
});
for (const n of [5, 6, 7, 8]) test(`${n} people with 1 each: an answer, and it is no`, async () => assert.equal(await answerOf(at(ring(0, n).map((i) => [i, 1n]))), NOT_MET));
test('somebody who took everything out doesn\'t count, at every place', async () => {
  for (const k of PLACES) {
    const m = await fourWithout(k); await m.change(k, 250n); await m.change(k, -250n); m.toClose();
    assert.ok(await refused(() => m.buildProve(), NO.tooFew), `place ${k}`);
  }
});
test('somebody who only made changes of 0 doesn\'t count, at every place', async () => {
  for (const k of PLACES) {
    const m = await fourWithout(k); await m.change(k, 0n); await m.change(k, 0n); m.toClose();
    assert.ok(await refused(() => m.buildProve(), NO.tooFew), `place ${k}`);
  }
});
test('all 8 have made changes but only 4 have something in: no answer; 5: an answer', async () => {
  const m = await start(); await m.fill([200n, 0n, 200n, 0n, 200n, 0n, 200n, 5n]);
  const five = await m.fork(); await m.change(7, -5n); await five.change(7, -4n);
  m.toClose(); five.toClose();
  assert.ok(await refused(() => m.buildProve(), NO.tooFew)); await five.prove(); isAnswer(await five.ask(), five, MET);
});
test('out and in again counts once more', async () => {
  const m = await start(); await m.fill([1n, 1n, 1n, 1n, 1n]); await m.change(2, -1n); await m.change(2, 1n); m.toClose(); await m.prove();
  isAnswer(await m.ask(), m, NOT_MET);
});

// ---------- the sum ----------
const spreads = {
  '5 equal': [150n, 150n, 150n, 150n, 150n], '5 lopsided': [250n, 250n, 248n, 1n, 1n], '5 at the other end': [undefined, undefined, undefined, 250n, 1n, 249n, 1n, 249n],
  '6 with zeros between': [0n, 125n, 125n, 0n, 125n, 125n, 125n, 125n], '8 people': [94n, 94n, 94n, 94n, 94n, 94n, 93n, 93n], '8 lopsided': [1n, 1n, 1n, 1n, 1n, 245n, 250n, 250n],
};
for (const [name, a] of Object.entries(spreads)) test(`goal - 1, goal and goal + 1, ${name}`, async () => {
  const sum = a.reduce((s, x) => s + (x ?? 0n), 0n); assert.equal(sum, 750n, 'the test\'s own sum');
  const j = a.findIndex((x) => x > 1n && x < 250n);
  const m = await (await start()).fill(a);
  assert.equal(await then(m, [j, -1n]), NOT_MET); assert.equal(await then(m), MET); assert.equal(await then(m, [j, 1n]), MET);
});
for (const k of PLACES) test(`place ${k} counts toward the sum: its 1 is what reaches the goal, and is not counted twice`, async () => {
  const [a, b, c, d, e] = ring(k + 1, 5);
  const rest = [[a, 250n], [b, 250n], [c, 200n], [d, 48n], [e, 1n]]; // 749 without k, from 5 people
  const m = await (await start()).fill(at(rest));
  assert.equal(await then(m), NOT_MET); assert.equal(await then(m, [k, 0n]), NOT_MET); assert.equal(await then(m, [k, 1n]), MET);
  assert.equal(await then(m, [d, -1n], [k, 1n]), NOT_MET);
  assert.equal(await then(m, [a, -250n], [d, -1n], [k, 250n]), NOT_MET, '748: counting 250 twice would reach it');
});
test('what was taken out is out of the sum, at every place', async () => {
  const m = await start({}, PLACES.map(() => 100n));
  for (const k of PLACES) { assert.equal(await then(m, [k, -51n]), NOT_MET, `749, place ${k}`); assert.equal(await then(m, [k, -50n]), MET, `750, place ${k}`); }
});
test('small limit, both ends of the goal band', async () => {
  assert.equal(await answerOf([5n, 5n, 5n, 4n, 4n], { goal: 24n, maxEach: 10n }), NOT_MET); assert.equal(await answerOf([5n, 5n, 5n, 5n, 4n], { goal: 24n, maxEach: 10n }), MET);
  assert.equal(await answerOf([10n, 10n, 7n, 1n, 1n], { goal: 30n, maxEach: 10n }), NOT_MET); assert.equal(await answerOf([10n, 10n, 8n, 1n, 1n], { goal: 30n, maxEach: 10n }), MET);
});
test('sums near and past 2^64 don\'t wrap', async () => {
  const maxEach = 2n ** 63n - 3n, o = { goal: U64, maxEach };
  const q = U64 / 5n; assert.equal(5n * q, U64);
  assert.equal(await answerOf([q, q, q, q, q], o), MET); assert.equal(await answerOf([q, q, q, q, q - 1n], o), NOT_MET);
  assert.equal(await answerOf([q, q, q, q, q + 1n], o), MET, 'the sum is exactly 2^64');
  assert.equal(await answerOf([maxEach, maxEach, 5n, 1n, 1n], o), MET, 'the sum is 2^64 + 1');
  assert.equal(await answerOf(PLACES.map(() => maxEach), o), MET, 'the sum is about 2^66');
  assert.equal(await answerOf(PLACES.map(() => 2n ** 61n), o), MET, '8 times 2^61 is exactly 2^64');
  assert.equal(await answerOf(PLACES.map((i) => 2n ** 61n - (i < 2 ? 1n : 0n)), o), NOT_MET, 'and 2 less is one short');
  assert.equal(await answerOf([maxEach, maxEach, maxEach, maxEach, 12n], o), MET, 'the sum is exactly 2^65');
});
