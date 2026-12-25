#!/usr/bin/env node
// The Preview run: a Meter deployed that nobody can change, looked at by the checker, two forgeries that the node must refuse, then three
// rounds with a pot each (goal reached, goal missed, silent auditor), and a forged answer on the second. Start it again after any stop: it reads the journal and the
// chain and goes on from there. LIVE=1 sends. Ends 0 = all done, 3 = stopped for good (see the last line), else start it again.
await import('./lock.mjs');     // first of all: nobody else is at work here. Only then are the journal and the keys read
await import('./runner.mjs');
