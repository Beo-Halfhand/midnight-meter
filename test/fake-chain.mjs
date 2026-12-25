// A stand-in for the node and the indexer, so that ../round.sh check can be tried as a whole program on contracts that lie and on files that
// lie. The states and the deploy transactions are real ones from Midnight's ledger library. Nothing here is proven or sent;
// openRound runs here, on the first state, the way the node would run it.
import assert from 'node:assert/strict'; import { createServer } from 'node:http'; import { spawn } from 'node:child_process'; import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'; import { createHash, randomBytes } from 'node:crypto'; import { tmpdir } from 'node:os'; import path from 'node:path';
import { ContractState as RtState, createCircuitContext } from '@midnight-ntwrk/compact-runtime'; import { Chain, L } from '../run/ledger.mjs'; import { sortNames } from '../lib/client.mjs';
export { L }; export const hex = (u) => Buffer.from(u).toString('hex'), b32 = () => new Uint8Array(randomBytes(32)), HERE = new URL('../', import.meta.url).pathname, MIN = 60, DAY = 86400;
for (const f of ['preview/node_modules/.done', 'preview/managed/payout/keys/fund.verifier']) if (!existsSync(HERE + f)) throw new Error('run ./all.sh once first: this test needs the packages and builds in preview/');
for (const f of ['check', 'client']) if (readFileSync(`${HERE}lib/${f}.mjs`, 'utf8') !== readFileSync(`${HERE}preview/lib/${f}.mjs`, 'utf8')) throw new Error(`preview/lib/${f}.mjs is an older copy of lib/${f}.mjs: copy it, or run ./all.sh`);
const no0 = () => { throw new Error('not needed here'); }, W = { secret: ({ privateState: p }) => [p, p.sk], mine: no0, step: no0, fresh: no0, openings: no0 }, load = (b) => import(`${HERE}managed/${b}/contract/index.js`), I = await load('meter-keys'), Y = await load('payout-keys');
export const PARAMS = hex(L.LedgerParameters.initialParameters().serialize()), BLOCK1 = '0x' + '11'.repeat(32);
export const ledgerOf = (b, cs) => (b === 'payout' ? Y : I).ledger(RtState.deserialize(cs.serialize()).data), P = I.pureCircuits;
const no = async () => { throw new Error('a deployment has nothing to prove'); }, NOTHING = { check: no, prove: no, lookupKey: no };
// a deployer runs their own copy of the constructor, without its rules. The chain never runs it
I.Contract.prototype._checkTerms_0 = Y.Contract.prototype._checkSetup_0 = () => [];
/** Changes single fields of a contract's ledger, by their place in it: what a deployer can write into a first state, constructor or not. */
export function edit(cs, fields) { const s = L.ContractState.deserialize(cs.serialize()), arr = s.data.state.asArray(); let next = L.StateValue.newArray(); arr.forEach((v, i) => { const x = fields[i]; next = next.arrayPush(x === undefined ? v : typeof x === 'number' ? L.StateValue.newCell({ value: [new Uint8Array(x ? [x] : [])], alignment: [{ tag: 'atom', value: { tag: 'bytes', length: 1 } }] }) : x); }); s.data = new L.ChargedState(next); return s; }
/** What openRound leaves on the ledger, worked out here. The chain runs the same steps. */
export async function opened(cs, address, sk, now, args) { const rt = RtState.deserialize(cs.serialize()), cc = createCircuitContext({ circuitId: 'openRound', contractAddress: address, coinPublicKeyOrZswapState: '00'.repeat(32), contractState: rt.data, privateState: { sk }, time: now, parentBlockHash: '00'.repeat(32) });
  rt.data = (await new I.Contract(W).impureCircuits.openRound(cc, ...args)).context.callContext.currentQueryContext.state; return L.ContractState.deserialize(rt.serialize()); }
