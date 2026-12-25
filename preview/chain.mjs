// Meter 0.1 on a real node (Midnight.js 6.0.0): deploy with nobody able to change it, call, forge, read. Each transaction leaves
// once, after its journal line is on disk, and is never sent again.
import './net.mjs'; import './mask-stdio.mjs';
import { WebSocket } from 'ws'; import pino from 'pino'; import { readFileSync, renameSync, writeFileSync } from 'node:fs'; import { fileURLToPath } from 'node:url';
import { CLOCK, EP, HOME, NETWORK, SANDBOX } from './net.mjs'; import { PROOF_SERVER, W, dustOf } from './wallet.mjs'; import { plain } from './lib/client.mjs'; import { nightIn } from './lib/check.mjs';
const { CompiledContract } = await import('@midnightntwrk/midnight-js-protocol/v9/compact-js'), V9 = await import('@midnightntwrk/midnight-js-protocol/v9'), RT = await import('@midnight-ntwrk/compact-runtime');
const { createUnprovenCallTx, createUnprovenDeployTx } = await import('@midnightntwrk/midnight-js-contracts'), { LedgerTransaction, ZKConfigRegistry } = await import('@midnightntwrk/midnight-js-types');
const { indexerPublicDataProvider } = await import('@midnightntwrk/midnight-js-indexer-public-data-provider'), { httpClientProofProvider } = await import('@midnightntwrk/midnight-js-http-client-proof-provider');
const { NodeZkConfigProvider } = await import('@midnightntwrk/midnight-js-node-zk-config-provider'), { MidnightWalletProvider } = await import('@midnightntwrk/testkit-js');
export { V9 };
export const hex = (u) => Buffer.from(u).toString('hex'), unhex = (s) => new Uint8Array(Buffer.from(s, 'hex')), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const M = fileURLToPath(new URL('managed/', import.meta.url)); export const BUILDS = { meter: `${M}meter`, payout: `${M}payout` };
export const mods = Object.fromEntries(await Promise.all(['meter', 'payout', 'forger'].map(async (b) => [b, await import(`${M}${b}/contract/index.js`)])));
const NONE = { nonce: new Uint8Array(32), amount: 0n }, secret = { secret: ({ privateState: p }) => [p, p.sk], mine: ({ privateState: p }) => [p, p.at ?? NONE], step: ({ privateState: p }) => [p, p.step], fresh: ({ privateState: p }) => [p, p.nonce], openings: ({ privateState: p }) => [p, p.all] };
const compiled = (b) => CompiledContract.make(b, mods[b].Contract).pipe(b === 'payout' ? CompiledContract.withVacantWitnesses : CompiledContract.withWitnesses(secret), CompiledContract.withCompiledFileAssets(M + b));
const zk = { meter: new NodeZkConfigProvider(M + 'meter'), payout: new NodeZkConfigProvider(M + 'payout'), forger: new NodeZkConfigProvider(M + 'forger') };
// The forger: proves with its own code and key, and sends it as a call of the honest circuit. That's the lie the node has to catch.
const forgerZk = new NodeZkConfigProvider(M + 'forger'); forgerZk.getVerifierKey = (c) => zk.meter.getVerifierKey(c);
class ForgerKeys extends ZKConfigRegistry { constructor(circuit) { super([zk.forger]); this.circuit = circuit; } async resolveKeyLocation(k) { return String(k).startsWith('midnight/') ? undefined : zk.forger.get(this.circuit); } }
const env = { walletNetworkId: NETWORK, networkId: NETWORK, indexer: EP.indexer, indexerWS: EP.indexerWS, node: EP.node.replace(/^ws/, 'http'), nodeWS: EP.node, proofServer: PROOF_SERVER, faucet: undefined };
const pub = indexerPublicDataProvider({ queryURL: EP.indexer, subscriptionURL: EP.indexerWS, webSocket: WebSocket });

