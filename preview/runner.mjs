// The run itself. Started by run.mjs, which first makes sure that no other runner is at work.
import { createHash } from 'node:crypto'; import { loadavg } from 'node:os'; 
import { openWallet, balancesLine, fmtDust, nightCoins, nightOf, registeredCount, ROOT, DUST_UNIT } from './wallet.mjs'; import { LABEL, SANDBOX } from './net.mjs';
import { BUILDS, chainNow, closeChain, contractAt, deployOf, facts, fault, hex, jump, latest, look, mods, seen, sender, sleep, unhex, wipeProof } from './chain.mjs';
import { ANSWER, CASES, DAY, FUND, GOAL, H, LATE, MAX, POT, next } from './story.mjs'; import { Journal } from './journal.mjs'; import { codeOf, opening, sealed, seats, secretOf, winner } from './people.mjs'; import { checkBeforeFunding, checkMeter } from './lib/check.mjs'; import { handOver, plain } from './lib/client.mjs';
if (process.env.LIVE !== '1') throw new Error('this sends transactions: set LIVE=1');
const POTS = 10_000_000n;   // 10 tNIGHT in each pot
const J = new Journal(`${ROOT}state/journal.jsonl`), log = (m) => void (beat = process.uptime()) || console.log(`[${new Date().toISOString().slice(11, 19)}Z] ${plain(m)}`), P = mods.meter.pureCircuits, names = Object.keys(CASES);
const trouble = (n, why) => { if (J.landed('fund', n)) return new Error(`${n}: ${why}, but its money is in, so it is not given up`); J.add({ is: 'parked', case: n, why }); log(`${n}: PARKED, the other cases go on: ${why}`); return Object.assign(new Error(why), { parked: true }); }, parked = (n) => J.lines.some((l) => l.is === 'parked' && l.case === n);   // only before money went in
const stop = (why) => { J.add({ is: 'STOP', why }); log(`STOPPED: ${why}. Pots that hold tNIGHT keep it until somebody calls refund or release by hand`); throw Object.assign(new Error(why), { final: true }); };
const code = (text, who) => new Uint8Array(createHash('sha256').update(text).update(secretOf(who)).digest());   // the text plus a random part
const big = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' ? unhex(v) : BigInt(v)]));
let w = null, S = null; const open = async () => { if (!w) { w = await openWallet((m) => console.log(plain(m))); S = await sender(w, J, log); } return S; }, close = async () => { if (w) { const x = w; w = S = null; await x.close(); } };

async function settle() {   // what became of everything that was sent and not written off yet
  for (const o of J.open()) { const { now, tx: s } = await look(o.id);
    if (s) { J.add({ is: 'landed', ok: s.status === 'SUCCESS', step: o.step, case: o.case, id: o.id, ...s }); log(`${o.case} · ${o.step}: ${s.status} in block ${s.block} · fee ${fmtDust(s.fee ?? 0)} DUST · ${s.bytes} bytes`); if (o.step.startsWith('forged')) stop(`THE NODE TOOK A FORGED PROOF (${o.step}, ${s.status}, block ${s.block})`); }
    else if (now > o.dies + 120) { await sleep(SANDBOX ? 3000 : 15000); const again = await look(o.id); if (again.tx || again.now <= o.dies + 120) return false; J.add({ is: 'gone', step: o.step, case: o.case, id: o.id }); log(`${o.case} · ${o.step}: never landed, and can't any more`); }
    else return false; }
  return true; }
