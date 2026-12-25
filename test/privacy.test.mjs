// What everybody can see: only what the design lists. Looks for the bytes in what a transaction makes public and in the state.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { meter, start, pure, PLACES, MET, NOT_MET, U64, ZERO, bytes32, hex, neq, isAnswer } from './helpers.mjs';

// Amounts of 8 bytes that can't turn up by chance. The limit is large so they fit.
const LIMIT = 0x5f3759df12345678n, GOAL = 2n * LIMIT + 0x0123456789abcdn;
const A = 0x1b2c3d4e5f607182n, B = 0x0a1b7c8d9eaf3142n;
const le = (n) => { let h = ''; for (let x = n; x > 0n; x >>= 8n) h += (x & 255n).toString(16).padStart(2, '0'); return h; };
const be = (n) => { const h = n.toString(16); return h.length % 2 ? `0${h}` : h; };

/** The chain leaves out zero bytes at the end of a value (1 seal in 256 has one), so everything is compared without them. */
const short = (u) => hex(u).replace(/(00)+$/, '');
/** Plain data only: something this can't see into fails the test rather than hiding a leak. `label` names known bytes. */
const dump = (x, label = (h) => h) => {
  if (x instanceof Uint8Array) return `x${label(short(x))}`;
  if (typeof x === 'bigint') return `x${label(le(x))}`;
  if (Array.isArray(x)) return x.map((y) => dump(y, label));
  if (x instanceof Map) return [...x].map(([k, v]) => [dump(k, label), dump(v, label)]);
  if (x === null || x === undefined || ['string', 'number', 'boolean'].includes(typeof x)) return x ?? null;
  const proto = Object.getPrototypeOf(x);
  if (proto !== Object.prototype && proto !== null) throw new Error(`can't look into a ${proto.constructor?.name}`);
  return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, dump(v, label)]));
};
const text = (x, label) => JSON.stringify(dump(x, label));
/** What a transaction makes public: its transcript, the call's input and output, and its declared budget. */
const seen = (built) => ({ transcript: built.proofData.publicTranscript, input: built.proofData.input, output: built.proofData.output, gas: built.gas });
/** The whole public state after a transaction, raw, as the chain stores it. */
const stateAfter = (built) => built.proofData.finalQueryContext.state.state.encode();
const has = (hay, h) => hay.includes(h);
const hidden = (hay, items, where) => {
  for (const [name, v] of Object.entries(items)) for (const h of typeof v === 'bigint' ? [le(v), be(v), String(v)] : [short(v), hex(v.slice().reverse()).replace(/^(00)+/, '')]) assert.ok(!has(hay, h), `${name} is in ${where}`);
};
const make = () => start({ goal: GOAL, maxEach: LIMIT });