export async function gql(query) { const r = await fetch(EP.indexer, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query }), signal: AbortSignal.timeout(20000) }), j = await r.json(); if (j.errors) throw new Error(`indexer: ${plain(JSON.stringify(j.errors)).slice(0, 300)}`); return j.data; }
export async function rpc(method, params = []) { const r = await fetch(env.node, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(20000) }), j = await r.json(); if (j.error) throw new Error(`node: ${plain(j.error.message).slice(0, 300)}`); return j.result; }
const secs = (t) => Math.floor(Number(t) > 1e12 ? Number(t) / 1000 : Number(t));
export async function chainNow(fresh = false) { const b = (await gql('{ block { height timestamp } }')).block, now = secs(b.timestamp); if (fresh && Math.abs(Date.now() / 1000 - now) > 180) throw new Error(`the newest block the indexer shows is ${Math.round(Date.now() / 1000 - now)} s off this machine's clock`); return { height: b.height, now }; }
/** The later of the newest block and this machine's clock: for "is it too late?". The indexer's newest block can be old. */
export const latest = (now) => Math.max(now, Math.floor(Date.now() / 1000));
/** A transaction as the chain shows it: status, block, fee, size, and the money it moved. null = not there. Throws when the indexer can't say. */
/** `now` is the block time in the same answer, so "not there" and "how late is it" come from one look. */
export async function look(id) { const d = await gql(`{ block { timestamp } ${ASK(id)} }`); return { now: secs(d.block.timestamp), tx: read(d) }; }
export const seen = async (id) => read(await gql(`{ ${ASK(id)} }`));
const ASK = (id) => `transactions(offset:{identifier:"${id}"}) { hash raw block { height timestamp } ... on RegularTransaction { fee transactionResult { status } unshieldedCreatedOutputs { owner value } unshieldedSpentOutputs { owner value } } }`;
function read(d) {
  const t = d.transactions?.[0];
  return t?.transactionResult ? { hash: plain(t.hash), block: Number(t.block.height), time: secs(t.block.timestamp), status: plain(t.transactionResult.status), fee: t.fee, bytes: t.raw.length / 2, made: t.unshieldedCreatedOutputs, spent: t.unshieldedSpentOutputs } : null;
}
export async function contractAt(address) { const r = await pub.queryContractState(address); return r ? r.contractState.deserialize({ v9: { deserialize: (b) => V9.ContractState.deserialize(b) } }) : null; }
const view = (b, cs) => mods[b].ledger(RT.ContractState.deserialize(cs.serialize()).data);
/** Where one case is on the chain. `moved`: the places, 1 to 8, whose amount was changed at least once. Everybody can see that. */
export async function facts(m, p) { const a = view('meter', await contractAt(m)), r = a.number > 0n ? a.rounds.lookup(a.live) : null, cs = p && await contractAt(p), b = cs && view('payout', cs); return { number: Number(a.number), about: hex(a.live), answer: r?.answer ?? 0, moved: [...a.seals].filter(([, s]) => s.some((x) => x)).map(([p]) => Number(p) + 1).sort((x, y) => x - y), state: b?.state, holds: cs ? nightIn(cs) : 0n }; }
/** The deploy action out of a deploy transaction that landed, read from the chain. */
export async function deployOf(id, address) { const raw = (await gql(`{ transactions(offset:{identifier:"${id}"}) { raw } }`)).transactions?.[0]?.raw; if (!raw) throw new Error('the deployment is not on the indexer yet'); const d = [...V9.Transaction.deserialize('signature', 'proof', 'binding', Buffer.from(raw, 'hex')).intents.values()].flatMap((i) => i.actions).find((a) => a instanceof V9.ContractDeploy && a.address === address); if (!d) throw new Error(`no deployment of ${address} in that transaction`); return d; }
/** What Meter's own `outcome` answers right now, run on the state the chain shows. */
export async function verdict(i, about, now) { const c = new mods.meter.Contract(secret), cs = RT.ContractState.deserialize((await contractAt(i)).serialize());
  return (await c.impureCircuits.outcome(RT.createCircuitContext({ circuitId: 'outcome', contractAddress: i, coinPublicKeyOrZswapState: '00'.repeat(32), contractState: cs.data, privateState: {}, time: now }), about)).result; }

/** Rehearsal only: trouble on order. The file sandbox/state/faults holds words; each is used up once, or stays until the file is changed (keep). */
export function fault(word, keep = false) { if (!SANDBOX) return false; const f = `${HOME}state/faults`; let l; try { l = readFileSync(f, 'utf8').split('\n').filter(Boolean); } catch { return false; } const i = l.indexOf(word); if (i < 0) return false; if (keep) return true; l.splice(i, 1); writeFileSync(f, l.join('\n')); console.log(`(rehearsal: trouble on order, "${word}")`); return true; }
/** Rehearsal only: moves the local node's clock, and this process's with it. */
export const jump = (s) => { if (!SANDBOX) return; writeFileSync(CLOCK + '.new', `${Number(readFileSync(CLOCK, 'utf8')) + s}\n`); renameSync(CLOCK + '.new', CLOCK); };
const HP = await import('@polkadot/api'); let api = null;
/** The node's description of itself, needed to wrap a transaction. Fails instead of hanging when the node answers with an error. */
async function connect() { if (api) return; let t; const one = HP.ApiPromise.create({ provider: new HP.HttpProvider(fault('api') ? 'http://127.0.0.1:29999' : env.node), noInitWarn: true, throwOnConnect: true });
  try { api = await Promise.race([one, new Promise((_, no) => { t = setTimeout(() => no(new Error('the node did not describe itself in 60 s')), 60000); })]); } finally { clearTimeout(t); } }
