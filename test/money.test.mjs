// Payout, the pot, on Meter's rounds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { meter, pot, address, refused, NO, T0, HOUR, DAY, PLACES, MET, NOT_MET, UNPROVEN, bytes32, hex, pure, moneyOf } from './helpers.mjs';

const YES = [150n, 150n, 150n, 150n, 150n], NOPE = [150n, 150n, 150n, 150n, 149n];
const opened = async (o) => (await meter()).round(o);
/** Bring a round to its answer: fill, close, prove or stay silent. */
const ended = new Map(); // a round's about -> the answer it got, for the refusals to expect afterwards
const end = async (m, answer) => { ended.set(hex(m.about), answer); await m.fill(answer === NOT_MET ? NOPE : YES); m.toClose(); if (answer === UNPROVEN) m.w.at(m.proveBy); else await m.prove(); return m; };
const go = (p, circuit) => p.w.call({}, circuit), tryTo = (p, circuit) => () => p.w.build({}, circuit);
const fund = async (p) => {
  assert.equal(p.w.holdings(), 0n); const tx = await go(p, 'fund');
  assert.deepEqual(moneyOf(tx), { received: p.amount, sent: [] }); assert.equal(p.w.holdings(), p.amount); return p;
};
/** This circuit pays the whole pot to this address, once, and nothing works afterwards. */
const pays = async (p, circuit, to) => {
  const tx = await go(p, circuit), { received, sent } = moneyOf(tx);
  assert.equal(received, 0n); assert.equal(sent.length, 1); assert.equal(sent[0].to, hex(to.bytes)); assert.equal(sent[0].amount, p.amount);
  assert.equal(p.w.holdings(), 0n); await spent(p);
};
const spent = async (p) => {
  const now = p.w.now;
  assert.ok(await refused(tryTo(p, 'fund'), NO.hadMoney));
  // The payment that fits the answer finds an empty pot; the other is refused for the answer (or, just as true, for the empty pot).
  const yes = (ended.get(hex(p.about)) ?? UNPROVEN) === MET;
  assert.ok(await refused(tryTo(p, yes ? 'release' : 'refund'), NO.noMoney));
  assert.ok(await refused(tryTo(p, yes ? 'refund' : 'release'), yes ? /(there is no money in this pot|the answer is not against paying)$/ : /(there is no money in this pot|the answer is not met)$/));
  p.w.at(p.backstopAt > now ? p.backstopAt : now); assert.ok(await refused(tryTo(p, 'backstop'), NO.noMoney));
  assert.equal(p.w.holdings(), 0n);
};

test('reached: the beneficiary gets all of it, once', async () => {
  const m = await opened(), p = await fund(await pot(m)); await end(m, MET);
  assert.ok(await refused(tryTo(p, 'refund'), NO.notAgainst)); assert.ok(await refused(tryTo(p, 'backstop'), NO.backstopNotYet));
  await pays(p, 'release', p.beneficiary);
});
for (const [answer, name] of [[NOT_MET, 'not reached'], [UNPROVEN, 'unproven']]) test(`${name}: the sponsor gets all of it back, once`, async () => {
  const m = await opened(), p = await fund(await pot(m)); await end(m, answer);
  assert.ok(await refused(tryTo(p, 'release'), NO.notMet)); assert.ok(await refused(tryTo(p, 'backstop'), NO.backstopNotYet));
  await pays(p, 'refund', p.sponsor);
});
test('fewer than 5 people: nobody can prove, so the sponsor gets it back at proveBy and not before', async () => {
  const m = await opened(), p = await fund(await pot(m)); await m.fill([250n, 250n, 250n, 250n]); m.toClose();
  assert.ok(await refused(() => m.buildProve(), NO.tooFew)); m.w.at(m.proveBy - 1n);
  assert.ok(await refused(tryTo(p, 'refund'), NO.notFinal)); m.w.at(m.proveBy); await pays(p, 'refund', p.sponsor);
});
test('while there is no answer nothing leaves the pot, up to the last second', async () => {
  const m = await opened(), p = await fund(await pot(m)); await m.fill(YES);
  for (const t of [T0, m.closeAt - 1n, m.closeAt, m.proveBy - 1n]) {
    m.w.at(t); for (const c of ['release', 'refund']) assert.ok(await refused(tryTo(p, c), NO.notFinal), `${c} at ${t}`);
    assert.ok(await refused(tryTo(p, 'backstop'), NO.backstopNotYet));
  }
  assert.equal(p.w.holdings(), p.amount);
});
test('amounts of 1 and very large ones are paid to the unit', async () => {
  for (const amount of [1n, 2n ** 64n - 1n]) for (const answer of [MET, NOT_MET]) {
    const m = await opened(), p = await fund(await pot(m, { amount })); await end(m, answer);
    await (answer === MET ? pays(p, 'release', p.beneficiary) : pays(p, 'refund', p.sponsor));
  }
});

