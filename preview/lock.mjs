// One runner at a time, for its whole life: it holds a local port. The system gives a port to one process only and takes it back the
// moment that process dies, so there is no old lock to judge and no gap between two starters.
import { createServer } from 'node:net'; import { mkdirSync, writeFileSync } from 'node:fs'; import { HOME, SANDBOX } from './net.mjs';
const port = SANDBOX ? 47208 : 47207, s = createServer((c) => c.destroy());
await new Promise((ok) => { s.once('error', (e) => { console.log(e.code === 'EADDRINUSE' ? 'another runner is at work here: this one does nothing' : `no lock: ${e.message}`); process.exit(e.code === 'EADDRINUSE' ? 3 : 1); }); s.listen({ port, host: '127.0.0.1', exclusive: true }, ok); }); s.unref();
mkdirSync(`${HOME}state`, { recursive: true, mode: 0o700 }); writeFileSync(`${HOME}state/run.pid`, String(process.pid));
