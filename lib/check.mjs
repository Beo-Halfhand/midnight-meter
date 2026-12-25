// Before you rely on a Meter, or put money on one of its rounds: is it exactly the published code, can nobody change it, and is it about
// what you agreed on? It checks code and numbers. It can't see who holds a key, whether 8 names are 8 people, what the rules text says,
// or what a network upgrade does later. Reads only. It takes contract states as the chain gives them (ledger-v9 ContractState).
import { readFileSync, readdirSync } from 'node:fs'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
import { ContractState as RtState, createCircuitContext, createConstructorContext } from '@midnight-ntwrk/compact-runtime'; import { ContractOperation } from '@midnightntwrk/ledger-v9'; import { plain, sortNames } from './client.mjs'; export { plain };
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) { console.log('This is a library and has checked nothing. Use: ./round.sh check <round.json>'); process.exit(2); }
const hex = (u) => Buffer.from(u).toString('hex'), name = (x) => (typeof x === 'string' ? x : Buffer.from(x).toString()), load = (b) => import(pathToFileURL(path.resolve(b, 'contract/index.js')).href), rt = (s) => RtState.deserialize(s.serialize()).data;
/** The tNIGHT a contract holds. Other tokens don't count: anybody can make one and call it money. */
export const nightIn = (state) => [...state.balance].reduce((s, [t, v]) => (t.tag === 'unshielded' && /^0{64}$/.test(t.raw) ? s + v : s), 0n);
const KNOWN = ['terms', 'who', 'number', 'closeAt', 'proveBy', 'amount', 'beneficiary', 'sponsor', 'backstopAt'];
/** Problems with one contract's code and control, against a build folder compiled with keys. [] = none. A circuit's entry can
 * hold a second key in an older format, and `.verifierKey` shows only one, so the whole entry is compared. */
export function codeProblems(what, state, build) {
  const want = new Map(readdirSync(path.join(build, 'keys')).filter((f) => f.endsWith('.verifier')).map((f) => { const o = new ContractOperation(); o.verifierKey = new Uint8Array(readFileSync(path.join(build, 'keys', f))); return [f.slice(0, -9), o]; })), out = [], have = state.operations().map(name);
  for (const n of have) if (!want.has(n)) out.push(`${what} has a circuit that isn't in the published code: "${plain(n).slice(0, 100)}"`);
  for (const [n, k] of want) { if (!have.includes(n)) out.push(`${what} lacks the circuit ${n}`); else { const o = state.operation(n); if (hex(o.verifierKey ?? new Uint8Array()) !== hex(k.verifierKey)) out.push(`${what}: the circuit ${n} is other code`); else if (hex(o.serialize()) !== hex(k.serialize())) out.push(`${what}: the circuit ${n} carries something besides the published key`); } }
  const m = state.maintenanceAuthority; if (m.committee.length !== 0 || m.threshold < 1) out.push(`${what} can be changed later: ${m.committee.length} maintenance key(s), ${m.threshold} needed`);
  return out;
}
/** Problems that only mean "too late": the contracts are in order, but the pot takes no money any more. */
export const LATE = ['the pot has had its money', 'there is already an answer', 'the round has closed: the auditor may already know the answer'];
const bytes = (h) => new Uint8Array(Buffer.from(h, 'hex')), reason = (e) => plain(e?.message ?? e).replace('failed assert: ', '').slice(0, 300), none = () => { throw new Error('not needed'); }, NOBODY = { secret: none, mine: none, step: none, fresh: none, openings: none };
/** Everything on a contract's ledger, with the type of every field, as text. */
const whole = (data) => JSON.stringify(data.state.encode(), (_, v) => (v instanceof Uint8Array ? hex(v) : v instanceof Map ? [...v] : typeof v === 'bigint' ? String(v) : v));
/** The chain takes any first state, also the right numbers in a shape that the circuits can't read, or with something added. The readers used
 * below see values only. So the published constructor `C` is run here with what you agreed on, and the first state must be exactly what it
 * makes. `now`: the state the chain shows, while nothing can have changed it yet. */
async function bornRight(what, C, first, now, ...args) {
  try { const own = whole((await C.initialState(createConstructorContext({}, '00'.repeat(32)), ...args)).currentContractState.data); return whole(rt(first)) !== own ? [`${what} was not deployed the way the published constructor does it`] : now && whole(rt(now)) !== own ? [`${what} is not as it was made`] : []; } catch (e) { return [`${what}: ${reason(e)}`]; } }