const extrinsic = async (bytes) => { await connect(); return api.tx.midnight.sendMnTransaction('0x' + hex(bytes)).toHex(); };
export const closeChain = async () => { if (api) { await api.disconnect().catch(() => {}); api = null; } };
/** One send. Gives { took: true }, { took: false, why } when the node says no, or { unknown: true } when no reply came. */
function push(xt, ms = 30000) { return new Promise((res) => { const ws = new WebSocket(EP.node); let done = false; const end = (v) => { if (!done) { done = true; clearTimeout(t); try { ws.close(); } catch { /* gone */ } res(v); } }, t = setTimeout(() => end({ unknown: true, why: 'no reply' }), ms);
  ws.onopen = () => ws.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'author_submitExtrinsic', params: [xt] })); ws.onerror = (e) => end({ unknown: true, why: `socket: ${e?.message ?? 'failed'}` }); ws.onclose = () => end({ unknown: true, why: 'socket closed before the reply' });
  ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } if (m?.id !== 1) return; if (!m.error) return end(fault('lost reply') ? { unknown: true, why: 'no reply' } : { took: true }); const why = plain(`${m.error.code} ${m.error.message}${m.error.data === undefined ? '' : ` | ${JSON.stringify(m.error.data)}`}`).slice(0, 500); end(/\b1013\b|already imported/i.test(why) ? { took: true } : /^10(10|16)\b/.test(why) ? { took: false, why } : { unknown: true, why }); }; }); }   // 1010 invalid, 1016 dropped at once: the node's own no. Any other error may come from a gateway, after the node got it