const pair = (n) => ({ m: J.deployed('deploy Meter', n), r: J.deployed('openRound', n), p: J.deployed('deploy Payout', n) });
const agreedOf = ({ m, r, p }) => ({ terms: big(m.terms), who: r.who.map(unhex), number: 1n, closeAt: BigInt(r.closeAt), proveBy: BigInt(r.proveBy), ...(p && { amount: BigInt(p.amount), beneficiary: { bytes: unhex(p.winner) }, sponsor: { bytes: unhex(p.sponsor) }, backstopAt: BigInt(p.backstopAt) }) });
async function checkRound(n) {   // the Meter alone, before a pot is made for it
  const x = pair(n), meter = await contractAt(x.m.address), deploy = await deployOf(x.m.id, x.m.address); if (!meter) throw new Error(`${n}: the indexer doesn't show the Meter yet`);
  const a = { meter, deploy, address: x.m.address, build: BUILDS.meter, agreed: agreedOf({ m: x.m, r: x.r }), fresh: true }, bad = await checkMeter(a); if (hex(deploy.initialState.serialize()) !== x.m.state) bad.push('Meter is not as it was made');
  if ((await checkMeter({ ...a, agreed: { ...a.agreed, proveBy: a.agreed.proveBy + 1n } })).length !== bad.length + 1) bad.push('the checker did not notice a wrong date'); return bad; }   // it has to be able to say no
async function check(n) {
  const x = pair(n), pot = await contractAt(x.p.address), meter = await contractAt(x.m.address), deploy = await deployOf(x.m.id, x.m.address); if (!pot || !meter) throw new Error(`${n}: the indexer doesn't show both contracts yet`);
  const a = { pot, meter, deploy, potDeploy: await deployOf(x.p.id, x.p.address), potAddress: x.p.address, meterAddress: x.m.address, builds: BUILDS, agreed: agreedOf(x), now: latest((await chainNow()).now) }, bad = await checkBeforeFunding(a);
  if (hex(pot.serialize()) !== x.p.state) bad.push('the pot is not as it was made');
  if ((await checkBeforeFunding({ ...a, agreed: { ...a.agreed, amount: a.agreed.amount + 1n } })).length !== bad.length + 1) bad.push('the checker did not notice a wrong amount');
  return bad; }
const TRIES = 3, OUT = ['release', 'refund'], NEED = { 'deploy Meter': 8, 'deploy Payout': 7, openRound: 12 };
// A case that has to wait for something (DUST, a quieter machine, a pause after a failure) steps aside, so the others are served
const aside = {}, toldAt = {}, setAside = (n, s) => { aside[n] = Date.now() + (SANDBOX ? Math.min(s, 10) : s) * 1000; }, isAside = (n) => (aside[n] ?? 0) > Date.now(), notNow = (n, why) => { setAside(n, 30); if ((toldAt[n + why.slice(0, 12)] ??= 0) < Date.now() - 300000) { toldAt[n + why.slice(0, 12)] = Date.now(); log(`${n}: ${why}: waiting, the others go on`); } return Object.assign(new Error(why), { later: true }); };
/** How often a step was tried. What the node refused can't land any more, so trying again costs nothing: refusals don't count, or a node that
 * refuses for a few minutes would cost the whole run. For ever for a change or a proof, which have a date anyway; the
 * first 12 for the rest, about an hour with the pauses in between. */
const tried = (step, n) => { const no = J.lines.filter((l) => l.is === 'refused' && l.step === step && l.case === n).length; return J.tries(step, n) - (/^(change \d+|prove)$/.test(step) ? no : Math.min(no, 12)); };
async function ready(step, n, slack = Infinity) {
  const tries = tried(step, n); if (tries >= TRIES && !OUT.includes(step)) { if (step.startsWith('forged')) stop(`${step}: ${TRIES} tries and no clear answer from the node`); throw trouble(n, `${step}: ${TRIES} tries and it isn't done`); }
  if (loadavg()[1] >= 60 && slack > 1200) throw notNow(n, `this machine is busy (load ${loadavg()[1].toFixed(0)})`);
  const s = await open(), need = BigInt(Math.round((NEED[step] ?? 2) * 1000)) * (DUST_UNIT / 1000n);
const has = await s.dust(); if (has < need && slack > 600) { if (SANDBOX) jump(60); throw notNow(n, `${step} wants ${fmtDust(need)} DUST to be safe, there is ${fmtDust(has)}`); } return s; }
async function deployMeter(n) {
  const s = await ready('deploy Meter', n), terms = { rules: hex(code(`Meter 0.1, first run, case "${n}"`, `${n}.salt`)), organiser: hex(codeOf(`${n}.organiser`)), auditor: hex(codeOf(`${n}.auditor`)), goal: GOAL, maxEach: MAX };
  const d = await s.deploy('meter', [big(terms)]); log(`${n} · deploy Meter at ${d.address}`); await s.send({ step: 'deploy Meter', case: n, address: d.address, state: d.state, terms }, d.unproven, d.sources); }
