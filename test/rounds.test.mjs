// Deploy terms, opening, dates, names, later rounds, and who may do what.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { meter, pure, mod, refused, NO, T0, HOUR, DAY, U64, ZERO, PLACES, NONE, MET, NOT_MET, UNPROVEN, bytes32, hex, eq, neq, isEmpty, isAnswer } from './helpers.mjs';

const FIVE = [150n, 150n, 150n, 150n, 150n];

// ---------- terms ----------
const termsOf = (goal, maxEach, over = {}) => ({ rules: bytes32(), organiser: pure.roleId(bytes32()), auditor: pure.roleId(bytes32()), goal, maxEach, ...over });
const M63 = 2n ** 63n;
const good = [
  ['the pantry example', 750n, 250n], ['limit 10, 2 times + 4', 24n, 10n], ['limit 10, highest goal', 30n, 10n], ['limit 11, 2 times + 4', 26n, 11n], ['limit 11, highest goal', 33n, 11n],
  ['limit 250, 2 times + 4', 504n, 250n], ['limit 1000, 2 times + 4', 2004n, 1000n], ['the largest limit whose 2 times + 4 fits, lowest goal', U64 - 1n, M63 - 3n], ['the same limit, the largest goal', U64, M63 - 3n],
  ['the largest limit whose 3 times fits', U64, U64 / 3n], ['a very large limit, 2 times + 4', 2n * (U64 / 3n) + 4n, U64 / 3n],
];
const bad = [
  ['limit 9', 27n, 9n, 'limitLow'], ['limit 9, 2 times + 4', 22n, 9n, 'limitLow'], ['limit 4', 12n, 4n, 'limitLow'],
  ['exactly 2 times', 500n, 250n, 'goalLow'], ['2 times - 1', 499n, 250n, 'goalLow'], ['limit 10, 2 times', 20n, 10n, 'goalLow'], 
  ['limit 10, 2 times + 3', 23n, 10n, 'goalLow'], ['limit 11, 2 times + 3', 25n, 11n, 'goalLow'], ['limit 250, 2 times + 3', 503n, 250n, 'goalLow'], ['limit 250, 2 times + 1', 501n, 250n, 'goalLow'], ['limit 1000, 2 times + 3', 2003n, 1000n, 'goalLow'],
  ['a very large limit, 2 times + 3', 2n * (U64 / 3n) + 3n, U64 / 3n, 'goalLow'], ['2 times + 3 at 2^64 - 1', U64, M63 - 2n, 'goalLow'],
  ['goal 0', 0n, 250n, 'goalLow'], ['goal = limit', 250n, 250n, 'goalLow'],
  ['3 times + 1', 751n, 250n, 'goalHigh'], ['limit 10, 3 times + 1', 31n, 10n, 'goalHigh'], ['largest goal, small limit', U64, 10n, 'goalHigh'],
  ['2 times the limit is exactly 2^64 (must not wrap to 0)', 4n, M63, 'goalLow'], ['2 times the limit plus 4 is exactly 2^64', 0n, M63 - 2n, 'goalLow'], ['the same, goal 1', 1n, M63 - 2n, 'goalLow'], ['limit 2^64-1, goal 2^64-1', U64, U64, 'goalLow'], ['limit 2^63+10, goal 24 (2 times wraps to 20)', 24n, M63 + 10n, 'goalLow'],
  ['3 times + 1 near 2^64', U64, U64 / 3n - 1n, 'goalHigh'],
];
for (const [name, goal, maxEach] of good) test(`terms allowed: ${name}`, async () => {
  pure.checkTerms(termsOf(goal, maxEach));
  const m = await meter({ goal, maxEach });
  const s = m.w.state();
  assert.deepEqual([s.terms.goal, s.terms.maxEach, s.number, s.rounds.size()], [goal, maxEach, 0n, 0n]);
  eq(s.terms.organiser, pure.roleId(m.organiser)); eq(s.terms.auditor, pure.roleId(m.auditor)); eq(s.terms.rules, m.terms.rules);
});
for (const [name, goal, maxEach, why] of bad) test(`terms refused: ${name}`, async () => {
  assert.ok(await refused(async () => pure.checkTerms(termsOf(goal, maxEach)), NO[why]));
  assert.ok(await refused(() => meter({ goal, maxEach }), NO[why]));
});
test('terms refused: one key for organiser and auditor', async () => {
  const sk = bytes32(), id = pure.roleId(sk);
  assert.ok(await refused(async () => pure.checkTerms(termsOf(750n, 250n, { organiser: id, auditor: id })), NO.twoKeys));
  assert.ok(await refused(() => meter({ organiser: sk, auditor: sk }), NO.twoKeys));
});