/** The code of a contract and of its deployment, and whether that deployment is its own. An address is a hash of the whole deployment, the first
 * state included, so it can't be another contract's. While this says anything, nothing else may be read: another contract's ledger can't be read as ours. */
const origin = (what, state, deploy, address, build) => { const now = codeProblems(what, state, build); return now.length ? now : [...(deploy.address !== address ? [`this deployment belongs to ${deploy.address}, not to ${what} ${address}`] : []), ...codeProblems(`${what}, when it was deployed,`, deploy.initialState, build)]; };
const needed = (o) => { for (const [k, v] of Object.entries(o)) if (v === undefined || v === null) throw new Error(`${k} is missing`); };
/**
 * The Meter and its latest round. For a person: run it right after the round opens, before the first change.
 * @param {object} o  meter: ContractState · deploy: the deploy action out of the deploy transaction (ledger-v9 ContractDeploy) · address: hex, where
 *   you read the Meter · build: folder with keys · agreed: { terms, who?, number?, closeAt?, proveBy? } as YOU know them · fresh: true right after
 *   opening: then no place may hold an amount yet
 */
export async function checkMeter({ meter, deploy, address, build, agreed, fresh = false }) {
  needed({ meter, deploy, address, build, agreed, 'agreed.terms': agreed?.terms }); address = address.toLowerCase();
  for (const k of Object.keys(agreed)) if (!KNOWN.includes(k)) throw new Error(`agreed.${k}: unknown name`); if (agreed.who !== undefined && agreed.who.length !== 8) throw new Error('agreed.who must hold exactly 8 names');
  const out = origin('Meter', meter, deploy, address, build); if (out.length) return out;
  const M = await load(build), P = M.pureCircuits, m = M.ledger(rt(meter)), f = M.ledger(rt(deploy.initialState)), self = bytes(address), same = (w, a, b) => { if (b !== undefined && a !== b) out.push(`${w}: ${a}, agreed ${b}`); };
  if (f.number !== 0n || !f.rounds.isEmpty() || !f.people.isEmpty() || !f.seals.isEmpty() || f.live.some((b) => b)) out.push('something was already written when it was deployed');
  for (const k of ['rules', 'organiser', 'auditor']) same(k, hex(m.terms[k]), hex(agreed.terms[k])); same('the goal', m.terms.goal, agreed.terms.goal); same('the limit per person', m.terms.maxEach, agreed.terms.maxEach);
  try { P.checkTerms(m.terms); } catch (e) { out.push(reason(e)); }
  if (!out.length) out.push(...await bornRight('Meter', new M.Contract(NOBODY), deploy.initialState, m.number === 0n && meter, agreed.terms));
  if (m.number === 0n) { if (!m.rounds.isEmpty() || !m.people.isEmpty() || !m.seals.isEmpty()) out.push('no round was opened, yet something is written there'); if (agreed.who) out.push('no round has been opened'); return out; }
  if (!m.rounds.member(m.live)) return [...out, 'the latest round has no record'];
  const r = m.rounds.lookup(m.live), who = Array.from({ length: 8 }, (_, i) => (m.people.member(BigInt(i)) ? m.people.lookup(BigInt(i)) : new Uint8Array(32)));
  if (m.people.size() !== 8n || m.seals.size() !== 8n) out.push('there are not exactly 8 places'); if (hex(P.peopleOf(who)) !== hex(r.people)) out.push("the names at the places aren't the ones in the round's record");
  if (hex(P.aboutOf(m.terms, r.number, r.people, r.closeAt, r.proveBy, self)) !== hex(m.live) || r.number !== m.number) out.push("the round's record is not right");
  if (hex(sortNames(who).reduce((a, x) => Buffer.concat([a, x]), Buffer.alloc(0))) !== hex(Buffer.concat(who))) out.push('the names are not sorted: a place could give a person away over the rounds');
  for (const k of ['who', 'number', 'closeAt', 'proveBy']) if (agreed[k] === undefined) out.push(`not compared, because you didn't say what you agreed on: ${k}`);
  same('the round', r.number, agreed.number); same('closeAt', r.closeAt, agreed.closeAt); same('proveBy', r.proveBy, agreed.proveBy); if (agreed.who) who.forEach((x, i) => same(`the name at place ${i}`, hex(x), hex(agreed.who[i])));
  if (fresh) for (const [p, s] of m.seals) if (s.some((b) => b)) out.push(`place ${p} already holds an amount`);
  return out;
}
/** Before money goes into a pot that waits for a Meter round: the Meter, the round, and the pot. Let the funding transaction expire before closeAt too.
 * Last of all the pot's own `fund` is tried out here, on what the chain shows: what it refuses, the chain refuses too.
 * @param {object} o  pot, meter: ContractState · potDeploy, deploy: the deploy actions of the pot and of the Meter · potAddress, meterAddress: hex, where
 *   you read them · builds: { payout, meter } folders with keys · now: the chain's time in seconds · agreed: { terms, who, number, closeAt, proveBy,
 *   amount, beneficiary, sponsor, backstopAt } as YOU know them
 * @returns {Promise<string[]>} problems; empty = go ahead */
