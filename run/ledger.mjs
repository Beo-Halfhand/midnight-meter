// The ledger-v9 library on this machine, with real proofs from the local proof server. No network, no wallet, no fees (fee
// balancing is off). It checks state, time, money, signatures, limits and how calls fit together. It does NOT check a contract
// call's proof, whatever verifyContractProofs says: run/check-run.mjs shows a damaged one passing. Only a real node does that.
import { readFileSync, readdirSync } from 'node:fs';
import { createCircuitContext, createConstructorContext, ContractState as RtState } from '@midnight-ntwrk/compact-runtime';
import * as L from '@midnightntwrk/ledger-v9';
import { httpClientProvingProvider } from '@midnightntwrk/midnight-js-http-client-proof-provider';
import { NodeZkConfigProvider } from '@midnightntwrk/midnight-js-node-zk-config-provider';
export { L };
const M = new URL('../managed/', import.meta.url).pathname, COIN = '00'.repeat(32), PARENT = '00'.repeat(32);
export const PARAMS = L.LedgerParameters.initialParameters(), NATIVE = '00'.repeat(32);
const one = new Map(), split = (k) => { const i = k.indexOf('/'); return [k.slice(0, i), k.slice(i + 1)]; };
const prov = (b) => { if (!one.has(b)) one.set(b, httpClientProvingProvider('http://127.0.0.1:6300', new NodeZkConfigProvider(M + b))); return one.get(b); };
export const times = [];   // [circuit, ms]
const proving = {
  lookupKey: (k) => { const [b, c] = split(k); return prov(b).lookupKey(c); },
  check: (p, k) => { const [b, c] = split(k); return prov(b).check(p, c); },
  prove: async (p, k, o) => { const [b, c] = split(k), t = performance.now(); const r = await prov(b).prove(p, c, o); times.push([k, Math.round(performance.now() - t)]); return r; },
};
export const strict = () => { const s = new L.WellFormedStrictness(); s.enforceBalancing = false; s.verifyNativeProofs = true; s.verifyContractProofs = true; s.enforceLimits = true; s.verifySignatures = true; return s; };
export const share = (tx) => { const n = PARAMS.normalizeFullness(tx.cost(PARAMS)); const [k, v] = Object.entries(n).sort((a, b) => b[1] - a[1])[0]; return `${(100 * v).toFixed(1)}% of a block (${k})`; };
export class Chain {
  constructor(now = 1_900_000_000) { this.state = L.LedgerState.blank('undeployed'); this.now = now; this.at = new Map(); }
  ctx(now = this.now) { return { secondsSinceEpoch: BigInt(now), secondsSinceEpochErr: 0, parentBlockHash: PARENT, lastBlockTime: BigInt(now - 6) }; }
  land(tx, base = this.state) {
    let v; try { v = tx.wellFormed(base, strict(), new Date(this.now * 1000)); } catch (e) { return { ok: false, stage: 'check', why: String(e?.message ?? e).slice(0, 300) }; }
    const [next, r] = this.state.apply(v, new L.TransactionContext(base, this.ctx()));
    if (r.type !== 'success') return { ok: false, stage: 'apply', why: `${r.type}: ${r.error ?? ''}`.slice(0, 300) };
    this.state = next; return { ok: true };
  }
  async deploy(build, witnesses, ...args) { return this.deployWith([], build, witnesses, ...args); }
  /** `committee`: who may change the contract later. [] = nobody */
  async deployWith(committee, build, witnesses, ...args) {
    const mod = await import(`${M}${build}/contract/index.js`), c = new mod.Contract(witnesses);
    const cs = L.ContractState.deserialize((await c.initialState(createConstructorContext({}, COIN), ...args)).currentContractState.serialize());
    for (const f of readdirSync(`${M}${build}/keys`).filter((x) => x.endsWith('.verifier'))) { const op = new L.ContractOperation(); op.verifierKey = new Uint8Array(readFileSync(`${M}${build}/keys/${f}`)); cs.setOperation(f.replace('.verifier', ''), op); }
    cs.maintenanceAuthority = new L.ContractMaintenanceAuthority(committee, 1, 0n);
    const d = new L.ContractDeploy(cs), tx = L.Transaction.fromParts('undeployed', undefined, undefined, L.Intent.new(new Date(this.now * 1000 + 3600e3)).addDeploy(d));
    const size = share(tx), r = this.land((await tx.prove(proving, L.CostModel.initialCostModel())).bind());
    if (!r.ok) throw new Error(`deploy ${build}: ${r.why}`);
    this.at.set(d.address, { build, mod, c }); return { deploy: d, address: d.address, self: new Uint8Array(Buffer.from(d.address, 'hex')), size };
  }
  ledger(a) { return this.at.get(a).mod.ledger(RtState.deserialize(this.state.index(a).serialize()).data); }
  /** tNIGHT for a key made on the spot (only this local ledger knows it). Returns the coin to spend. */
  testNight(amount) {
    const sk = L.sampleSigningKey(), vk = L.signatureVerifyingKey(sk), me = L.addressFromKey(vk), nonce = L.sampleRawTokenType();
    this.state = this.state.testingDistributeNight(me, amount, new Date(this.now * 1000));
    const c = L.ClaimRewardsTransaction.new('undeployed', amount, vk, nonce, 'Reward'), tx = L.Transaction.fromRewards(c.addSignature(L.signData(sk, c.dataToSign)));
    const r = this.land(tx); if (!r.ok) throw new Error(`tNIGHT: ${r.why}`);
    const u = [...this.state.utxo.filter(me)][0]; return { sk, vk, me, u };
  }
  /** Proven and bound; nothing lands. `out`: the unshielded output a payout makes, as a wallet would add it. */
  async build(a, who, circuit, args = [], { out, coin } = {}) {
    const { c } = this.at.get(a), rt = (x) => RtState.deserialize(this.state.index(x).serialize());
    const crossContract = { stateProvider: { getContractState: async (_b, x) => (this.at.has(x) ? rt(x) : undefined) }, moduleProvider: { resolve: (x) => (this.at.has(x) ? async () => this.at.get(x).mod : undefined) } };
    const cc = createCircuitContext({ circuitId: circuit, contractAddress: a, coinPublicKeyOrZswapState: COIN, contractState: rt(a).data, privateState: who, time: this.now, parentBlockHash: PARENT, crossContract });
    const block = cc.callContext.currentQueryContext.block; block.balance = new Map([...this.state.index(a).balance]); cc.callContext.currentQueryContext.block = block;
    const r = await c.impureCircuits[circuit](cc, ...args);
    const calls = r.context.callProofDataTrace.map((p) => {
      const x = p.contractAddress ?? a, cs = this.state.index(x), rand = p.commCommData?.commCommRand ?? L.communicationCommitmentRandomness();
      const qc = new L.QueryContext(cs.data, x); qc.block = { ...qc.block, ...this.ctx(), balance: new Map([...cs.balance]) };
      const pre = new L.PreTranscript(qc, p.publicTranscript, L.communicationCommitment(p.input, p.output, rand));
      return new L.PrePartitionContractCall(x, p.circuitId, cs.operation(p.circuitId), pre, p.privateTranscriptOutputs, p.input, p.output, rand, `${this.at.get(x).build}/${p.circuitId}`);
    });
    let tx = L.Transaction.fromParts('undeployed').addCalls({ tag: 'random' }, calls, PARAMS, new Date(this.now * 1000 + 3600e3));
    if (out || coin) { const m = tx.intents; for (const [k, i] of m) {
      const ins = coin ? [{ value: coin.u.value, owner: coin.vk, type: coin.u.type, intentHash: coin.u.intentHash, outputNo: coin.u.outputNo }] : [];
      const where = i.fallibleUnshieldedOffer === undefined && i.actions.some((x) => x.fallibleTranscript && !x.guaranteedTranscript) ? 'fallibleUnshieldedOffer' : 'guaranteedUnshieldedOffer';
      i[where] = L.UnshieldedOffer.new(ins, out ? [out] : [], []);
      m.set(k, i); } tx.intents = m; }
    const proven = await tx.prove(proving, L.CostModel.initialCostModel());   // a wallet signs after proving: proving changes the bytes it signs
    if (coin) { const m = proven.intents; for (const [k, i] of m) { const w = i.fallibleUnshieldedOffer ? 'fallibleUnshieldedOffer' : 'guaranteedUnshieldedOffer'; i[w] = i[w].addSignatures([new L.SignatureEnabled(L.signData(coin.sk, i.signatureData(k)))]); m.set(k, i); } proven.intents = m; }
    return { tx: proven.bind(), calls: calls.length };
  }
}