// ---------- funding ----------
test('a pot is funded once, also within one block', async () => {
  const m = await opened(), p = await pot(m); const a = await p.w.build({}, 'fund'), b = await p.w.build({}, 'fund');
  assert.equal(p.w.land(a), true); assert.equal(p.w.land(b), false); assert.equal(p.w.holdings(), p.amount);
  assert.ok(await refused(tryTo(p, 'fund'), NO.hadMoney));
});
test('fund: after closeAt and until the last second before proveBy, not at proveBy', async () => {
  for (const d of [-1n, 0n, 1n]) {
    const m = await opened(), p = await pot(m); await m.fill(YES); m.w.at(m.proveBy + d);
    if (d < 0n) { await fund(p); m.w.at(m.proveBy); await pays(p, 'refund', p.sponsor); }
    else { assert.ok(await refused(tryTo(p, 'fund'), /(there is already an answer, or the time to answer is over|the time to answer is over)$/)); assert.equal(p.w.holdings(), 0n); }
  }
});
test('fund is refused once there is a yes or a no, though proveBy has not come', async () => {
  for (const answer of [MET, NOT_MET]) { const m = await opened(), p = await pot(m); await end(m, answer); assert.ok(m.w.now < m.proveBy); assert.ok(await refused(tryTo(p, 'fund'), NO.answeredOrOver)); }
});
test('fund built before the answer, landing after it in the same block or at proveBy, takes no money', async () => {
  for (const how of [MET, NOT_MET, UNPROVEN]) {
    const m = await opened(), p = await pot(m); await m.fill(how === NOT_MET ? NOPE : YES); m.w.at(m.proveBy - 1n);
    const f = await p.w.build({}, 'fund'); if (how === UNPROVEN) m.w.at(m.proveBy); else await m.prove();
    assert.equal(p.w.land(f), false); assert.equal(p.w.holdings(), 0n);
  }
});
test('fund and the answer in one block, fund first: the money follows the answer', async () => {
  const m = await opened(), p = await pot(m); await m.fill(YES); m.toClose();
  ended.set(hex(m.about), MET); const a = await m.buildProve(), f = await p.w.build({}, 'fund');
  assert.equal(p.w.land(f), true); assert.equal(m.w.land(a), true); await pays(p, 'release', p.beneficiary);
});
test('a pot whose about or id is wrong, or for no round at all, takes no money', async () => {
  const m = await opened(), near = m.about.slice(); near[31] ^= 1;
  for (const o of [{ about: near }, { about: bytes32() }, { id: near, about: m.about }, { id: bytes32(), about: m.about }, { id: near, about: near }, { id: bytes32() }]) {
    const p = await pot(m, o); assert.ok(await refused(tryTo(p, 'fund'), NO.otherQuestion)); assert.equal(p.w.holdings(), 0n);
    for (const c of ['release', 'refund']) assert.ok(await refused(tryTo(p, c), /(there is no money in this pot|the answer is about another question|the answer is not final)$/));
  }
});
test('a pot on another Meter\'s round, asked here, takes no money', async () => {
  const m = await opened(), other = await opened(); assert.ok(await refused(tryTo(await pot(m, { id: other.about }), 'fund'), NO.otherQuestion));
});
test('twins: a pot that asks the twin for the original\'s question takes no money, nor the other way round, at any stage', async () => {
  const keys = { organiser: bytes32(), auditor: bytes32(), rules: bytes32() }, dates = { who: PLACES.map(() => bytes32()), closeAt: T0 + DAY, proveBy: T0 + 2n * DAY };
  const original = await (await meter(keys)).round(dates), twin = await (await meter(keys)).round(dates);
  for (const [asked, meant] of [[twin, original], [original, twin]]) {
    const p = await pot(asked, { id: meant.about }), q = await pot(asked, { id: asked.about, about: meant.about }), own = await pot(asked);
    for (const x of [p, q]) assert.ok(await refused(tryTo(x, 'fund'), NO.otherQuestion));
    await fund(own); asked.w.at(asked.proveBy);
    for (const x of [p, q]) { for (const c of ['fund', 'release', 'refund']) assert.ok(await refused(tryTo(x, c), /(the answer is about another question|there is no money in this pot|there is already an answer, or the time to answer is over|the time to answer is over|the answer is not met)$/), c); assert.equal(x.w.holdings(), 0n); }
    await pays(own, 'refund', own.sponsor);
  }
});
test('a pot for a round not opened yet waits: no money before, money once exactly that round opens', async () => {
  const m = await meter(), closeAt = T0 + DAY, proveBy = T0 + 2n * DAY;
  const id = pure.aboutOf(m.terms, 1n, pure.peopleOf(m.people.map((s) => pure.nameOf(s, 1n, m.w.self))), closeAt, proveBy, m.w.self);
  const right = await pot(m, { id, backstopAt: proveBy + 7n * DAY }), other = await pot(m, { id: pure.aboutOf(m.terms, 1n, pure.peopleOf(m.people.map((s) => pure.nameOf(s, 1n, m.w.self))), closeAt, proveBy + 1n, m.w.self), backstopAt: proveBy + 8n * DAY });
  for (const p of [right, other]) assert.ok(await refused(tryTo(p, 'fund'), NO.otherQuestion));
  await m.round({ closeAt, proveBy }); await fund(right); assert.ok(await refused(tryTo(other, 'fund'), NO.otherQuestion), 'a proveBy one second off is another round');
  await end(m, MET); await pays(right, 'release', right.beneficiary);
});