function memory() { const r = new Map(); return { forContract: (a) => ({ contractAddress: a, set: async (k, v) => void r.set(a + k, v), get: async (k) => r.get(a + k) ?? null, remove: async (k) => void r.delete(a + k), clear: async () => r.clear() }), clearAll: async () => r.clear(), setSigningKey: async () => {}, getSigningKey: async () => null, removeSigningKey: async () => {}, clearSigningKeys: async () => {} }; }
const TTL = 600;   // seconds a transaction may still land. After that it can't, and a new one may be built
export async function sender(w, journal, log) {
  const wp = await MidnightWalletProvider.withWallet(pino({ level: 'warn' }, { write: (l) => process.stderr.write(l) }), env, w.wallet, w.seeds, w.ks), store = memory(), times = { proof: 0 };
  // callee module per address: the pots ask a Meter. compact-runtime checks that the module is the code at that address
  const base = (z) => ({ privateStateProvider: store, publicDataProvider: pub, zkConfigProvider: z, walletProvider: wp, midnightProvider: wp, config: { networkId: NETWORK, ttlSeconds: TTL }, contractModuleProvider: { resolve: () => async () => mods.meter } });
  /** what: { step, case, …written down before it leaves }. unproven: LedgerTransaction. change: alters the finished bytes (the forgeries).
   * by: this may not land after that moment (seconds). The transaction carries its own last moment, and the node keeps to it, so if that lies
   * before `by`, no old block, slow proof or sleeping machine can make it late. */
  async function send(what, unproven, sources, change, by = Infinity) {
    await connect(); const t0 = Date.now(), proven = await httpClientProofProvider({ url: PROOF_SERVER, zkConfigProvider: Array.isArray(sources) ? new ZKConfigRegistry(sources) : sources }).proveTx(unproven); times.proof = Date.now() - t0;
    if (fault(`slow ${what.case} ${what.step}`)) { jump(4500); await sleep(1000); }
    if (Date.now() + TTL * 1000 > by * 1000) throw new Error(`${what.step} could land too late now, so it doesn't leave`);   // nothing is booked yet
    const dies = new Date(Date.now() + TTL * 1000), done = await wp.balanceTx(proven, dies), real = done.serialize(), bytes = change ? change(real) : real;
    const release = () => w.wallet.revert(w.wallet.adoptTransaction(real, 'Finalized')).catch((e) => log(`DUST not released: ${String(e?.message ?? e).slice(0, 120)}`));
    let id, xt; try { id = String(V9.Transaction.deserialize('signature', 'proof', 'binding', bytes).identifiers().at(-1)); xt = await extrinsic(bytes); if (fault(`no ${what.step}`)) throw Object.assign(new Error('refused on order'), { order: true }); } catch (e) { await release(); if (e.order) journal.add({ is: 'sending', ...what, id, dies: Math.floor(dies / 1000) }), journal.add({ is: 'refused', step: what.step, case: what.case, id, why: 'on order' }); throw e; }   // nothing left: free the DUST
    journal.add({ is: 'sending', ...what, id, dies: Math.floor(dies / 1000), bytes: bytes.length, proofMs: times.proof });
    if (SANDBOX && process.env.CRASH === `${what.step}:before`) process.exit(99);
    if (fault(`late ${what.case} ${what.step}`)) { jump(4500); await sleep(1000); }
    const r = fault(`node no ${what.step}`) ? { took: false, why: '1010 on order' } : await push(xt); if (SANDBOX && process.env.CRASH === `${what.step}:after`) process.exit(99);
    if (r.took === false) { await release(); journal.add({ is: 'refused', step: what.step, case: what.case, id, why: r.why }); }
    return { id, ...r };
  }
  async function call(build, address, circuit, args, who = {}, forge = false) {
    const z = forge ? forgerZk : zk[build]; await store.forContract(address).set('me', who);
    const made = await createUnprovenCallTx(base(z), { compiledContract: compiled(forge ? 'forger' : build), contractAddress: address, circuitId: circuit, privateStateId: 'me', args });
    return { unproven: made.private.unprovenTx, calls: made.calls, sources: forge ? new ForgerKeys(circuit) : [zk.meter, zk.payout] };
  }
  /** A deploy nobody can change afterwards: an empty committee that would need one signature. */
  async function deploy(build, args) {
    const made = await createUnprovenDeployTx(base(zk[build]), { compiledContract: compiled(build), args, signingKey: V9.sampleSigningKey(), ...(build === 'payout' ? {} : { privateStateId: 'me', initialPrivateState: {} }) });
    const cs = V9.ContractState.deserialize(made.public.initialContractState.serialize()); cs.maintenanceAuthority = new V9.ContractMaintenanceAuthority([], 1, 0n); const d = new V9.ContractDeploy(cs);
    const tx = V9.Transaction.fromParts(NETWORK, undefined, undefined, V9.Intent.new(new Date(Date.now() + TTL * 1000)).addDeploy(d)); return { address: d.address, state: hex(cs.serialize()), unproven: LedgerTransaction.seal('v9', 'Unproven', tx), sources: [] };
  }
  /** Makes the wallet's tNIGHT earn DUST, once. Its own fee comes out of the DUST the coins have earned since they arrived. */
  async function register() {
    const s = await w.latest(), coins = s.unshielded.availableCoins.filter((c) => c.meta?.registeredForDustGeneration !== true); if (!coins.length) return false;
    const make = () => w.wallet.registerNightUtxosForDustGeneration(coins, w.ks.getPublicKey(), (d) => w.ks.signDataAsync(d));
    const recipe = await make().catch(async (e) => { if (!W.isInsufficientDustForFeeError(e) || e.estimate?._tag !== 'Reachable') throw e; const ms = Number(e.estimate.seconds) * 1000 + 60000; log(`waiting up to ${Math.round(ms / 1000)} s until the coin's own DUST covers the fee`); await w.wallet.waitForGeneratedDust(coins, e.fee, { timeoutMs: ms }); return make(); });
    const tx = await w.wallet.finalizeRecipe(recipe), bytes = tx.transaction?.serialize?.() ?? tx.serialize(), id = String(V9.Transaction.deserialize('signature', 'proof', 'binding', bytes).identifiers().at(-1)), xt = await extrinsic(bytes);
    journal.add({ is: 'sending', step: 'register for DUST', case: 'wallet', id, dies: Math.floor(Date.now() / 1000) + 3600, bytes: bytes.length, proofMs: 0 }); const r = await push(xt); if (r.took === false) { await w.wallet.revert(tx).catch(() => {}); journal.add({ is: 'refused', step: 'register for DUST', case: 'wallet', id, why: r.why }); } return true;
  }
  return { send, call, deploy, register, dust: async () => dustOf(await w.latest()), wallet: w };
}
/** A person's own, honest transaction with 1,000 bytes inside its proof wiped. */
export function wipeProof(bytes) {
  const tx = V9.Transaction.deserialize('signature', 'proof', 'binding', bytes), proof = [...tx.intents.values()].flatMap((i) => i.actions).find((a) => a.proof)?.proof; if (!proof) throw new Error('no proof in this transaction');
  const p = Buffer.from(proof.serialize()), raw = Buffer.from(bytes), at = raw.indexOf(p.subarray(p.length >> 1, (p.length >> 1) + 64)); if (at < 0) throw new Error('the proof was not found in the bytes'); raw.fill(0, at, at + 1000); return new Uint8Array(raw);
}