async function openRound(n) {   // 15 minutes on top of the hour: a transaction may take 10 minutes to land
  const s = await ready('openRound', n), { now } = await chainNow(true), { m } = pair(n), { who } = seats(n, m.address), closeAt = now + H + 900, proveBy = closeAt + H + 60;
  const c = await s.call('meter', m.address, 'openRound', [who, BigInt(closeAt), BigInt(proveBy)], { sk: secretOf(`${n}.organiser`) }); log(`${n} · openRound, closes ${new Date(closeAt * 1000).toISOString().slice(11, 19)}Z`); await s.send({ step: 'openRound', case: n, who: who.map(hex), closeAt, proveBy }, c.unproven, c.sources); }
async function deployPayout(n) {
  const x = pair(n), a = agreedOf(x), about = P.aboutOf(a.terms, 1n, P.peopleOf(a.who), a.closeAt, a.proveBy, unhex(x.m.address)); if (latest((await chainNow()).now) >= x.r.closeAt - FUND) throw trouble(n, 'the round closed before its pot was ready');
  const s = await ready('deploy Payout', n), o = { amount: String(POTS), winner: winner(n), sponsor: String(w.ks.getAddress()), backstopAt: x.r.proveBy + 7 * DAY + H };
  const d = await s.deploy('payout', [{ bytes: unhex(x.m.address) }, about, about, POTS, { bytes: unhex(o.winner) }, { bytes: unhex(o.sponsor) }, BigInt(o.backstopAt)]); log(`${n} · deploy Payout at ${d.address}`); await s.send({ step: 'deploy Payout', case: n, address: d.address, state: d.state, ...o }, d.unproven, d.sources); }
/** The node's word for "this proof is wrong": code 115, in its log "failed to verify proof: Invalid proof". Any
 * other refusal proves nothing about proofs. */
const PROOF_NO = /Custom error: 115\b/;
/** FORGED before any money: a change by a stranger, and an honest change with its proof wiped. LAST: a made-up "reached" on the round that
 * missed its goal, by a stranger with made-up numbers, as soon as the round has closed and before any honest answer. */
const FORGED = ['forged change by a stranger', 'forged by wiping a proof'], LAST = 'forged answer by a stranger', refusedOk = (s) => J.lines.some((l) => l.is === 'forged, refused' && l.step === s);
async function forge(step, n = first()) {
  const x = pair(n); if (step !== LAST && latest((await chainNow()).now) >= x.r.closeAt - LATE) throw trouble(n, 'the forgeries took until the round had closed');
  const s = await ready(step, n), soft = SANDBOX && process.env.FORGE_HONEST === (step === LAST ? 'last' : '1'), stranger = step !== FORGED[1] && !soft, { place } = seats(n, x.m.address), no = 1000 + J.lines.length, made = { nonce: code(`made up ${no}`, `${n}.salt`), amount: BigInt(MAX) };
  const c = step === LAST ? await s.call('meter', x.m.address, 'prove', [], stranger ? { sk: secretOf(`${n}.stranger`), all: Array(8).fill(made) } : { sk: secretOf(`${n}.auditor`), all: handedOver(n, x, (await chainNow()).now) }, stranger)
    : await s.call('meter', x.m.address, 'change', [BigInt(place[0])], { sk: secretOf(stranger ? `${n}.stranger` : `${n}.p0`), step: [false, made.amount], nonce: made.nonce }, stranger);
  const r = await s.send({ step, case: n }, c.unproven, c.sources, stranger || soft ? undefined : wipeProof);   // soft: rehearsal of the worst case, the node takes it
  if (r.took) { J.add({ is: 'STOP', taken: step, id: r.id, why: `THE NODE TOOK A FORGED PROOF (${step})` }); log(`${step}: THE NODE TOOK IT INTO ITS QUEUE. Everything stops`); if (fault('after taken')) process.exit(98); if (fault('blind after taken')) throw new Error('the indexer fails, on order'); for (let k = 0; k < 24; k++) { if (await seen(r.id)) break; await sleep(5000); } const t = await seen(r.id); stop(`THE NODE TOOK A FORGED PROOF (${step}). On the chain: ${t ? `${t.status} in block ${t.block}` : 'not seen after 2 minutes'}`); }
  if (r.took === false) { if (!PROOF_NO.test(r.why)) log(`${step}: refused, but for another reason, so it proves nothing: ${r.why}`); else { J.add({ is: 'forged, refused', step, why: r.why, id: r.id }); log(`${step}: refused by the node, as it should be: ${r.why}`); } } }
