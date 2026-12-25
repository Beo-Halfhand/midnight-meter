// The THROWAWAY wallet that pays on Preview (wallet SDK 2.0.1). Preview only: fixed endpoints, no real key, ever.
// Secret: keys/wallet-seed (64 hex, mode 600), made by new-wallet.mjs, read here and nowhere else, never printed.
// State: state/wallet.json (600). One process per wallet (lock file).
import './net.mjs';
import './mask-stdio.mjs';
import { WebSocket } from 'ws';
globalThis.WebSocket ??= WebSocket;
import { existsSync, readFileSync, writeFileSync, renameSync, mkdirSync, statSync, unlinkSync, chmodSync } from 'node:fs';
import { randomBytes } from 'node:crypto'; import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { inspect } from 'node:util';
import * as Rx from 'rxjs';

const W = await import('@midnightntwrk/wallet-sdk');
export { W };
const { WalletFacade, WalletSeeds, ShieldedWallet, UnshieldedWallet, DustWallet, PublicKey, createKeystore, InMemoryTransactionHistoryStorage, WalletEntrySchema, mergeWalletEntries, DefaultForkSchedule } = W;

export { NETWORK, LABEL, EP, SANDBOX } from './net.mjs';
import { NETWORK, LABEL, EP, SANDBOX, HOME } from './net.mjs';
export const ROOT = HOME;   // preview/, or preview/sandbox/ for the rehearsal: its own keys, state and logs
export const PROOF_SERVER = process.env.MIDNIGHT_PROOF_SERVER ?? 'http://127.0.0.1:6300';   // a proof server, version 9.0.2
if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(PROOF_SERVER).hostname)) throw new Error('the proof server sees the secrets: it must run on this machine');
export const DUST_UNIT = 1_000_000_000_000_000n;
export const NIGHT_RAW = '0'.repeat(64);
export const WDIR = join(ROOT, 'keys');
export const SDIR = join(ROOT, 'state');
const SEED = join(WDIR, 'wallet-seed'), STATE = join(SDIR, 'wallet.json'), LOCK = join(SDIR, 'wallet.lock');

export const fmtNight = (star) => { const s = BigInt(star); const w = s / 1_000_000n, f = s % 1_000_000n; return `${w}${f ? '.' + String(f).padStart(6, '0').replace(/0+$/, '') : ''}`; };
export const fmtDust = (speck) => (Number(BigInt(speck) / (DUST_UNIT / 1000n)) / 1000).toFixed(3);
export const nightOf = (s) => s.unshielded.balances?.[NIGHT_RAW] ?? 0n;
export const dustOf = (s) => s.dust.balance(new Date());
export const nightCoins = (s) => s.unshielded.availableCoins ?? [];
export const registeredCount = (s) => nightCoins(s).filter((c) => c.meta?.registeredForDustGeneration === true).length;
export const balancesLine = (s) => `tNIGHT ${fmtNight(nightOf(s))} · DUST ${fmtDust(dustOf(s))} · NIGHT coins ${nightCoins(s).length} (registered for DUST ${registeredCount(s)})`;

/** Creates the seed file once (32 random bytes, 600). Refuses to overwrite. Prints nothing secret. */
export function newSeed() {
  mkdirSync(WDIR, { recursive: true, mode: 0o700 }); mkdirSync(SDIR, { recursive: true, mode: 0o700 });
  chmodSync(WDIR, 0o700);
  if (existsSync(SEED)) return false;
  writeFileSync(SEED, randomBytes(32).toString('hex') + '\n', { mode: 0o600, flag: 'wx' });
  return true;
}
function seedBytes() {
  if (SANDBOX && process.env.FRESH !== '1') return Uint8Array.from(Buffer.from('1'.padStart(64, '0'), 'hex'));   // the dev preset's public genesis wallet, on the local node only
  if (!existsSync(SEED)) throw new Error('no seed: run `node new-wallet.mjs` first');
  if (statSync(SEED).mode & 0o077) throw new Error('preview/keys/wallet-seed must be mode 600');
  const s = readFileSync(SEED, 'utf8').trim();
  if (!/^[0-9a-f]{64}$/i.test(s)) throw new Error('preview/keys/wallet-seed is not 64 hex characters');
  return Uint8Array.from(Buffer.from(s, 'hex'));
}

/** Public unshielded address (bech32m, mn_addr_preview1…). Derives from the seed; no network. */
export async function address() {
  const AF = await import('@midnightntwrk/wallet-sdk-address-format');
  const seeds = WalletSeeds.fromMasterSeed(seedBytes());
  const ks = createKeystore({ kind: 'schnorr', secret: seeds.unshielded }, NETWORK);
  return AF.MidnightBech32m.encode(NETWORK, new AF.UnshieldedAddress(Buffer.from(String(ks.getAddress()), 'hex'))).asString();
}

