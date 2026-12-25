// Proving, the outcome at every moment, silence, what "final" means, and the fields of the answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { meter, start, pure, refused, NO, T0, DAY, ZERO, PLACES, NONE, MET, NOT_MET, UNPROVEN, bytes32, hex, eq, isEmpty, isAnswer } from './helpers.mjs';

const YES = [150n, 150n, 150n, 150n, 150n], NOPE = [150n, 150n, 150n, 150n, 149n];
const filled = (a = YES) => start({}, a);
const closed = async (a) => (await filled(a)).toClose();
const flip = (u, i = 0) => { const c = u.slice(); c[i] ^= 1; return c; };

// ---------- when ----------
test('prove: not one second before closeAt; at closeAt it works', async () => {
  const m = await filled();
  for (const t of [T0, m.closeAt - 1n]) { m.w.at(t); assert.ok(await refused(() => m.buildProve(), NO.stillOpen)); }
  m.w.at(m.closeAt); await m.prove(); isAnswer(await m.ask(), m, MET);
});
for (const d of [1n, DAY / 2n, DAY - 1n]) test(`prove: ${d} seconds after closeAt works (proveBy is ${DAY} after)`, async () => {
  const m = await filled(NOPE); m.w.at(m.closeAt + d); await m.prove(); isAnswer(await m.ask(), m, NOT_MET);
});
test('prove: at proveBy and after it is too late', async () => {
  const m = await filled();
  for (const d of [0n, 1n, 1000n * DAY]) { m.w.at(m.proveBy + d); assert.ok(await refused(() => m.buildProve(), NO.tooLate)); }
});
test('prove built one second before proveBy but landing at proveBy is refused, and the round stays unproven', async () => {
  const m = await filled(); m.w.at(m.proveBy - 1n); const p = await m.buildProve();
  m.w.at(m.proveBy); assert.equal(m.w.land(p), false); isAnswer(await m.ask(), m, UNPROVEN);
});

// ---------- who ----------
test('only the auditor proves: not the organiser, a person, a stranger, or the public key code', async () => {
  const m = await closed();
  for (const as of [m.organiser, ...m.people, bytes32(), ZERO, m.terms.auditor]) assert.ok(await refused(() => m.buildProve({ as }), NO.auditor));
  isAnswer(await m.ask(), m, NONE); await m.prove();
});
test('the answer comes once: a second prove is refused, also from the same block', async () => {
  const m = await closed(); const a = await m.buildProve(), b = await m.buildProve();
  assert.equal(m.w.land(a), true); assert.equal(m.w.land(b), false);
  assert.ok(await refused(() => m.buildProve(), NO.answered)); isAnswer(await m.ask(), m, MET);
  m.w.at(m.proveBy); assert.ok(await refused(() => m.buildProve(), /(this round has its answer|too late to prove)$/)); isAnswer(await m.ask(), m, MET);
});