/** A round file as ../round.sh writes it, with both contracts and their deployments on the stand-in. `meter` and `pot` change a contract before it is deployed. */
export async function world({ words = 'Cans for the pantry', terms: t = {}, args = {}, close = 120 * MIN, meter = (s) => s, pot = (s) => s, swap = (l) => l } = {}) {
  const now = Math.floor(Date.now() / 1000), ch = new Chain(now), salt = b32(), at = new Map(), txs = new Map(), sk = b32();
  const terms = { rules: new Uint8Array(createHash('sha256').update(words).update(salt).digest()), organiser: P.roleId(sk), auditor: P.roleId(b32()), goal: 750n, maxEach: 250n, ...t }; terms.auditor ??= terms.organiser;   // auditor: null means the organiser is also the auditor
  // not proven: a deploy holds no proof. land() runs the ledger's own checks on it
  const put = async (build, w, change, ...a) => { const d0 = await ch.deployWith([], build, w, ...a), cs = change(L.ContractState.deserialize(ch.state.index(d0.address).serialize())), d = new L.ContractDeploy(cs), tx = (await L.Transaction.fromParts('undeployed', undefined, undefined, L.Intent.new(new Date(now * 1000 + 3600e3)).addDeploy(d)).prove(NOTHING, L.CostModel.initialCostModel())).bind();
    if (!ch.state.index(d.address)) { const r = ch.land(tx); if (!r.ok) throw new Error(`the ledger refuses this deployment: ${r.why}`); } const id = String(tx.identifiers().at(-1)); txs.set(id, hex(tx.serialize())); at.set(d.address, ch.state.index(d.address)); return { address: d.address, id, state: cs }; };
  const m = await put('meter-keys', W, meter, terms), self = new Uint8Array(Buffer.from(m.address, 'hex')), who = swap(sortNames(Array.from({ length: 8 }, () => P.nameOf(b32(), 1n, self)))), closeAt = BigInt(now + close), proveBy = closeAt + 7200n;
  // the chain takes no round that closes within the hour, so a round that is nearly over was opened earlier
  const early = Math.min(now, now + close - 7200); at.set(m.address, await opened(m.state, m.address, sk, early, [who, closeAt, proveBy])); m.open = at.get(m.address);
  const q = P.aboutOf(terms, 1n, P.peopleOf(who), closeAt, proveBy, self), a = { judge: { bytes: self }, id: q, about: q, amount: 10_000_000n, winner: b32(), sponsor: b32(), backstopAt: proveBy + 7n * BigInt(DAY) + 60n, ...args };
  const p = await put('payout-keys', {}, pot, { bytes: new Uint8Array(a.judge.bytes) }, a.id, a.about, a.amount, { bytes: a.winner }, { bytes: a.sponsor }, a.backstopAt);
  const file = { network: 'undeployed', text: words, salt: hex(salt), chain: BLOCK1, terms: Object.fromEntries(Object.entries(terms).map(([k, x]) => [k, typeof x === 'bigint' ? Number(x) : hex(x)])), number: 1, amount: String(a.amount), winner: hex(a.winner), sponsor: hex(a.sponsor), meter: m.address, meterTx: m.id, closeAt: Number(closeAt), proveBy: Number(proveBy), backstopAt: Number(a.backstopAt), who: who.map(hex), pot: p.address, potTx: p.id };
  return { file, at, txs, now, m, p, say: {} }; }
/** Runs preview/check-round.mjs on a file against that world. slow: the reader looks away for a moment, like `| less`. raw: the file as text. */
export async function check(w, file = w.file, { slow = false, raw } = {}) {
  const srv = createServer((q, r) => { let b = ''; q.on('data', (x) => (b += x)); q.on('end', () => { const { query = '', variables = {}, method, id } = JSON.parse(b); const end = (o) => { r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(o)); };
    if (method) return end(w.say.node ?? { jsonrpc: '2.0', id, result: method === 'chain_getBlockHash' ? BLOCK1 : null }); if (w.say.indexer) return end(w.say.indexer);
    const time = (w.time ?? Math.floor(Date.now() / 1000)) * 1000, tx = /identifier:\\?"([0-9a-f]+)/.exec(query)?.[1], cs = variables.address && (w.later && ++w.looks > 2 ? w.later : w.at).get(variables.address);   // later: what the chain shows from the third look at a contract on
    end({ data: { block: { __typename: 'Block', height: 5, hash: BLOCK1, timestamp: time, protocolVersion: 2001000, ledgerParameters: PARAMS }, contract: cs ? { __typename: 'Contract', state: hex(cs.serialize()) } : null, transactions: tx ? (w.txs.has(tx) ? [{ raw: w.txs.get(tx) }] : []) : [] } }); }); });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); const f = path.join(mkdtempSync(path.join(tmpdir(), 'meter-check-')), 'round.json'); writeFileSync(f, raw ?? JSON.stringify(file));
  // slow: the program writes into a pipe that nobody reads for a while
  const node = ['node', '--import', `${HERE}test/stand-in/wire.mjs`, `${HERE}preview/check-round.mjs`, f], c = spawn('/bin/sh', ['-c', slow ? '{ "$@"; echo "exit $?" >&2; } | { sleep 4; cat; }' : '"$@"; echo "exit $?" >&2', 'sh', ...node], { env: { ...process.env, SANDBOX: '1', FAKE_CHAIN: String(srv.address().port) }, stdio: ['ignore', 'pipe', 'pipe'] }); let out = '', err = ''; c.stderr.on('data', (x) => (err += x)); c.stdout.on('data', (x) => (out += x));
  await new Promise((ok) => c.on('close', ok)); srv.close(); srv.closeAllConnections(); const code = Number(/exit (\d+)\s*$/.exec(err)?.[1] ?? 99); return { code, out, err, last: out.trim().split('\n').at(-1) }; }
export const ESC = '\u001b[2J\u001b[8m\n\nYES, as far as a computer can see'; const ANSWER = /^(NO: |TOO LATE|NOT YET|COULD NOT CHECK|If you are)/;
// a line that starts with YES at any usual width of a window
export const yes = (out) => [70, 80, 90, 100, 120, 200].some((n) => out.split('\n').some((l) => (l.match(new RegExp(`.{1,${n}}`, 'gu')) ?? []).some((x) => x.trimStart().startsWith('YES'))));
export const refused = (r, what = /./) => { assert.notEqual(r.code, 0, r.out); assert(!yes(r.out), r.out.slice(0, 3000)); assert.doesNotMatch(r.out, /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202e]/); assert.match(r.last, ANSWER); assert.match(r.out, what); };