export async function checkBeforeFunding({ pot, meter, deploy, meterAddress, builds, agreed, now, potDeploy, potAddress }) {
  needed({ pot, meter, deploy, meterAddress, builds, agreed, now, potDeploy, potAddress }); for (const k of ['terms', 'who', 'number', 'closeAt', 'proveBy', 'amount', 'beneficiary', 'sponsor', 'backstopAt']) if (agreed[k] === undefined) throw new Error(`agreed.${k} is missing`);
  meterAddress = meterAddress.toLowerCase(); potAddress = potAddress.toLowerCase(); now = BigInt(now);
  const out = origin('the pot', pot, potDeploy, potAddress, builds.payout), code = origin('Meter', meter, deploy, meterAddress, builds.meter); out.push(...code); if (out.length) return out;
  out.push(...await checkMeter({ meter, deploy, address: meterAddress, build: builds.meter, agreed }));
  const M = await load(builds.meter), Y = await load(builds.payout), p = Y.ledger(rt(pot)), P = M.pureCircuits, q = P.aboutOf(agreed.terms, agreed.number, P.peopleOf(agreed.who), agreed.closeAt, agreed.proveBy, bytes(meterAddress)), about = hex(q), m = M.ledger(rt(meter)), same = (w, a, b) => { if (a !== b) out.push(`${w}: ${a}, agreed ${b}`); };
  same('the pot asks the contract at', hex(p.judge.bytes), meterAddress); same('the question in the pot', hex(p.about), about); same('the round the pot asks for', hex(p.caseId), about);
  same('the amount', p.amount, agreed.amount); same('the beneficiary', hex(p.beneficiary.bytes), hex(agreed.beneficiary.bytes)); same('the sponsor', hex(p.sponsor.bytes), hex(agreed.sponsor.bytes)); same('backstopAt', p.backstopAt, agreed.backstopAt);
  if (Y.ledger(rt(potDeploy.initialState)).state !== 0) out.push('the pot was deployed as if it had already had its money');
  if (p.state === 1 && nightIn(pot) !== p.amount) out.push(`the pot says the money is in, but it holds ${nightIn(pot)} of ${p.amount}`);
  try { Y.pureCircuits.checkSetup(p.amount, p.about, p.beneficiary, p.sponsor); } catch (e) { out.push(reason(e)); }
  if (p.backstopAt < agreed.proveBy + 604800n) out.push('the way back opens less than 7 days after the last possible answer, so this pot takes no money'); if (p.backstopAt > now + 34560000n - 300n) out.push('the way back is more than 400 days away, or within 5 minutes of that, so this pot takes no money now');   // 5 minutes: `now` can be ahead of the chain's own clock
  if (!out.length) out.push(...await bornRight('the pot', new Y.Contract({}), potDeploy.initialState, p.state === 0 && pot, { bytes: bytes(meterAddress) }, q, q, agreed.amount, agreed.beneficiary, agreed.sponsor, agreed.backstopAt));
  const late = [p.state !== 0, m.rounds.member(m.live) && m.rounds.lookup(m.live).answer !== 0, now >= agreed.closeAt]; late.forEach((x, k) => { if (x) out.push(LATE[k]); });
  if (!out.length) try {
    const at = (x, what) => (x === meterAddress ? what : undefined), crossContract = { stateProvider: { getContractState: async (_b, x) => at(x, RtState.deserialize(meter.serialize())) }, moduleProvider: { resolve: (x) => at(x, async () => M) } };
    await new Y.Contract({}).impureCircuits.fund(createCircuitContext({ circuitId: 'fund', contractAddress: potAddress, coinPublicKeyOrZswapState: '00'.repeat(32), contractState: rt(pot), privateState: {}, time: Number(now), parentBlockHash: '00'.repeat(32), crossContract }));
  } catch (e) { out.push(`the pot itself refuses the money: ${reason(e)}`); }
  return out;
}