/** When a process started, by the system's own word. Empty: there is no such process. */
const born = (pid) => { try { return execFileSync('ps', ['-o', 'lstart=', '-p', String(Number(pid))], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, LC_ALL: 'C' } }).trim(); } catch { return ''; } };
/** Opens the wallet, waits for a strict sync of all three parts, saves. Returns { wallet, seeds, ks, save, close, synced, latest }. */
export async function openWallet(log = console.log) {
  mkdirSync(WDIR, { recursive: true, mode: 0o700 }); mkdirSync(SDIR, { recursive: true, mode: 0o700 });
  if (existsSync(LOCK)) {
    const [pid, since] = readFileSync(LOCK, 'utf8').split('|'), alive = born(pid) !== '' && (!since || born(pid) === since);   // after a restart the number can belong to another program
    if (alive) throw new Error(`the wallet is in use by process ${pid}`);
  }
  writeFileSync(LOCK, `${process.pid}|${born(process.pid)}`, { mode: 0o600 });
  const release = () => { try { unlinkSync(LOCK); } catch { /* gone */ } };
  try {
    const seeds = WalletSeeds.fromMasterSeed(seedBytes());
    const ks = createKeystore({ kind: 'schnorr', secret: seeds.unshielded }, NETWORK);
    const saved = existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : null;
    const configuration = {
      networkId: NETWORK, forks: DefaultForkSchedule,
      indexerClientConnection: { indexerHttpUrl: EP.indexer, indexerWsUrl: EP.indexerWS },
      provers: { v9: { kind: 'server', url: new URL(PROOF_SERVER) } },
      relayURL: new URL(EP.node),
      txHistoryStorage: new InMemoryTransactionHistoryStorage(WalletEntrySchema, mergeWalletEntries),
      costParameters: { additionalFeeOverhead: 300_000_000_000_000n, feeBlocksMargin: 5 },
    };
    const wallet = await WalletFacade.init({
      configuration,
      shielded: (c) => (saved ? ShieldedWallet(c).restore(saved.shielded) : ShieldedWallet(c).startWithSeed(seeds.shielded)),
      unshielded: (c) => (saved ? UnshieldedWallet(c).restore(saved.unshielded) : UnshieldedWallet(c).startWithPublicKey(PublicKey.fromKeyStore(ks))),
      dust: (c) => (saved ? DustWallet(c).restore(saved.dust) : DustWallet(c).startWithSeed(seeds.dust)),
    });
    await wallet.start(seeds);
    log(`${LABEL}: node ${new URL(EP.node).host} · indexer ${new URL(EP.indexer).host} · proof server ${new URL(PROOF_SERVER).host}`);
    log(saved ? `wallet restored (${saved.savedAt ?? '?'}), catching up…` : 'wallet: no saved state, full sync…');
    const t0 = Date.now();
    const prog = (p) => { if (!p) return '?'; const a = p.appliedIndex ?? p.appliedId, t = p.highestRelevantWalletIndex ?? p.highestTransactionId ?? p.highestIndex; return `${a ?? '?'}/${t ?? '?'}`; };
    let last = null;
    const sub = wallet.state().subscribe({ next: (x) => { last = x; }, error: (e) => log(`state stream error: ${inspect(e, { depth: 4 }).slice(0, 600)}`) });
    const tick = setInterval(() => { if (!last) return log('… connecting'); try { log(`… sync ${Math.round((Date.now() - t0) / 1000)}s · shielded ${prog(last.shielded?.progress)} · unshielded ${prog(last.unshielded?.progress)} · dust ${prog(last.dust?.progress)}`); } catch { /* unreadable */ } }, 60_000);
    const strict = (st) => st.shielded.progress.isStrictlyComplete() && st.dust.progress.isStrictlyComplete() && st.unshielded.progress?.isStrictlyComplete() === true && st.protocol?._tag === 'Settled';
    let synced;
    try {
      await wallet.waitForSyncedState();
      synced = await new Promise((res, rej) => { const s2 = wallet.state().subscribe({ next: (st) => { if (strict(st)) { res(st); queueMicrotask(() => s2.unsubscribe()); } }, error: rej }); });
    } finally { clearInterval(tick); sub.unsubscribe(); }
    const save = async () => {
      const tmp = `${STATE}.tmp`;
      writeFileSync(tmp, JSON.stringify({ savedAt: new Date().toISOString(), shielded: await wallet.shielded.serializeState(), unshielded: await wallet.unshielded.serializeState(), dust: await wallet.dust.serializeState() }), { mode: 0o600 });
      renameSync(tmp, STATE);
    };
    await save();
    log(`synced in ${Math.round((Date.now() - t0) / 1000)}s · ${balancesLine(synced)} · state saved`);
    const latest = () => Rx.firstValueFrom(wallet.state());
    // Not saved here: DUST booked for a send that failed would stay booked after a restart. The save after each
    // sync, before anything is booked, is the one that counts.
    const close = async () => { try { await wallet.stop(); } catch { /* stopping */ } release(); };
    return { wallet, seeds, ks, save, close, synced, latest };
  } catch (e) { release(); throw e; }
}