const first = () => names.find((n) => pair(n).m && pair(n).r && !parked(n));
/** Each person's own opening, given to the auditor once the round has closed, by place. */
const handedOver = (n, x, now) => { const { place } = seats(n, x.m.address), out = Array(8); place.forEach((at, i) => { out[at] = handOver(sealed(J, n, i, x.m.address, at), { now, closeAt: x.r.closeAt }); }); return out; };
/** The next change nobody made yet. One that failed three times is given up, and so is taking out what never went in: the money has its date anyway. */
const nextChange = (n) => { const has = Array(8).fill(0), list = CASES[n].changes; list.forEach(([p, by, out], i) => { if (J.landed(`change ${i + 1}`, n)) has[p] += out ? -by : by; }); const k = list.findIndex(([p, by, out], i) => !J.landed(`change ${i + 1}`, n) && tried(`change ${i + 1}`, n) < TRIES && !(out && by > has[p])); return k < 0 ? undefined : k; };
const stepOf = (a) => (a.do === 'change' ? `change ${a.k + 1}` : a.do);
async function act(n, a, f, t, now) {
  const slack = ({ fund: t.closeAt, change: t.closeAt, prove: t.proveBy }[a.do] ?? Infinity) - now, x = pair(n), step = stepOf(a);
  if (a.do === 'fund') { if (n === 'missed' && fault('oversleep')) { jump(H + 900); await sleep(8000); return; } const bad = await check(n); if (bad.length) throw trouble(n, `the checker says no: ${bad.join(' | ')}`); log(`${n} · checker: nothing wrong with this pair, and it notices a wrong amount`); }
  if (a.do === 'prove' && n === 'missed' && !refusedOk(LAST) && tried(LAST, n) < TRIES && now < x.r.proveBy - 1800) return forge(LAST, n);
  const s = await ready(step, n, slack); let c, more = {}, said = '';
  if (a.do === 'change') { const [i, by, out = false] = CASES[n].changes[a.k], { place } = seats(n, x.m.address), at = sealed(J, n, i, x.m.address, place[i]), no = 1 + J.lines.length, to = opening(n, i, x.m.address, place[i], no, at.amount + BigInt(out ? -by : by)); more = { n: no }; said = ` by a person at place ${place[i]}`;
    c = await s.call('meter', x.m.address, 'change', [BigInt(place[i])], { sk: secretOf(`${n}.p${i}`), at, step: [out, BigInt(by)], nonce: to.nonce }); }
  else if (a.do === 'prove') try { c = await s.call('meter', x.m.address, 'prove', [], { sk: secretOf(`${n}.auditor`), all: handedOver(n, x, now) }); } catch (e) { if (/fewer than 5 people have something in/.test(String(e?.message))) J.add({ is: 'no answer', step, case: n, why: 'fewer than 5 people have something in' }); throw e; }
  else c = await s.call('payout', x.p.address, a.do, []);
  log(`${n} · ${step}${said} (answer ${ANSWER[f.answer]}, pot ${POT[f.state]})`); await s.send({ step, case: n, ...more, contracts: c.calls.length }, c.unproven, c.sources, undefined, a.do === 'fund' ? t.closeAt : Infinity); }