// ---------- before the first round ----------
test('before the first round nothing works and nothing is answered', async () => {
  const m = await meter();
  m.number = 1n;
  assert.ok(await refused(() => m.build(0, 5n), NO.noRound));
  assert.ok(await refused(() => m.buildProve(), NO.noRound));
  isEmpty(await m.ask(ZERO)); isEmpty(await m.ask(bytes32()));
  assert.equal(m.w.state().number, 0n);
});

// ---------- opening ----------
test('a round opens with number, names by place, both dates, empty places and its about', async () => {
  const m = await (await meter()).round();
  const s = m.w.state();
  assert.equal(s.number, 1n); eq(s.live, m.about);
  assert.equal(s.people.size(), 8n); assert.equal(s.seals.size(), 8n);
  for (const i of PLACES) { eq(s.people.lookup(BigInt(i)), pure.nameOf(m.people[i], 1n, m.w.self)); eq(s.seals.lookup(BigInt(i)), ZERO); }
  const r = s.rounds.lookup(m.about);
  assert.deepEqual([r.number, r.closeAt, r.proveBy, r.answer], [1n, m.closeAt, m.proveBy, NONE]); eq(r.people, pure.peopleOf(m.who));
  isAnswer(await m.ask(), m, NONE);
});
test('only the organiser opens: not the auditor, a person or a stranger', async () => {
  const m = await meter();
  for (const as of [m.auditor, m.people[0], bytes32(), ZERO]) assert.ok(await refused(() => m.buildRound({ as }), NO.organiser));
  // the public key code is not the secret
  assert.ok(await refused(() => m.buildRound({ as: m.terms.organiser }), NO.organiser));
  await m.round();
});
for (const i of PLACES) test(`an empty name at place ${i} is refused`, async () => {
  const m = await meter();
  const who = m.people.map((s) => pure.nameOf(s, 1n, m.w.self)); who[i] = ZERO;
  assert.ok(await refused(() => m.buildRound({ who }), NO.emptyName));
});
test('the same name at any two places is refused, for all 28 pairs', async () => {
  const m = await meter();
  const names = m.people.map((s) => pure.nameOf(s, 1n, m.w.self));
  for (const i of PLACES) for (let j = i + 1; j < 8; j++) {
    const a = [...names]; a[j] = a[i];
    assert.ok(await refused(() => m.buildRound({ who: a }), NO.twice), `places ${i} and ${j}`);
  }
  await m.round({ who: names });
});
test('names that differ in one byte only, first or last, are two names', async () => {
  const m = await meter();
  const who = PLACES.map(() => bytes32());
  who[1] = who[0].slice(); who[1][0] ^= 1; who[3] = who[2].slice(); who[3][31] ^= 1;
  await m.round({ who });
});