test('the search itself works: it finds what is public, and finds the amount where it is private', async () => {
  const m = await make(); await m.change(0, A); const c = await m.change(0, B);
  const pub = text(seen(c.built)), priv = text(c.built.proofData.privateTranscriptOutputs), state = text(stateAfter(c.built));
  assert.ok(has(pub, short(m.who[0])), 'the name is public'); assert.ok(has(pub, short(pure.sealOf(m.open[0], 0n, 1n, m.w.self))), 'the seal is public');
  assert.ok(has(state, short(pure.sealOf(m.open[0], 0n, 1n, m.w.self)))); assert.ok(has(state, le(GOAL)), 'the goal is in the state'); assert.ok(has(state, le(LIMIT)));
  for (const x of [le(A), le(B), short(m.people[0]), short(m.open[0].nonce)]) assert.ok(has(priv, x), 'the private part holds it, in this very form');
});
test('a change shows no amount, step, total, secret or random part, in the transaction or the state', async () => {
  const m = await make();
  for (const by of [A, B, -A, 0n, -B]) {
    const before = m.open[4], c = await m.change(4, by), after = m.open[4];
    const items = { 'the secret': m.people[4], 'the old random part': before.nonce, 'the new random part': after.nonce };
    if (by) items['the step'] = by < 0n ? -by : by; if (before.amount) items['the old amount'] = before.amount; if (after.amount) items['the new amount'] = after.amount;
    hidden(text(seen(c.built)), items, 'the transaction'); hidden(text(stateAfter(c.built)), items, 'the state');
  }
});
test('the proof shows no amount, sum, secret or random part, for a yes and a no', async () => {
  for (const [amounts, answer] of [[[A, B, A - 5n, B + 9n, A + 77n, LIMIT - 3n, LIMIT - 1n], MET], [[A, B, A - 5n, B + 9n, 0x0102030405060708n], NOT_MET]]) {
    const m = await make(); await m.fill(amounts); m.toClose(); const p = await m.prove(); isAnswer(await m.ask(), m, answer);
    const items = { 'the auditor\'s secret': m.auditor, 'the sum': m.sum() };
    if (m.sum() > U64) items['the sum, cut to 64 bits'] = m.sum() & U64;
    if (m.sum() < GOAL) items['how far from the goal'] = GOAL - m.sum(); else items['how far over the goal'] = m.sum() - GOAL;
    amounts.forEach((a, i) => { items[`amount ${i}`] = a; items[`random part ${i}`] = m.open[i].nonce; items[`sum up to ${i}`] = amounts.slice(0, i + 1).reduce((x, y) => x + y, 0n); });
    hidden(text(seen(p)), items, 'the transaction'); hidden(text(stateAfter(p)), items, 'the state');
  }
});
test('opening a round shows none of the secrets', async () => {
  const m = await meter(); const { built } = await m.buildRound(); m.w.land(built);
  const items = { 'the organiser\'s secret': m.organiser }; m.people.forEach((s, i) => { items[`person ${i}'s secret`] = s; });
  hidden(text(seen(built)), items, 'the transaction'); hidden(text(stateAfter(built)), items, 'the state');
});
// 1 seal in 256 ends in a zero byte. The chain stores it a byte shorter and the declared cost differs by a hair. That follows
// from the public seal alone, not from the amount, so the tests that compare whole transactions use seals without it.
/** Build a change whose new seal doesn't end in a zero byte. */
const plain = async (m, place, o) => { for (let tries = 0; tries < 20; tries++) { const c = await m.build(place, 0n, o); if (pure.sealOf(c.next, BigInt(place), m.number, m.w.self)[31] !== 0) return c; } throw new Error('20 seals in a row end in a zero byte: they are not random'); };
/** Seal again, with a change of 0, wherever a seal ends in a zero byte. */
const settle = async (m) => { for (const i of PLACES) for (let tries = 0; tries < 20 && m.w.state().seals.lookup(BigInt(i))[31] === 0 && short(m.w.state().seals.lookup(BigInt(i))) !== ''; tries++) await m.change(i, 0n); };
/** Several alternatives for one person's next change, built on one state, with only the new seal given a label. */
const sameLook = async (m, place, steps) => {
  const looks = [];
  for (const step of steps) {
    const c = await plain(m, place, { step }), seal = short(pure.sealOf(c.next, BigInt(place), m.number, m.w.self));
    const pub = text(seen(c.built)); assert.ok(has(pub, seal)); looks.push(text(seen(c.built), (h) => (h === seal ? 'NEW' : h)));
  }
  for (const [i, l] of looks.entries()) assert.equal(l, looks[0], `step ${steps[i]} looks different from ${steps[0]}`);
};
test('in, out, 0, all of it and up to the limit: the same transaction but for the new seal, at every place', async () => {
  const m = await (await meter()).round();
  // the whole range at two places, both directions at every place
  for (const i of PLACES) { await m.change(i, 100n); await sameLook(m, i, i === 0 || i === 7 ? [[false, 1n], [true, 1n], [false, 0n], [true, 0n], [true, 100n], [false, 150n], [true, 99n]] : [[false, 1n], [true, 100n], [true, 0n]]); }
});
test('a first change looks the same whatever its size', async () => {
  const m = await (await meter()).round(); for (const i of PLACES) await sameLook(m, i, i === 0 || i === 7 ? [[false, 1n], [false, 0n], [true, 0n], [false, 250n], [false, 137n]] : [[false, 1n], [false, 250n], [true, 0n]]);
});
test('two states with different amounts behind them look the same but for the old and new seal', async () => {
  const keys = { organiser: bytes32(), auditor: bytes32(), rules: bytes32(), people: PLACES.map(() => bytes32()), address: 'ab'.repeat(32) };
  const looks = [];
  for (const [had, step] of [[250n, [true, 250n]], [0n, [false, 3n]], [17n, [false, 0n]]]) {
    const m = await (await meter(keys)).round(); await m.change(2, had); await settle(m);
    const old = short(pure.sealOf(m.open[2], 2n, 1n, m.w.self)), c = await plain(m, 2, { step }), now = short(pure.sealOf(c.next, 2n, 1n, m.w.self));
    looks.push(text(seen(c.built), (h) => (h === old ? 'OLD' : h === now ? 'NEW' : h)));
  }
  assert.equal(looks[1], looks[0]); assert.equal(looks[2], looks[0]);
});
test('the proof looks the same for 5 people with something in as for 8, and for just enough as for far too much', async () => {
  const keys = { organiser: bytes32(), auditor: bytes32(), rules: bytes32(), people: PLACES.map(() => bytes32()), address: 'cd'.repeat(32) };
  const look = async (amounts, answer) => {
    const m = await (await meter(keys)).round(); await m.fill(amounts); await settle(m); m.toClose(); const p = await m.prove(); isAnswer(await m.ask(), m, answer);
    const seals = new Map(PLACES.map((i) => [short(m.w.state().seals.lookup(BigInt(i))), `SEAL${i}`]));
    return text(seen(p), (h) => seals.get(h) ?? h);
  };
  const yes = [await look([150n, 150n, 150n, 150n, 150n, 0n, 0n, 0n], MET), await look(PLACES.map(() => 250n), MET), await look([0n, 250n, 0n, 1n, 249n, 0n, 249n, 1n], MET)];
  assert.equal(yes[1], yes[0]); assert.equal(yes[2], yes[0]);
  const no = [await look([1n, 1n, 1n, 1n, 1n, 0n, 0n, 0n], NOT_MET), await look([94n, 94n, 94n, 94n, 94n, 93n, 93n, 93n], NOT_MET)];
  assert.equal(no[1], no[0]); assert.notEqual(no[0], yes[0], 'only the answer itself differs');
  // a yes and a no differ in nothing but small values (the answer), never in shape
  const mask = (s) => s.replace(/"x(0[12])?"/g, '"ANSWER"'); assert.equal(mask(no[0]), mask(yes[0]));
});
test('people have new names every round and in every contract, and the names don\'t give away the link', async () => {
  const people = PLACES.map(() => bytes32()), a = await (await meter({ people })).round(), b = await (await meter({ people })).round();
  const all = [...a.who, ...b.who]; for (let i = 0; i < 3; i++) { a.w.at(a.proveBy); await a.round(); all.push(...a.who); }
  assert.equal(new Set(all.map(hex)).size, 40);
  for (const s of people) { neq(pure.roleId(s), pure.nameOf(s, 1n, a.w.self)); neq(pure.nameOf(s, 1n, a.w.self), s); neq(pure.nameOf(s, 0n, a.w.self), pure.nameOf(s, 1n, a.w.self)); }
});
test('equal amounts give different seals: across people, rounds and repeated changes', async () => {
  const m = await (await meter()).round(), seals = [];
  for (let r = 0; r < 2; r++) { for (const i of PLACES) { await m.change(i, 100n); seals.push(hex(m.w.state().seals.lookup(BigInt(i)))); await m.change(i, 0n); seals.push(hex(m.w.state().seals.lookup(BigInt(i)))); } m.w.at(m.proveBy); await m.round(); }
  assert.equal(new Set(seals).size, 32); assert.ok(!seals.includes(hex(ZERO)));
});
test('the random part really hides the amount: a seal can\'t be found by trying every amount without it', async () => {
  const m = await (await meter()).round(); await m.change(0, 42n); const seal = hex(m.w.state().seals.lookup(0n));
  for (let x = 0n; x <= 250n; x++) for (const nonce of [ZERO, m.who[0], m.about]) assert.notEqual(hex(pure.sealOf({ nonce, amount: x }, 0n, 1n, m.w.self)), seal);
});
