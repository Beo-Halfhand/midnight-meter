// For tests of ../round.sh check without a chain: everything the program asks the node or the indexer on this computer goes to the test's own server.
import fs from 'node:fs'; import http from 'node:http'; import { syncBuiltinESMExports } from 'node:module';
const TO = Number(process.env.FAKE_CHAIN), real = globalThis.fetch, request = http.request, here = (h, p) => /^(127\.0\.0\.1|localhost)$/.test(h) && [28089, 29945].includes(Number(p));
globalThis.fetch = (u, o) => { const x = new URL(u); if (here(x.hostname, x.port)) { x.port = TO; return real(x, o); } throw new Error(`the test may not ask ${x.host}`); };
http.request = (a, b, c) => { const o = a instanceof URL || typeof a === 'string' ? Object.assign({ hostname: new URL(a).hostname, port: new URL(a).port, path: new URL(a).pathname + new URL(a).search }, typeof b === 'object' ? b : {}) : { ...a }, f = typeof b === 'function' ? b : c;
  if (!here(o.hostname ?? o.host, o.port)) throw new Error(`the test may not ask ${o.hostname ?? o.host}:${o.port}`); delete o.host; delete o.href; o.port = TO; o.agent = undefined; return request(o, f); };
// and this computer's own clock: the offset file belongs to the chain that ../round.sh skip moves
const read = fs.readFileSync; if (!process.env.REAL_CLOCK_FILE) fs.readFileSync = (f, ...a) => { if (String(f).endsWith('sandbox/clock/offset')) throw new Error('not in a test'); return read(f, ...a); };
syncBuiltinESMExports();