// ---------- dates ----------
const D60 = 60n * DAY;
const dates = [ // [name, closeAt - now, proveBy - closeAt, refusal]
  ['one hour exactly, both windows', HOUR, HOUR], ['closeAt one second short of an hour, shortest proof window', HOUR - 1n, HOUR, 'closeSoon'], ['60 days exactly, shortest round', HOUR, D60 - HOUR], ['60 days and one second, shortest round', HOUR, D60 - HOUR + 1n, 'tooLong'],
  ['closeAt one second short of an hour', HOUR - 1n, DAY, 'closeSoon'], ['closeAt an hour and a second, proveBy an hour exactly', HOUR + 1n, HOUR],
  ['closeAt now', 0n, DAY, 'closeSoon'], ['closeAt in the past', -DAY, 2n * DAY, 'closeSoon'],
  ['proveBy one second short of an hour', DAY, HOUR - 1n, 'proveSoon'], ['proveBy an hour and a second', DAY, HOUR + 1n], ['proveBy = closeAt', DAY, 0n, 'proveSoon'], ['proveBy before closeAt', 2n * DAY, -DAY, 'proveSoon'],
  ['60 days exactly, short proof window', D60 - HOUR, HOUR], ['60 days exactly, short round', 2n * HOUR, D60 - 2n * HOUR], ['one second under 60 days', 2n * HOUR, D60 - 2n * HOUR - 1n],
  ['60 days and one second, short round', 2n * HOUR, D60 - 2n * HOUR + 1n, 'tooLong'], ['60 days and one second, short proof window', D60 - HOUR + 1n, HOUR, 'tooLong'],
  ['proveBy at the end of time', DAY, U64 - T0 - DAY, 'tooLong'],
];
for (const [name, a, b, why] of dates) test(`dates ${why ? 'refused' : 'allowed'}: ${name}`, async () => {
  const m = await meter();
  const o = { closeAt: T0 + a, proveBy: T0 + a + b };
  if (why) assert.ok(await refused(() => m.buildRound(o), NO[why]));
  else { await m.round(o); isAnswer(await m.ask(), m, NONE); }
});
test('closeAt near 2^64 is refused: an hour after it must not wrap to a small number', async () => {
  const m = await meter();
  for (const proveBy of [U64, 0n, 10n, T0 + DAY, T0 + 2n * HOUR]) {
    assert.ok(await refused(() => m.buildRound({ closeAt: U64, proveBy }), /(proveBy must be at least an hour after closeAt|a round can last 60 days at most)$/));
  }
});
test('closeAt exactly 3600 seconds away is allowed, 3599 is not ("at least 1 hour to put things in")', async () => {
  const m = await meter();
  assert.ok(await refused(() => m.buildRound({ closeAt: T0 + 3599n, proveBy: T0 + DAY }), NO.closeSoon));
  await m.round({ closeAt: T0 + 3600n, proveBy: T0 + DAY });
  isAnswer(await m.ask(), m, NONE);
});
test('the dates count from the block it lands in, not from when it was built', async () => {
  for (const [left, lands] of [[HOUR + 1n, true], [HOUR, true], [HOUR - 1n, false]]) { // seconds left when it lands
    const m = await meter();
    const a = await m.buildRound({ closeAt: T0 + 10n + left, proveBy: T0 + DAY });
    m.w.wait(10n);
    assert.equal(m.w.land(a.built), lands, `${left} seconds left`); assert.equal(m.w.state().number, lands ? 1n : 0n);
  }
});

// ---------- one round at a time ----------
test('no second round while one runs, up to the last second; at proveBy a new one opens', async () => {
  const m = await (await meter()).round();
  const first = m.about;
  for (const t of [T0, m.closeAt - 1n, m.closeAt, m.closeAt + 1n, m.proveBy - 1n]) { m.w.at(t); assert.ok(await refused(() => m.buildRound(), NO.running), `at ${t}`); }
  m.w.at(m.proveBy); await m.round();
  assert.equal(m.number, 2n); assert.equal((await m.ask(first)).answer, UNPROVEN);
});
test('after a yes or a no the next round can open at once, before proveBy', async () => {
  for (const [last, answer] of [[150n, MET], [149n, NOT_MET]]) {
    const m = await (await meter()).round();
    await m.fill([...FIVE.slice(1), last]); m.toClose(); await m.prove();
    const old = { about: m.about, proveBy: m.proveBy };
    await m.round();
    assert.equal(m.w.state().number, 2n); assert.equal(m.w.state().rounds.size(), 2n);
    isAnswer(await m.ask(old.about), m, answer, old); isAnswer(await m.ask(), m, NONE);
  }
});
test('two openings in one block: the second is refused', async () => {
  const m = await meter();
  const a = await m.buildRound(), b = await m.buildRound({ closeAt: T0 + 2n * DAY });
  assert.equal(m.w.land(a.built), true); assert.equal(m.w.land(b.built), false);
  assert.equal(m.w.state().number, 1n); assert.equal(m.w.state().rounds.size(), 1n);
});
test('a new round starts empty: places, names and count begin again', async () => {
  const m = await (await meter()).round();
  await m.fill(PLACES.map(() => 200n)); m.toClose(); await m.prove();
  const names1 = m.who;
  await m.round();
  const s = m.w.state();
  for (const i of PLACES) { eq(s.seals.lookup(BigInt(i)), ZERO); neq(s.people.lookup(BigInt(i)), names1[i]); }
  await m.fill([200n, 200n, 200n, 200n]); m.toClose();
  assert.ok(await refused(() => m.buildProve(), NO.tooFew), 'last round\'s people do not count');
  await m.w.at(m.proveBy);
  await m.round(); await m.fill(FIVE.map(() => 149n)); m.toClose(); await m.prove();
  isAnswer(await m.ask(), m, NOT_MET);
});
test('a second round can have other people, or the same ones at other places', async () => {
  const m = await (await meter()).round();
  m.w.at(m.proveBy);
  const gone = m.people[0];
  await m.round({ secrets: [...m.people.slice(1).reverse(), bytes32()] });
  assert.ok(await refused(() => m.build(7, 5n, { as: gone }), NO.notYours));
  await m.fill(FIVE); m.toClose(); await m.prove();
  isAnswer(await m.ask(), m, MET);
});
test('last round\'s names opened again: nobody can use them, since each name belongs to one round', async () => {
  const m = await (await meter()).round();
  const who = m.who; m.w.at(m.proveBy);
  await m.round({ who });
  for (const i of PLACES) assert.ok(await refused(() => m.build(i, 5n), NO.notYours));
});

