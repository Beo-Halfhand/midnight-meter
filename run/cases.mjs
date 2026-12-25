// Every ending of the design, on Midnight's ledger library, with proofs made by the local proof server. No network, no wallet, tNIGHT that
// only this local ledger knows. The library does not check a contract call's proof: only a real node refuses a forged one.
import { Chain, share, times, NATIVE } from './ledger.mjs'; import { sortNames } from '../lib/client.mjs'; import { randomBytes } from 'node:crypto';
const b32 = () => new Uint8Array(randomBytes(32)), hex = (u) => Buffer.from(u).toString('hex'), H = 3600, DAY = 86400, say = (...x) => console.log(...x), Z = { nonce: new Uint8Array(32), amount: 0n };
const ch = new Chain(), P = (await import('../managed/meter-keys/contract/index.js')).pureCircuits, T0 = ch.now, AMOUNT = 50_000_000n; let bad = 0;
const W = { secret: ({ privateState: p }) => [p, p.sk], mine: ({ privateState: p }) => [p, p.at ?? Z], step: ({ privateState: p }) => [p, p.step], fresh: ({ privateState: p }) => [p, p.nonce], openings: ({ privateState: p }) => [p, p.all] };
const check = (what, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) bad++; say(ok ? 'ok  ' : 'BAD ', what, ok ? '' : `got ${JSON.stringify(got)}`); };
const go = async (a, who, c, args = [], o = {}, base) => { let t; try { t = await ch.build(a, who, c, args, o); } catch (e) { return String(e?.message ?? e).replace('failed assert: ', ''); } const r = ch.land(t.tx, base); return r.ok ? 'landed' : `ledger: ${r.why.slice(0, 70)}`; };
async function meter(name) {
  const org = { sk: b32() }, aud = { sk: b32() }, ppl = Array.from({ length: 8 }, () => ({ sk: b32() })), terms = { rules: b32(), organiser: P.roleId(org.sk), auditor: P.roleId(aud.sk), goal: 750n, maxEach: 250n };
  const m = await ch.deploy('meter-keys', W, terms); return { name, org, aud, ppl, terms, m, n: 0n };
}
// sorted names: a place says nothing about a person. d.ppl[i].place is where person i sits this round
const seat = (d) => { const nm = d.ppl.map((p) => P.nameOf(p.sk, d.n, d.m.self)); d.who = sortNames(nm); d.ppl.forEach((p, i) => { p.place = d.who.indexOf(nm[i]); }); };
const open = async (d, closeAt, proveBy) => { d.n++; seat(d); for (const p of d.ppl) p.at = undefined; d.about = P.aboutOf(d.terms, d.n, P.peopleOf(d.who), BigInt(closeAt), BigInt(proveBy), d.m.self); return go(d.m.address, d.org, 'openRound', [d.who, BigInt(closeAt), BigInt(proveBy)]); };
const changeTx = async (d, i, by, out = false) => { const p = d.ppl[i], nonce = b32(), t = await ch.build(d.m.address, { ...p, nonce, step: [out, by] }, 'change', [BigInt(p.place)]); return { t, done: () => { p.at = { nonce, amount: (p.at?.amount ?? 0n) + (out ? -by : by) }; } }; };
const change = async (d, i, by, out) => { let x; try { x = await changeTx(d, i, by, out); } catch (e) { return String(e.message).replace('failed assert: ', ''); } const r = ch.land(x.t.tx); if (r.ok) x.done(); return r.ok ? 'landed' : r.why; };
const prove = (d) => go(d.m.address, { ...d.aud, all: byPlace(d) }, 'prove');
const byPlace = (d) => d.who.map((_, k) => d.ppl.find((p) => p.place === k).at ?? Z);
const pot = async (d, backstopAt) => { const x = { to: { bytes: b32() }, back: { bytes: b32() } }; x.p = await ch.deploy('payout-keys', {}, { bytes: d.m.self }, d.about, d.about, AMOUNT, x.to, x.back, BigInt(backstopAt)); return x; };
const fund = (x) => go(x.p.address, {}, 'fund', [], { coin: ch.testNight(AMOUNT) }), out = (to) => ({ out: { value: AMOUNT, owner: hex(to.bytes), type: NATIVE } });
const holds = (x) => [...ch.state.index(x.p.address).balance].reduce((s, [, v]) => s + v, 0n).toString(), got = (to) => [...ch.state.utxo.filter(hex(to.bytes))].reduce((s, u) => s + u.value, 0n).toString();
const A = await meter('met'), B = await meter('notMet'), C = await meter('few'); say('deploy meter', A.m.size);
const c1 = T0 + 2 * H, p1 = c1 + H, back = p1 + 7 * DAY;
for (const d of [A, B, C]) { check(`${d.name}: open`, await open(d, c1, p1), 'landed'); d.x = await pot(d, back); check(`${d.name}: fund`, await fund(d.x), 'landed'); }
check('a second round while one is running', await open(A, c1 + H, p1 + H), 'a round is running'); A.n = 1n; A.about = ch.ledger(A.m.address).live; seat(A);
const inBlock = async (what, d, list) => { const xs = await Promise.all(list.map(([i, by, o]) => changeTx(d, i, by, o))), base = ch.state, r = xs.map((x) => ch.land(x.t.tx, base)); r.forEach((q, i) => q.ok && xs[i].done()); check(what, r.map((q) => (q.ok ? 'landed' : q.why)), list.map(() => 'landed')); return xs; };
{ // a surprise of an earlier contract: calls that meet in one block on lists that were empty a moment ago
  const xs = await inBlock('eight first changes, proven on one state, in one block', A, [[0, 100n], [1, 100n], [2, 100n], [3, 100n], [4, 250n], [5, 1n], [6, 5n], [7, 0n]]); say('     one change', share(xs[0].t.tx));
  await inBlock('eight more in one block, some of them taking out', A, [[0, 100n], [1, 50n], [2, 100n, true], [3, 50n], [4, 250n, true], [5, 1n, true], [6, 245n], [7, 1n]]); }
{ const p = A.ppl[0], two = [await changeTx(A, 0, 1n), await changeTx(A, 0, 1n)], base = ch.state, r = two.map((x) => ch.land(x.t.tx, base).ok); check('one person twice in one block: only the first counts', r, [true, false]); two[0].done(); check('     and has it once', p.at.amount.toString(), '201'); check('     take that one out again', await change(A, 0, 1n, true), 'landed'); }
// A: 200 + 150 + 0 + 150 + 0 + 0 + 250 + 1 = 751, four of them zero or not: 0,1,3,6,7 have something in = exactly 5
for (const [i, by] of [[0, 249n], [1, 249n], [2, 249n], [3, 1n], [4, 1n]]) check(`notMet: change ${i}`, await change(B, i, by), 'landed');   // 749
for (const i of [0, 1, 2, 3]) check(`few: change ${i}`, await change(C, i, 250n), 'landed');
check('few: a fifth puts 7 in', await change(C, 4, 7n), 'landed'); check('few: and takes the 7 out again', await change(C, 4, 7n, true), 'landed');   // 1,000 in, but only 4 people
check('prove before the round has closed', await prove(A), 'the round is still open'); check('release before there is an answer', await go(A.x.p.address, {}, 'release', [], out(A.x.to)), 'the answer is not final');
ch.now = c1 - 1; check('a change in the last second', await change(A, 7, 0n), 'landed'); ch.now = c1; check('a change one second later', await change(A, 7, 1n), 'the round has closed');
{ const t = [await ch.build(A.m.address, { ...A.aud, all: byPlace(A) }, 'prove'), await ch.build(A.m.address, { ...A.aud, all: byPlace(A) }, 'prove')], base = ch.state; check('two proofs in one block: one lands', t.map((x) => ch.land(x.tx, base).ok), [true, false]); say('     one proof', share(t[0].tx)); }
check('751 in, goal 750', ch.ledger(A.m.address).rounds.lookup(A.about).answer, 1); check('notMet: prove', await prove(B), 'landed'); check('749 in, goal 750', ch.ledger(B.m.address).rounds.lookup(B.about).answer, 2);
check('few: no answer with 4 people', await prove(C), 'fewer than 5 people have something in: no answer');
check('met: refund', await go(A.x.p.address, {}, 'refund', [], out(A.x.back)), 'the answer is not against paying'); check('pay somebody else', (await go(A.x.p.address, {}, 'release', [], out(A.x.back))).slice(0, 33), 'ledger: claimed_unshielded_spends');
{ const t = [await ch.build(A.x.p.address, {}, 'release', [], out(A.x.to)), await ch.build(A.x.p.address, {}, 'release', [], out(A.x.to))], base = ch.state; check('met: two releases in one block: one lands', t.map((x) => ch.land(x.tx, base).ok), [true, false]); say('     one release', share(t[0].tx)); }
check('met: a third release', await go(A.x.p.address, {}, 'release', [], out(A.x.to)), 'there is no money in this pot'); check('notMet: release', await go(B.x.p.address, {}, 'release', [], out(B.x.to)), 'the answer is not met'); check('notMet: refund', await go(B.x.p.address, {}, 'refund', [], out(B.x.back)), 'landed');
check('the next round opens as soon as there is an answer', await open(A, c1 + 2 * H, c1 + 3 * H), 'landed');
ch.now = p1 - 1; check('few: refund one second early', await go(C.x.p.address, {}, 'refund', [], out(C.x.back)), 'the answer is not final'); ch.now = p1; check('few: prove too late', await prove(C), 'too late to prove'); check('few: refund, nobody pressed anything', await go(C.x.p.address, {}, 'refund', [], out(C.x.back)), 'landed');
check('few: the next round opens after silence', await open(C, p1 + 2 * H, p1 + 3 * H), 'landed');
{ const y = await pot(C, p1 + 3 * H + 7 * DAY); check('nobody collects: fund', await fund(y), 'landed'); for (const i of [0, 1, 2, 3, 4]) await change(C, i, 200n); ch.now = p1 + 2 * H; check('nobody collects: prove', await prove(C), 'landed'); ch.now = p1 + 3 * H + 7 * DAY; check('nobody collects: backstop', await go(y.p.address, {}, 'backstop', [], out(y.back)), 'landed'); C.y = y; }
const pots = [A.x, B.x, C.x, C.y]; check('every pot is empty', pots.map(holds), ['0', '0', '0', '0']); check('beneficiaries got', pots.map((x) => got(x.to)), ['50000000', '0', '0', '0']); check('sponsors got', pots.map((x) => got(x.back)), ['0', '50000000', '50000000', '50000000']);
const by = {}; for (const [k, t] of times) (by[k.split('/')[1]] ??= []).push(t); say('proof ms, median (count):', Object.entries(by).map(([k, v]) => `${k} ${v.sort((a, b) => a - b)[v.length >> 1]} (${v.length})`).join(' · '));
say(bad ? `${bad} BAD` : 'all as designed'); process.exitCode = bad ? 1 : 0;
