// The ten people of each case (organiser, auditor, eight with a place), a stranger and the winner, all played by this script with
// THROWAWAY keys. Made on first use, kept in one file (mode 600, git-ignored), never printed. Only public codes, names and addresses leave it.
import { closeSync, existsSync, fsyncSync, openSync, readFileSync, renameSync, writeSync } from 'node:fs'; import { randomBytes } from 'node:crypto';
import { ROOT, W } from './wallet.mjs'; import { NETWORK } from './net.mjs'; import { hex, mods, unhex } from './chain.mjs'; import { freshFor, sortNames } from './lib/client.mjs'; import { CASES } from './story.mjs';
const FILE = `${ROOT}keys/roles-seed.json`, all = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {}, P = mods.meter.pureCircuits, NONE = { nonce: new Uint8Array(32), amount: 0n };
export const secretOf = (who) => { if (!/^(reached|missed|silent)\.(organiser|auditor|p[0-7]|stranger|winner|salt)$/.test(who)) throw new Error(`nobody is called ${who}`); if (!all[who]) { all[who] = randomBytes(32).toString('hex'); const f = openSync(FILE + '.new', 'w', 0o600); writeSync(f, JSON.stringify(all)); fsyncSync(f); closeSync(f); renameSync(FILE + '.new', FILE); } return unhex(all[who]); };
export const codeOf = (who) => P.roleId(secretOf(who));
export const winner = (name) => String(W.createKeystore({ kind: 'schnorr', secret: secretOf(`${name}.winner`) }, NETWORK).getAddress());
/** The eight names of round 1, sorted, and where each person sits. */
export function seats(n, address) { const mine = Array.from({ length: 8 }, (_, i) => P.nameOf(secretOf(`${n}.p${i}`), 1n, unhex(address))), who = sortNames(mine); return { who, place: mine.map((m) => who.findIndex((x) => hex(x) === hex(m))) }; }
/** What person i has sealed, from the changes that landed. The random bytes come from their secret, the change's number and the amount. */
export function sealed(J, n, i, address, place) { let at = NONE; CASES[n].changes.forEach(([p, by, out], k) => { if (p !== i) return; const l = J.deployed(`change ${k + 1}`, n); if (l) at = opening(n, i, address, place, l.n, at.amount + BigInt(out ? -by : by)); }); return at; }
export const opening = (n, i, address, place, no, amount) => ({ amount, nonce: freshFor(secretOf(`${n}.p${i}`), unhex(address), 1, no, place, amount) });