// ---------- who may change, and when ----------
test('a stranger, the organiser and the auditor can\'t change any place', async () => {
  const m = await (await meter()).round();
  for (const i of PLACES) for (const as of [bytes32(), m.organiser, m.auditor, ZERO]) assert.ok(await refused(() => m.build(i, 5n, { as }), NO.notYours));
});
test('each person can change their own place and no other, for all 64 pairs', async () => {
  const m = await (await meter()).round();
  for (const i of PLACES) for (const j of PLACES) {
    if (i === j) await m.build(i, 5n); else assert.ok(await refused(() => m.build(j, 5n, { as: m.people[i] }), NO.notYours), `${i} at ${j}`);
  }
});
test('the public name is not a secret that opens the place', async () => {
  const m = await (await meter()).round();
  assert.ok(await refused(() => m.build(2, 5n, { as: m.who[2] }), NO.notYours));
});
test('there is no place 8', async () => {
  const m = await (await meter()).round();
  for (const p of [8, 9, 255]) assert.ok(await refused(() => m.build(p, 5n, { as: m.people[0], mine: m.open[0] }), NO.places));
});
test('changes stop exactly at closeAt', async () => {
  const m = await (await meter()).round();
  m.w.at(m.closeAt - 1n); await m.change(0, 5n);
  for (const t of [m.closeAt, m.closeAt + 1n, m.proveBy - 1n, m.proveBy, m.proveBy + DAY]) { m.w.at(t); assert.ok(await refused(() => m.build(0, 1n), NO.closed), `at ${t}`); }
});
test('a change built in time but landing at closeAt is refused by the chain', async () => {
  const m = await (await meter()).round();
  m.w.at(m.closeAt - 1n);
  const late = await m.build(1, 5n);
  m.w.at(m.closeAt); assert.equal(m.land(late), false); eq(m.w.state().seals.lookup(1n), ZERO);
});
test('after the answer the places stay closed, even before proveBy', async () => {
  const m = await (await meter()).round();
  await m.fill(FIVE); m.toClose(); await m.prove();
  assert.ok(await refused(() => m.build(0, 1n), NO.closed));
  assert.ok(await refused(() => m.build(6, 1n), NO.closed));
});
test('a change built in round 1 can\'t land in round 2', async () => {
  const m = await (await meter()).round();
  await m.change(0, 100n);
  const a = await m.build(0, 7n), b = await m.build(1, 7n);
  m.w.at(m.proveBy); await m.round();
  assert.equal(m.w.land(a.built), false); assert.equal(m.w.land(b.built), false);
  for (const i of PLACES) eq(m.w.state().seals.lookup(BigInt(i)), ZERO);
});

