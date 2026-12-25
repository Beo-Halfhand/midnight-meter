// What was sent, one line per event, on disk BEFORE anything leaves. A send whose outcome isn't written down is "open": it is
// looked up on the chain, and only when its time to land is over does the runner build a new one. So nothing is sent twice.
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, truncateSync, writeSync } from 'node:fs'; import { dirname } from 'node:path';
export class Journal {
  constructor(file) {
    this.file = file; mkdirSync(dirname(file), { recursive: true }); const t = existsSync(file) ? readFileSync(file, 'utf8') : '', whole = t.slice(0, t.lastIndexOf('\n') + 1);
    // a last line without its end was cut off by a crash. It was never fully on disk, so what it announced never left. Only a writer cuts it away
    this.lines = whole.split('\n').filter(Boolean).map((l) => JSON.parse(l)); this.cut = whole.length < t.length ? Buffer.byteLength(whole) : null; }
  add(o) { const l = { at: new Date().toISOString(), ...o }; if (this.cut !== null) { truncateSync(this.file, this.cut); this.cut = null; } const f = openSync(this.file, 'a'); try { writeSync(f, JSON.stringify(l) + '\n'); fsyncSync(f); } finally { closeSync(f); } this.lines.push(l); return l; }
  ended(id) { return this.lines.find((l) => l.id === id && ['landed', 'refused', 'gone'].includes(l.is)); }
  open() { return this.lines.filter((l) => l.is === 'sending' && !this.ended(l.id)); }
  landed(step, name) { return this.lines.filter((l) => l.is === 'landed' && l.ok && l.step === step && l.case === name).at(-1); }
  tries(step, name) { return this.lines.filter((l) => l.is === 'sending' && l.step === step && l.case === name).length; }
  /** The contract a landed deploy made, with the agreed numbers written down before it was sent. */
  deployed(step, name) { const l = this.landed(step, name); return l ? this.lines.find((x) => x.is === 'sending' && x.id === l.id) : undefined; }
}