// ---------- the auditor can't choose the answer ----------
for (const k of PLACES) test(`one wrong opening at place ${k} is refused, whatever is wrong with it`, async () => {
  const m = await closed(PLACES.map(() => 100n));
  const o = m.open[k], others = m.open.filter((_, i) => i !== k);
  const wrong = [{ ...o, amount: 101n }, { ...o, amount: 99n }, { ...o, amount: 0n }, { ...o, amount: 2n ** 64n - 1n }, { ...o, nonce: bytes32() }, { ...o, nonce: flip(o.nonce) }, { ...o, nonce: flip(o.nonce, 31) }, { nonce: ZERO, amount: 0n }, others[0]];
  for (const x of wrong) assert.ok(await refused(() => m.buildProve({ openings: m.open.map((y, i) => (i === k ? x : y)) }), NO.opening));
  await m.prove();
});
test('openings swapped between any two places are refused, also when the amounts are equal', async () => {
  const m = await closed(PLACES.map(() => 100n));
  for (const i of PLACES) for (let j = i + 1; j < 8; j++) {
    const openings = [...m.open]; [openings[i], openings[j]] = [openings[j], openings[i]];
    assert.ok(await refused(() => m.buildProve({ openings }), NO.opening), `${i} and ${j}`);
  }
});
test('a place with a change of 0 must be opened too', async () => {
  const m = await closed([...YES, 0n]);
  assert.ok(await refused(() => m.buildProve({ openings: m.open.map((o, i) => (i === 5 ? { nonce: bytes32(), amount: 0n } : o)) }), NO.opening));
  assert.ok(await refused(() => m.buildProve({ openings: m.open.map((o, i) => (i === 5 ? { ...o, amount: 250n } : o)) }), NO.opening));
});
test('an opening from before the last change is refused', async () => {
  const m = await filled([...YES, 100n]); const before = [...m.open]; await m.change(5, -100n); m.toClose();
  assert.ok(await refused(() => m.buildProve({ openings: before }), NO.opening));
});
test('last round\'s openings are refused in this one', async () => {
  const m = await filled(); const old = m.open; m.w.at(m.proveBy); await m.round(); await m.fill(YES); m.toClose();
  assert.ok(await refused(() => m.buildProve({ openings: old }), NO.opening));
});
for (const k of PLACES) test(`an amount claimed for untouched place ${k} is not looked at: it adds no person and no amount`, async () => {
  const big = { nonce: bytes32(), amount: 250n };
  const four = [1, 2, 3, 4].map((d) => (k + d) % 8);
  const m = await closed(PLACES.map((i) => (four.includes(i) ? 250n : undefined)));
  const openings = m.open.map((o, i) => (i === k ? big : o));
  assert.ok(await refused(() => m.buildProve({ openings }), NO.tooFew));
  const five = [...four, (k + 5) % 8];
  const n = await closed(PLACES.map((i) => (five.includes(i) ? 149n : undefined)));
  await n.prove({ openings: n.open.map((o, i) => (five.includes(i) ? o : { nonce: bytes32(), amount: 2n ** 64n - 1n })) });
  isAnswer(await n.ask(), n, NOT_MET);
});
test('without one person\'s random part the auditor can\'t prove, and the round ends unproven', async () => {
  const m = await closed(PLACES.map(() => 200n));
  assert.ok(await refused(() => m.buildProve({ openings: m.open.map((o, i) => (i === 6 ? { ...o, nonce: bytes32() } : o)) }), NO.opening));
  m.w.at(m.proveBy); isAnswer(await m.ask(), m, UNPROVEN);
});

