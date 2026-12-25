// helpers.mjs: what the blind tests share. Written from DESIGN.md and INTERFACE.md only.
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeWorld, loadBuild, bytes32, hex, refused, moneyOf, NATIVE } from './sim.mjs';

export { makeWorld, loadBuild, bytes32, hex, refused, moneyOf, NATIVE };

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** The Meter under test: METER_BUILD (a changed build, keys not needed) or the real one. Only money.test.mjs needs keys. */
export const METER = process.env.METER_BUILD ? path.resolve(process.env.METER_BUILD) : path.join(ROOT, 'managed/meter-keys');
export const PAYOUT = path.join(ROOT, 'managed/payout-keys');
export const mod = await loadBuild(METER);
export const pure = mod.pureCircuits;

export const T0 = 1_900_000_000n;
export const HOUR = 3600n, DAY = 86_400n;
export const NONE = 0, MET = 1, NOT_MET = 2, UNPROVEN = 3;
export const ZERO = new Uint8Array(32);
export const U64 = 2n ** 64n - 1n;
export const PLACES = [0, 1, 2, 3, 4, 5, 6, 7];

/** The whole refusal and nothing else, so one message can't pass for a longer one that contains it. */
const says = (text) => new RegExp(`(^|: )${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
export const NO = {
  organiser: says('only the organiser'),
  running: says('a round is running'),
  closeSoon: says('closeAt must be at least an hour away'),
  proveSoon: says('proveBy must be at least an hour after closeAt'),
  tooLong: says('a round can last 60 days at most'),
  emptyName: says('a name is empty'),
  twice: says('a name is there twice'),
  noRound: says('no round has been opened'),
  places: says('there are 8 places, 0 to 7'),
  closed: says('the round has closed'),
  notYours: says('not your place in this round'),
  nothingSealed: says('nothing is sealed here yet'),
  notSealed: says('that is not what is sealed here'),
  tooMuchOut: says("you can't take out more than you have in"),
  sameSeal: says('take new random bytes for every change'),
  overLimit: says('that is over the limit per person'),
  auditor: says('only the auditor'),
  answered: says('this round has its answer'),
  stillOpen: says('the round is still open'),
  tooLate: says('too late to prove'),
  opening: says('an opening is not what is sealed at its place'),
  tooFew: says('fewer than 5 people have something in: no answer'),
  twoKeys: says('organiser and auditor must be two keys'),
  limitLow: says('the limit per person must be at least 10'),
  goalLow: says('the goal must be at least 2 times the limit per person, plus 4'),
  goalHigh: says('the goal must be at most 3 times the limit per person'),
  // Payout
  hadMoney: says('this pot has had its money'),
  otherQuestion: says('the answer is about another question'),
  answeredOrOver: says('there is already an answer, or the time to answer is over'),
  over: says('the time to answer is over'),
  backstopEarly: says('backstopAt must be at least 7 days after the last possible answer'),
  backstopFar: says('backstopAt is more than 400 days away'),
  notFinal: says('the answer is not final'),
  notMet: says('the answer is not met'),
  notAgainst: says('the answer is not against paying'),
  noMoney: says('there is no money in this pot'),
  backstopNotYet: says('backstopAt has not come yet'),
};

/** Each witness answers from the caller's private state and counts how often it was asked. A witness a caller has no
 *  value for is an error of its own, which no refusal regex above matches. */
const ask = (name) => ({ privateState: p }) => {
  if (p.asked) p.asked[name] = (p.asked[name] ?? 0) + 1;
  if (p[name] === undefined) throw new Error(`the test gave no value for the witness ${name}`);
  return [p, typeof p[name] === 'function' ? p[name]() : p[name]];
};
export const witnesses = Object.fromEntries(['secret', 'mine', 'step', 'fresh', 'openings'].map((n) => [n, ask(n)]));

export const eq = (a, b, msg) => assert.equal(hex(a), hex(b), msg);
export const neq = (a, b, msg) => assert.notEqual(hex(a), hex(b), msg);
export const emptyOpening = () => ({ nonce: bytes32(), amount: 0n });

/** A repeatable random source (mulberry32), so a failing sequence can be run again from its seed. */
export function seeded(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)) };
}

/** One deployed Meter with an organiser, an auditor and 8 people who keep their own openings. */
export async function meter({ goal = 750n, maxEach = 250n, rules = bytes32(), time = T0, address, organiser = bytes32(), auditor = bytes32(), people = PLACES.map(() => bytes32()), terms: over = {} } = {}) {
  const terms = { rules, organiser: pure.roleId(organiser), auditor: pure.roleId(auditor), goal, maxEach, ...over };
  const w = await makeWorld({ build: METER, witnesses, args: [terms], time, ...(address ? { address } : {}) });
  const m = {
    w, terms, organiser, auditor, people,
    number: 0n, closeAt: 0n, proveBy: 0n, who: [], about: ZERO,
    open: PLACES.map(emptyOpening),
    name: (secret, n = m.number) => pure.nameOf(secret, n, w.self),
    /** Build (don't land) an openRound. */
    buildRound({ as = organiser, secrets = m.people, who, number = w.state().number + 1n, closeAt = w.now + DAY, proveBy = closeAt + DAY } = {}) {
      who ??= secrets.map((s) => pure.nameOf(s, number, w.self));
      const plan = { who, closeAt, proveBy, number, secrets };
      return w.build({ secret: as }, 'openRound', who, closeAt, proveBy).then((built) => ({ built, plan }));
    },
    /** Open the next round and start the 8 people's books afresh. */
    async round(o) {
      const { built, plan } = await m.buildRound(o);
      assert.ok(w.land(built), w.lastLandError);
      Object.assign(m, { number: plan.number, closeAt: plan.closeAt, proveBy: plan.proveBy, who: plan.who, people: plan.secrets, open: PLACES.map(emptyOpening) });
      m.about = pure.aboutOf(terms, m.number, pure.peopleOf(m.who), m.closeAt, m.proveBy, w.self);
      return m;
    },
    /** Build (don't land) a change of `by` (negative takes out) at a place. `o` replaces what the person's client would say. */
    async build(place, by, { as = m.people[place], mine = m.open[place], step = [by < 0n, by < 0n ? -by : by], fresh = bytes32(), asked } = {}) {
      const built = await w.build({ secret: as, mine, step, fresh, asked }, 'change', BigInt(place));
      return { built, place, next: { nonce: fresh, amount: mine.amount + (step[0] ? -step[1] : step[1]) } };
    },
    /** Land a change; the person's book follows only when the chain took it. */
    land(c) { const ok = w.land(c.built); if (ok) m.open[c.place] = c.next; return ok; },
    async change(place, by, o) {
      const c = await m.build(place, by, o);
      assert.ok(m.land(c), `the chain refused a change that was built: ${w.lastLandError}`);
      return c;
    },
    /** One amount per place; undefined = no change at all at that place. */
    async fill(amounts) { for (const [i, a] of amounts.entries()) if (a !== undefined) await m.change(i, a); return m; },
    toClose() { w.at(m.closeAt); return m; },
    buildProve({ as = auditor, openings = m.open, asked } = {}) { return w.build({ secret: as, openings, asked }, 'prove'); },
    async prove(o) { const b = await m.buildProve(o); assert.ok(w.land(b), w.lastLandError); return b; },
    async ask(id = m.about) { return (await w.call({}, 'outcome', id)).result; },
    sum: () => m.open.reduce((s, o) => s + o.amount, 0n),
    /** A second chain that stands exactly where this one stands: same contract, address, people, state, clock and books.
     *  What happens on one doesn't reach the other. It saves opening and filling a round again for every test. */
    async fork() {
      const f = await meter({ goal, maxEach, rules, organiser, auditor, people: m.people, terms: over, time: w.now, address: w.address });
      f.w._sim.setState(w._sim.getState());
      const { number, closeAt, proveBy, who, about } = m;
      return Object.assign(f, { number, closeAt, proveBy, who, about, open: [...m.open] });
    },
  };
  return m;
}

const kept = new Map();
/** A Meter with its first round open and these amounts in (undefined = no change at that place). The first of each kind is
 *  opened and filled for real; later ones are forks of it. */
export async function start({ goal = 750n, maxEach = 250n } = {}, amounts = []) {
  const key = `${goal} ${maxEach} ${amounts.map(String)}`;
  if (!kept.has(key)) kept.set(key, amounts.length ? await (await start({ goal, maxEach })).fill(amounts) : await (await meter({ goal, maxEach })).round());
  return kept.get(key).fork();
}

export const isEmpty = (v) => {
  eq(v.about, ZERO, 'about is empty'); assert.equal(v.answer, NONE); eq(v.who, ZERO, 'who is empty');
  assert.equal(v.final, false); assert.equal(v.endsBy, 0n);
};
export const isAnswer = (v, m, answer, { about = m.about, proveBy = m.proveBy } = {}) => {
  eq(v.about, about, 'about is the id asked for'); eq(v.who, ZERO, 'who is always empty'); assert.equal(v.answer, answer, `answer ${v.answer}, expected ${answer}`);
  assert.equal(v.final, answer !== NONE); assert.equal(v.endsBy, proveBy, 'endsBy is proveBy');
};

export const address = () => ({ bytes: bytes32() });
/** A pot (Payout) on a Meter's round. */
export async function pot(m, { id = m.about, about = id, amount = 5_000n, beneficiary = address(), sponsor = address(), backstopAt = m.proveBy + 7n * DAY } = {}) {
  const w = await makeWorld({ build: PAYOUT, witnesses: {}, args: [{ bytes: m.w.self }, id, about, amount, beneficiary, sponsor, backstopAt], calls: [m.w] });
  return { w, amount, beneficiary, sponsor, backstopAt, id, about };
}