/** How often the contract itself said, on a closed round, that there is no answer to give. Nothing can change that any more, so after three times the auditor stops asking and the dates free the money. */
const hopeless = (n) => J.lines.filter((l) => l.is === 'no answer' && l.case === n).length;
const served = {}; let turn = 0, unsettled = 0, k0 = 0;
async function wait(until) {
  await close(); let { now } = await chainNow(); log(`nothing to do until ${new Date(until * 1000).toISOString().slice(11, 19)}Z (${Math.ceil((until - now) / 60)} min)`);
  if (SANDBOX && until - now > 20) jump(until - now);
  for (let k = 1; now < until; k++) { await sleep(Math.min(30000, Math.max(3000, (until - now) * 1000))); now = (await chainNow()).now; beat = process.uptime(); if (k % 20 === 0) log(`still waiting, ${Math.ceil((until - now) / 60)} min to go`); } }

const look1 = async (n, x) => { try { if (fault(`blind ${n}`, true)) throw new Error(`${n} can't be read, on order`); return await facts(x.m.address, x.p.address); } catch (e) { served[n] = ++turn; setAside(n, 60); throw e; } };
/** The checker's word on a fresh round. A "no" is looked at again a minute later: the indexer may have been a block behind. */
async function sound(n) { try { return await soundNow(n); } catch (e) { if (!e.later) setAside(n, 60); throw e; } }   // one that can't be read steps aside, so the others are built meanwhile
async function soundNow(n) { const bad = await checkRound(n); if (!bad.length) return bad; log(`${n} · checker: ${bad.join(' | ')}. Looking again in a minute`); await sleep(SANDBOX ? 5000 : 60000); return checkRound(n); }
/** One step. true = everything is done. */
async function step() {
  if (!(await settle())) { if (SANDBOX && ++unsettled > 8) { jump(300); unsettled = 0; } await sleep(4000); return false; } unsettled = 0;
  if (!J.landed('register for DUST', 'wallet') && !names.some((n) => J.deployed('deploy Meter', n))) { const s = await open(), st = await w.latest(), total = nightOf(st); if (total < POTS * 3n) { if (k0++ % 20 === 0) log(`the wallet holds ${balancesLine(st)}: waiting for tNIGHT from the faucet`); await sleep(30000); return false; }
    if (registeredCount(st) < nightCoins(st).length) { if (tried('register for DUST', 'wallet') >= TRIES) stop('registering for DUST failed 3 times'); log(`registering for DUST: ${balancesLine(st)}`); await s.register(); if (J.lines.at(-1)?.is === 'refused') { log(`refused by the node: ${J.lines.at(-1).why}. Trying again later`); await sleep(SANDBOX ? 2000 : 1000 * Math.min(300, 60 * J.tries('register for DUST', 'wallet'))); } return false; } }
  // three tries in a row within seconds would be one try: after a failure or a refusal this case steps aside for a while
  const spaced = async (n, what, f, again = () => true) => { const was = J.lines.length; try { await f(n); } catch (e) { if (!e.later) setAside(n, pause(n, what)); throw e; } if (again() && J.lines.slice(was).some((l) => l.is === 'refused')) setAside(n, pause(n, what)); };
  const { now } = await chainNow(), later = []; let soon = false; const done = [], pause = (n, s) => Math.min(300, 60 * Math.max(1, J.tries(s, n)));   // money on its way out is never given up, only tried more slowly
  // whoever has waited longest goes first, so no trouble in one case, of whatever kind, can keep the others from their money
  const built = names.filter((n) => pair(n).m && pair(n).r && pair(n).p).sort((a, b) => (served[a] ?? 0) - (served[b] ?? 0)), mayPay = FORGED.every(refusedOk);
  if (mayPay) for (const n of built) { if (isAside(n)) { soon = true; continue; } const x = pair(n), f = await look1(n, x), plan = { auditor: CASES[n].auditor && tried('prove', n) < TRIES && hopeless(n) < TRIES }, a = next(plan, f, nextChange(n), x.r, POT[f.state] === 'waiting' ? latest(now) : now);   // an auditor who failed three times counts as somebody who never shows up: the dates then free the money
    if (POT[f.state] === 'waiting' && parked(n)) continue;
    if (a.do === 'wait') later.push(a.until); else if (a.do === 'stuck') { served[n] = ++turn; setAside(n, 60); throw trouble(n, a.why); } else if (a.do !== 'done') { const was = J.lines.length; served[n] = ++turn; try { if (fault(`always ${n} ${stepOf(a)}`, true)) throw new Error(`${n} · ${stepOf(a)} fails, on order`); await act(n, a, f, x.r, now); } catch (e) { if (!e.later) setAside(n, pause(n, stepOf(a))); throw e; } if (J.lines.slice(was).some((l) => l.is === 'refused')) setAside(n, pause(n, stepOf(a))); return false; }
    else done.push(n); }
  for (const n of names) { if (parked(n)) continue; if (isAside(n)) { soon = true; continue; } const x = pair(n); if (!x.m || !x.r) { await spaced(n, x.m ? 'openRound' : 'deploy Meter', x.m ? openRound : deployMeter); return false; }
    if (!mayPay) { const bad = await sound(n); if (bad.length) stop(`the checker says no: ${bad.join(' | ')}`); log('the first Meter is on the chain, nobody can change it, and the checker finds nothing wrong'); for (const s of FORGED) if (!refusedOk(s)) { await spaced(n, s, () => forge(s), () => !refusedOk(s)); return false; } }
    if (!x.p) { const bad = await sound(n); if (bad.length) throw trouble(n, `the checker says no: ${bad.join(' | ')}`); await spaced(n, 'deploy Payout', deployPayout); return false; } }
  if (soon) { const still = SANDBOX && loadavg()[1] < 60; if (still) jump(60); await sleep(still ? 1500 : 5000); return false; }   // on a busy machine the rehearsal's clock stands still, or its rounds close by themselves
  if (built.some((n) => !parked(n)) && !mayPay) return false;
  if (later.length) { await wait(Math.min(...later)); return false; }
  for (const n of names) if (J.landed('fund', n) && !done.includes(n)) throw new Error(`${n}: its money is in, and the chain doesn't show it going out yet`);
  if (!mayPay) stop('no forged proof was tested, so no money went in and nothing is proven');
  return true; }