// ---------- the outcome through a round's life ----------
test('unknown ids get an empty answer at every stage, also ids that are nearly right', async () => {
  const m = await meter(), other = await (await meter()).round();
  const check = async () => { for (const id of [ZERO, bytes32(), other.about, m.terms.rules, m.terms.auditor, flip(m.about), flip(m.about, 31)]) isEmpty(await m.ask(id)); };
  const next = pure.aboutOf(m.terms, 1n, pure.peopleOf(m.people.map((s) => pure.nameOf(s, 1n, m.w.self))), T0 + DAY, T0 + 2n * DAY, m.w.self);
  isEmpty(await m.ask(next)); isEmpty(await m.ask(ZERO));
  await m.round({ closeAt: T0 + DAY, proveBy: T0 + 2n * DAY }); eq(m.about, next, 'the about can be worked out before'); await check();
  isAnswer(await m.ask(), m, NONE);
  await m.fill(YES); await check(); m.toClose(); await check(); await m.prove(); await check(); m.w.at(m.proveBy); await check(); await m.round(); await check();
});
test('no answer until it is proven or proveBy; then unproven, exactly at proveBy, with nobody doing anything', async () => {
  const m = await filled();
  for (const t of [T0, m.closeAt - 1n, m.closeAt, m.proveBy - 1n]) { m.w.at(t); isAnswer(await m.ask(), m, NONE); }
  for (const t of [m.proveBy, m.proveBy + 1n, m.proveBy + 5000n * DAY]) { m.w.at(t); isAnswer(await m.ask(), m, UNPROVEN); }
  assert.equal(m.w.state().rounds.lookup(m.about).answer, NONE, 'the map itself never says unproven');
});
test('a round nobody touched ends unproven, not as a no', async () => {
  const m = await (await meter()).round(); m.toClose(); assert.ok(await refused(() => m.buildProve(), NO.tooFew));
  m.w.at(m.proveBy); isAnswer(await m.ask(), m, UNPROVEN);
});
for (const [a, answer, name] of [[YES, MET, 'yes'], [NOPE, NOT_MET, 'no']]) test(`a ${name} is final at once and never changes: not by time, new rounds or their answers`, async () => {
  const m = await closed(a); await m.prove();
  const old = { about: m.about, proveBy: m.proveBy }; const same = async () => isAnswer(await m.ask(old.about), m, answer, old);
  await same(); const v = await m.ask();
  for (const t of [m.proveBy - 1n, m.proveBy, m.proveBy + 1n, m.proveBy + 400n * DAY]) { m.w.at(t); await same(); }
  await m.round(); await same(); await m.fill(answer === MET ? NOPE : YES); await same(); m.toClose(); await same(); await m.prove(); await same();
  isAnswer(await m.ask(), m, answer === MET ? NOT_MET : MET);
  m.w.wait(100n * DAY); await same(); assert.deepEqual(await m.ask(old.about), v, 'every field is as it was');
  assert.equal(m.w.state().rounds.lookup(old.about).answer, answer);
});
test('unproven stays unproven: a late auditor can\'t reach an old round through a new one', async () => {
  const m = await filled(); const old = { about: m.about, proveBy: m.proveBy }, openings = m.open;
  m.w.at(m.proveBy); await m.round();
  assert.ok(await refused(() => m.buildProve({ openings }), NO.stillOpen)); m.toClose();
  assert.ok(await refused(() => m.buildProve({ openings }), NO.tooFew), 'this round has no changes at all');
  isAnswer(await m.ask(old.about), m, UNPROVEN, old); m.w.at(m.proveBy); isAnswer(await m.ask(old.about), m, UNPROVEN, old);
});
test('every old answer can still be read after 9 rounds', async () => {
  const m = await meter(), all = [], plan = [MET, NOT_MET, UNPROVEN];
  for (let i = 0; i < 9; i++) {
    const answer = plan[i % 3]; await m.round(); await m.fill(answer === NOT_MET ? NOPE : YES); m.toClose();
    if (answer === UNPROVEN) m.w.at(m.proveBy); else await m.prove();
    all.push({ about: m.about, proveBy: m.proveBy, answer });
    isAnswer(await m.ask(all[0].about), m, all[0].answer, all[0]);
  }
  for (const r of all) isAnswer(await m.ask(r.about), m, r.answer, r);
  assert.equal(m.w.state().rounds.size(), 9n); assert.equal(new Set(all.map((r) => hex(r.about))).size, 9);
});
test('asking changes nothing', async () => {
  const m = await closed(); const snap = () => { const s = m.w.state(); return JSON.stringify([s.number, hex(s.live), s.rounds.size(), [...s.seals].map(([k, v]) => [k, hex(v)]).sort(), [...s.rounds].map(([k, v]) => [hex(k), v.answer])], (_, v) => (typeof v === 'bigint' ? `${v}n` : v)); };
  const a = snap(); await m.ask(); await m.ask(bytes32()); m.w.at(m.proveBy); await m.ask(); assert.equal(snap(), a);
});
test('who is always empty and endsBy is proveBy, with every answer and at every stage', async () => {
  const exact = async (m, answer) => { const v = await m.ask(); assert.deepEqual(Object.keys(v).sort(), ['about', 'answer', 'endsBy', 'final', 'who']); assert.deepEqual(v.who, ZERO); assert.equal(v.endsBy, m.proveBy); assert.equal(v.answer, answer); };
  for (const [a, answer] of [[YES, MET], [NOPE, NOT_MET]]) { const m = await filled(a); await exact(m, NONE); m.toClose(); await exact(m, NONE); await m.prove(); await exact(m, answer); m.w.at(m.proveBy + DAY); await exact(m, answer); }
  const s = await filled(); s.w.at(s.proveBy); await exact(s, UNPROVEN);
});
