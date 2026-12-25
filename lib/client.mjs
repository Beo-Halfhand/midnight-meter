// Small helpers for the people around a Meter. Nothing here talks to a network.
import { createHash } from 'node:crypto';
const hex = (u) => Buffer.from(u).toString('hex');
/** Words that somebody else chose, made safe for a screen: whatever can't be seen is written out, so it can't start a new line, move the
 * cursor, turn the text round or hide what follows. So are three spaces or more in a row, which could push words onto a line of their own. */
export const plain = (x) => String(x).replace(/[\p{C}\p{Zl}\p{Zp}\p{DI}\u2800\ufffc\u{1d159}\u{13441}\u{13442}\u{16fe4}\u0334-\u0338\u0488\u0489\u20d0-\u20f0]|(?<=\p{M}{2})\p{M}|(?! )\p{Zs}| {3,}/gu, (c) => [...c].map((y) => `\\u{${y.codePointAt(0).toString(16)}}`).join(''));
/** An error for a log file: the message made safe, and below it where in our own code it happened. */
export const trace = (e) => [plain(e?.message ?? e), ...(e?.cause ? [`because: ${plain(e.cause?.message ?? e.cause)}`] : []), ...String(e?.stack ?? '').split('\n').filter((l) => /^ {4}at \S/.test(l)).map((l) => '    ' + plain(l.trim()))].join('\n');
/** The order for openRound: sorted. The names are new every round, so a place then says nothing about who sits there. */
export const sortNames = (names) => [...names].sort((a, b) => (hex(a) < hex(b) ? -1 : 1));
/** The random bytes for my n-th change (n = 0, 1, 2, ...) in this round. Made from my secret, so I can work them out again; nobody else can.
 * `amount` is what I have in after the change. Take a new n for every try, also after a failed one; one handed-over part then says nothing about the others. */
export function freshFor(secret, contract, round, n, place, amount) { for (const [x, l] of [[secret, 32], [contract, 32]]) if (!(x instanceof Uint8Array) || x.length !== l) throw new Error('32 bytes expected'); const b = Buffer.alloc(32); [round, n, place, amount].forEach((x, i) => b.writeBigUInt64BE(BigInt(x), 8 * i)); return new Uint8Array(createHash('sha256').update('meter:fresh:v1').update(secret).update(contract).update(b).digest()); }
/** Lost my notes: which amount is sealed at my place? Tries every amount up to the limit for the first `tries` changes (more than
 * the changes everybody can count at my place). null = not found: try more. Go on with an n above every one ever used, not just n + 1. Slow for limits over 100,000. */
export function recover({ sealOf, seal, secret, contract, round, place, maxEach, tries = 200 }) { if (seal.every((b) => b === 0)) return { nonce: new Uint8Array(32), amount: 0n, n: -1 }; const want = hex(seal);
  for (let n = 0; n < tries; n++) for (let amount = 0n; amount <= maxEach; amount++) { const nonce = freshFor(secret, contract, round, n, place, amount); if (hex(sealOf({ nonce, amount }, BigInt(place), BigInt(round), contract)) === want) return { nonce, amount, n }; } return null; }
/** What a person gives the auditor. Refuses before closeAt: an auditor who knows the numbers early can tip the result. Seconds, both read from the chain. */
export function handOver(mine, { now, closeAt }) { if (BigInt(now) < BigInt(closeAt)) throw new Error('not before closeAt'); if (BigInt(now) > BigInt(closeAt) + 5184000n) throw new Error('now is over 60 days after closeAt: seconds, not milliseconds?'); return { nonce: mine.nonce, amount: mine.amount }; }
