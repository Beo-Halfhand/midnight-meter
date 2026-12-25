// The case logic and the journal, without a network.  node --test story.test.mjs
import test from 'node:test'; import assert from 'node:assert/strict'; import { appendFileSync, mkdtempSync, readFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { CASES, EDGE, FUND, GOAL, H, LATE, MAX, next } from './story.mjs'; import { Journal } from './journal.mjs';
const T = 1_000_000, t = { closeAt: T + H + 900, proveBy: T + 2 * H + 900 }, at = (answer, state, k, now, plan = 'reached') => next(CASES[plan], { answer, state }, k, t, now);
// what the contracts accept at that moment, from DESIGN.md. The runner may never try anything else
const legal = (a, f, now) => ({ fund: f.state === 0 && f.answer === 0 && now < t.closeAt, change: now < t.closeAt, prove: f.answer === 0 && now >= t.closeAt && now < t.proveBy, release: f.state === 1 && f.answer === 1, refund: f.state === 1 && (f.answer === 2 || (f.answer === 0 && now >= t.proveBy)) }[a.do] ?? true);
test('whatever the chain shows, whenever: the next step is one the contracts accept, and money never waits without a date', () => {
  let n = 0; for (const plan in CASES) for (const answer of [0, 1, 2]) for (const state of [0, 1, 2, 3]) for (const k of [undefined, 0, 3]) for (let now = T; now < T + 4 * H; now += 37) { const f = { answer, state }, a = next(CASES[plan], f, k, t, now); assert(legal(a, f, now), JSON.stringify({ plan, f, a, now })); if (state === 1) assert(a.do !== 'done' && a.do !== 'stuck'); if (a.do === 'wait') assert(a.until > now && a.until <= t.proveBy + EDGE); if (state >= 2) assert.equal(a.do, 'done'); n++; }
  assert(n > 40000); });
test('the three stories, step by step', () => {
  assert.equal(at(0, 0, 0, T).do, 'fund'); assert.deepEqual(at(0, 1, 2, T), { do: 'change', k: 2 }); assert.deepEqual(at(0, 1, undefined, T), { do: 'wait', until: t.closeAt + EDGE }); assert.equal(at(0, 1, undefined, t.closeAt + EDGE).do, 'prove'); assert.equal(at(1, 1, undefined, t.closeAt + 99).do, 'release'); assert.equal(at(2, 1, undefined, t.closeAt + 99, 'missed').do, 'refund');
  assert.deepEqual(at(0, 1, undefined, T, 'silent'), { do: 'wait', until: t.proveBy + EDGE }); assert.equal(at(0, 1, undefined, t.proveBy + EDGE, 'silent').do, 'refund'); });
test('a machine that was off too long still gets the money out', () => { assert.equal(at(0, 1, 3, t.proveBy + 9 * H).do, 'refund'); assert.equal(at(1, 1, 3, t.proveBy + 9 * H).do, 'release'); assert.equal(at(0, 0, 0, t.closeAt - FUND + 1).do, 'stuck'); });
test('the plans add up to what they say, and nobody goes over the limit or below 0', () => {
  const end = (n) => { const a = Array(8).fill(0); for (const [p, by, out] of CASES[n].changes) { a[p] += out ? -by : by; assert(a[p] >= 0 && a[p] <= MAX); } return a; }, sum = (a) => a.reduce((x, y) => x + y, 0), some = (a) => a.filter(Boolean).length;
  assert.deepEqual([sum(end('reached')), some(end('reached'))], [GOAL + 1, 5]); assert.deepEqual([sum(end('missed')), some(end('missed'))], [GOAL - 1, 5]); assert.equal(sum(end('silent')), 350); });
test('the journal: a send stays open until its end is written, over restarts and a torn last line', () => {
  const f = join(mkdtempSync(join(tmpdir(), 'j-')), 'j.jsonl'); let j = new Journal(f); j.add({ is: 'sending', step: 'fund', case: 'reached', id: 'a' }); j = new Journal(f); assert.deepEqual(j.open().map((x) => x.id), ['a']); assert.equal(j.tries('fund', 'reached'), 1);
  appendFileSync(f, '{"is":"land'); j = new Journal(f); assert.equal(j.open().length, 1); j.add({ is: 'landed', ok: true, step: 'fund', case: 'reached', id: 'a' }); j = new Journal(f); assert.equal(j.open().length, 0); assert(j.landed('fund', 'reached')); assert.equal(readFileSync(f, 'utf8').split('\n').filter(Boolean).length, 2); });