// ---------- the backstop ----------
test('backstopAt: 7 days after proveBy exactly is fine, one second less is not', async () => {
  const m = await opened(); await fund(await pot(m, { backstopAt: m.proveBy + 7n * DAY })); await fund(await pot(m, { backstopAt: m.proveBy + 7n * DAY + 1n }));
  assert.ok(await refused(async () => (await pot(m, { backstopAt: m.proveBy + 7n * DAY - 1n })).w.build({}, 'fund'), NO.backstopEarly));
});
test('backstopAt: 400 days away exactly is fine, one second more is not', async () => {
  const m = await opened(); await fund(await pot(m, { backstopAt: T0 + 400n * DAY })); await fund(await pot(m, { backstopAt: T0 + 400n * DAY - 1n }));
  assert.ok(await refused(async () => (await pot(m, { backstopAt: T0 + 400n * DAY + 1n })).w.build({}, 'fund'), NO.backstopFar));
});
for (const [answer, name] of [[MET, 'a yes nobody released'], [NOT_MET, 'a no nobody refunded'], [UNPROVEN, 'silence']]) test(`backstop after ${name}: at backstopAt, not a second before, to the sponsor`, async () => {
  const m = await opened(), p = await fund(await pot(m)); await end(m, answer);
  m.w.at(p.backstopAt - 1n); assert.ok(await refused(tryTo(p, 'backstop'), NO.backstopNotYet)); m.w.at(p.backstopAt); await pays(p, 'backstop', p.sponsor);
});
test('after backstopAt a yes still pays the beneficiary while the money is there', async () => {
  const m = await opened(), p = await fund(await pot(m)); await end(m, MET); m.w.at(p.backstopAt + DAY); await pays(p, 'release', p.beneficiary);
});
test('an empty pot pays nobody, whatever the answer', async () => {
  for (const [answer, c] of [[MET, 'release'], [NOT_MET, 'refund'], [UNPROVEN, 'refund']]) {
    const m = await opened(), p = await pot(m); await end(m, answer); assert.ok(await refused(tryTo(p, c), NO.noMoney));
    m.w.at(p.backstopAt); assert.ok(await refused(tryTo(p, 'backstop'), NO.noMoney)); assert.equal(p.w.holdings(), 0n);
  }
});