// ---------- the same secrets elsewhere ----------
test('names of one contract don\'t work in another, with the same secrets and terms', async () => {
  const keys = { organiser: bytes32(), auditor: bytes32(), rules: bytes32(), people: PLACES.map(() => bytes32()) };
  const a = await (await meter(keys)).round(), b = await meter(keys);
  assert.notEqual(a.w.address, b.w.address);
  await b.round({ who: a.who });
  for (const i of PLACES) assert.ok(await refused(() => b.build(i, 5n), NO.notYours));
});

// ---------- about ----------
test('about changes when any single term, the number, a name, the order of names or a date changes', () => {
  const terms = termsOf(750n, 250n), who = PLACES.map(() => bytes32()), close = T0 + DAY, by = T0 + 2n * DAY, self = bytes32();
  const base = () => ({ terms, n: 1n, who, close, by, self });
  const about = (o) => { const x = { ...base(), ...o }; return hex(pure.aboutOf(x.terms, x.n, pure.peopleOf(x.who), x.close, x.by, x.self)); };
  const flip = (u, i) => { const c = u.slice(); c[i] ^= 1; return c; };
  const all = [
    about({}),
    ...[0, 31].flatMap((i) => ['rules', 'organiser', 'auditor'].map((k) => about({ terms: { ...terms, [k]: flip(terms[k], i) } }))),
    about({ terms: { ...terms, organiser: terms.auditor, auditor: terms.organiser } }),
    about({ terms: { ...terms, goal: 749n } }), about({ terms: { ...terms, maxEach: 251n } }), about({ terms: { ...terms, goal: 250n, maxEach: 750n } }),
    about({ n: 2n }), about({ n: 0n }),
    ...PLACES.flatMap((k) => [0, 31].map((i) => about({ who: who.map((w, j) => (j === k ? flip(w, i) : w)) }))),
    ...PLACES.flatMap((i) => PLACES.filter((j) => j > i).map((j) => { const c = [...who]; [c[i], c[j]] = [c[j], c[i]]; return about({ who: c }); })),
    about({ close: close + 1n }), about({ by: by + 1n }), about({ close: by, by: close }),
    about({ self: flip(self, 0) }), about({ self: flip(self, 31) }), about({ self: bytes32() }),
  ];
  assert.equal(new Set(all).size, all.length);
  assert.equal(about({}), all[0], 'and it is the same for the same round');
});
test('twins: two Meters with the same terms, number, names and dates have different abouts, and neither answers for the other', async () => {
  const keys = { organiser: bytes32(), auditor: bytes32(), rules: bytes32() }, who = PLACES.map(() => bytes32()), dates = { who, closeAt: T0 + DAY, proveBy: T0 + 2n * DAY };
  const a = await (await meter(keys)).round(dates), b = await (await meter(keys)).round(dates);
  const [ra, rb] = [a, b].map((m) => m.w.state().rounds.lookup(m.w.state().live));
  assert.deepEqual(ra, rb, 'the records are the same'); assert.deepEqual(a.w.state().terms, b.w.state().terms);
  neq(a.w.state().live, b.w.state().live); eq(a.w.state().live, a.about); eq(b.w.state().live, b.about);
  const check = async (answer) => { for (const [x, y] of [[a, b], [b, a]]) { isEmpty(await x.ask(y.about)); isAnswer(await x.ask(), x, answer); } };
  await check(NONE); for (const m of [a, b]) m.w.at(m.closeAt); await check(NONE); for (const m of [a, b]) m.w.at(m.proveBy); await check(UNPROVEN);
});
test('two rounds with the same people and equal lengths have different abouts', async () => {
  const m = await (await meter()).round();
  const seen = [hex(m.about)];
  for (let i = 0; i < 3; i++) { m.w.at(m.proveBy); await m.round(); seen.push(hex(m.about)); eq(m.w.state().live, m.about); }
  assert.equal(new Set(seen).size, 4); assert.equal(m.w.state().rounds.size(), 4n); assert.equal(m.w.state().number, 4n);
});
test('the public enum has the numbers the design gives', () => assert.deepEqual([mod.Answer.none, mod.Answer.met, mod.Answer.notMet, mod.Answer.unproven], [0, 1, 2, 3]));
