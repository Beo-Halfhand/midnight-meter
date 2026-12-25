// Where this talks to. Preview by default, and then only *.preview.midnight.network. SANDBOX=1 is the rehearsal: a local node with
// a clock that can be moved, and then only this machine. The two never share keys, state or logs.
import { readFileSync, mkdirSync } from 'node:fs'; import { fileURLToPath } from 'node:url';
const here = fileURLToPath(new URL('.', import.meta.url));
if (process.env.SANDBOX && process.env.SANDBOX !== '1') throw new Error('SANDBOX can only be 1 or empty: it is not clear which chain you mean');
export const SANDBOX = process.env.SANDBOX === '1', NETWORK = SANDBOX ? 'undeployed' : 'preview', LABEL = SANDBOX ? 'REHEARSAL (local node)' : 'Preview', HOME = SANDBOX ? `${here}sandbox${process.env.FRESH === '1' ? '-fresh' : ''}/` : here;   // FRESH=1: a rehearsal with a new, nearly empty wallet
export const EP = SANDBOX
  ? { node: 'ws://127.0.0.1:29945', indexer: 'http://127.0.0.1:28089/api/v4/graphql', indexerWS: 'ws://127.0.0.1:28089/api/v4/graphql/ws' }
  : { node: 'wss://rpc.preview.midnight.network', indexer: 'https://indexer.preview.midnight.network/api/v4/graphql', indexerWS: 'wss://indexer.preview.midnight.network/api/v4/graphql/ws' };
for (const u of Object.values(EP)) if (!(SANDBOX ? /^127\.0\.0\.1$/ : /\.preview\.midnight\.network$/).test(new URL(u).hostname)) throw new Error(`${new URL(u).host} is not where this may go`);
export const CLOCK = `${here}sandbox/clock/offset`;
if (SANDBOX) { mkdirSync(HOME, { recursive: true }); // this process lives by the local node's clock
  const Real = Date; let ms = 0, read = 0; const off = () => { const n = Real.now(); if (n - read > 500) { read = n; try { ms = Number(readFileSync(CLOCK, 'utf8')) * 1000 || 0; } catch { ms = 0; } } return n + ms; };
  globalThis.Date = class Date extends Real { constructor(...a) { if (a.length) super(...a); else super(off()); } static now() { return off(); } }; }