// ---------- one block ----------
test('two payments in one block: one pays, the other is refused, in either order and mix', async () => {
  for (const [answer, a, b] of [[MET, 'release', 'release'], [MET, 'release', 'backstop'], [MET, 'backstop', 'release'], [NOT_MET, 'refund', 'refund'], [NOT_MET, 'refund', 'backstop'], [UNPROVEN, 'backstop', 'refund'], [UNPROVEN, 'backstop', 'backstop']]) {
    const m = await opened(), p = await fund(await pot(m)); await end(m, answer); if ([a, b].includes('backstop')) m.w.at(p.backstopAt);
    const x = await p.w.build({}, a), y = await p.w.build({}, b);
    assert.equal(p.w.land(x), true); assert.equal(p.w.holdings(), 0n); assert.equal(p.w.land(y), false, `${a} then ${b}`); assert.equal(p.w.holdings(), 0n);
    assert.equal(moneyOf(x).sent[0].to, hex((a === 'release' ? p.beneficiary : p.sponsor).bytes));
  }
});

// ---------- more than one pot, more than one round ----------
test('two pots on one round are paid each their own amount to their own address', async () => {
  const m = await opened(), p = await fund(await pot(m, { amount: 700n })), q = await fund(await pot(m, { amount: 9n })); await end(m, MET);
  await go(p, 'release'); assert.equal(p.w.holdings(), 0n); assert.equal(q.w.holdings(), 9n); await pays(q, 'release', q.beneficiary);
});
for (const [first, second] of [[MET, NOT_MET], [NOT_MET, MET], [UNPROVEN, MET], [MET, UNPROVEN]]) test(`a pot for round 1 (answer ${first}) is settled by round 1, while round 2 runs and after its answer ${second}`, async () => {
  const m = await opened(), during = await fund(await pot(m)), after = await fund(await pot(m, { backstopAt: m.proveBy + 60n * DAY })), late = await pot(m);
  await end(m, first); await m.round(); const p2 = await fund(await pot(m));
  assert.ok(await refused(tryTo(late, 'fund'), NO.answeredOrOver), 'round 1 is over, round 2 running doesn\'t reopen it');
  const settle = async (p, answer) => { const [c, no, why] = answer === MET ? ['release', 'refund', 'notAgainst'] : ['refund', 'release', 'notMet']; assert.ok(await refused(tryTo(p, no), NO[why])); const tx = await go(p, c); assert.deepEqual(moneyOf(tx).sent.map((s) => [s.to, s.amount]), [[hex((c === 'release' ? p.beneficiary : p.sponsor).bytes), p.amount]]); assert.equal(p.w.holdings(), 0n); };
  await settle(during, first); assert.ok(await refused(tryTo(p2, 'release'), NO.notFinal)); assert.ok(await refused(tryTo(p2, 'refund'), NO.notFinal));
  await end(m, second); await settle(after, first); await settle(p2, second);
});
test('a round\'s dates at their widest still leave room for a pot', async () => {
  const m = await opened({ closeAt: T0 + 2n * HOUR, proveBy: T0 + 60n * DAY }), p = await fund(await pot(m)); await end(m, UNPROVEN); await pays(p, 'refund', p.sponsor);
});