// Something that never answers must not hold the money: 30 minutes without a step or a line of its own (the wallet's sync lines don't count), and the process ends. go.sh starts it again
let beat = process.uptime(); const alive = setInterval(() => { if (process.uptime() - beat > 1800) { console.log('nothing has moved for 30 minutes: ending this process'); process.exit(1); } }, 30000);
let fails = 0, exit = 1; log(`${LABEL} · ${J.lines.length} journal lines`);
try {
  const halt = () => { const l = J.lines.find((x) => x.is === 'STOP' || (x.is === 'landed' && x.step.startsWith('forged'))); if (l) throw Object.assign(new Error(`stopped before: ${l.why ?? `${l.step} landed`}`), { final: true }); };
  for (;;) { beat = process.uptime(); halt(); try { if (await step()) break; fails = 0; } catch (e) { if (e.final) throw e; if (e.parked || e.later) { await sleep(1000); continue; } log(`${++fails}. trouble: ${String(e?.message ?? e).slice(0, 400)}`); if (fails % 10 === 0) throw e; /* start afresh: go.sh calls again */ await close().catch(() => {}); await sleep(SANDBOX ? 4000 : 30000); } }
  for (const f of J.lines.filter((l) => l.is === 'forged, refused')) if (await seen(f.id)) stop('A FORGED ANSWER IS ON THE CHAIN AFTER ALL');
  const p = names.filter(parked); if (!J.lines.some((l) => l.is === 'DONE')) J.add({ is: 'DONE' }); log(p.length ? `DONE, BUT NOT ALL THREE: ${p.join(', ')} parked, no money in it` : 'ALL THREE POTS ARE DONE'); log(balancesLine(await (await open()).wallet.latest())); exit = 0;
} catch (e) { log(String(e?.message ?? e)); exit = e.final ? 3 : 1; } finally { await close().catch(() => {}); await closeChain(); }
process.exit(exit);
