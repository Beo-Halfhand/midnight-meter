#!/usr/bin/env node
// Planted bugs: change one thing in the contract, build it, run the tests. A bug the tests don't notice is "ALIVE". Run it behind
// ./gate.sh. Four at a time, and it waits while the 5-minute load is 60 or more.   node sweep.mjs [--from n --to n] [--only text]
import { execFile, execFileSync } from 'node:child_process'; import { appendFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { cpus, loadavg } from 'node:os';
const HERE = path.dirname(fileURLToPath(import.meta.url)), arg = (n, d) => { const i = process.argv.indexOf(n); return i < 0 ? d : process.argv[i + 1]; }, LOG = path.join(HERE, 'logs', 'sweep.tsv'), only = arg('--only');
const all = JSON.parse(readFileSync(path.join(HERE, 'bugs.json'), 'utf8')), todo = all.map((b, i) => [i + 1, b]).filter(([i, b]) => i >= +arg('--from', 1) && i <= +arg('--to', all.length) && (!only || b.name.includes(only)));
// only the tests written from the design alone. The fast files first; a bug they miss goes on to the slow ones
const FAST = ['rounds', 'answers', 'privacy'], SLOW = ['amounts', 'model'], env = process.env;
const sh = (c, a, o = {}) => new Promise((r) => execFile(c, a, { cwd: HERE, encoding: 'utf8', timeout: 240000, maxBuffer: 1 << 28, env, ...o }, (e, out, err) => r({ e, out, err })));
const run = async (files, more) => { const { e, out } = await sh('node', ['--test', '--test-concurrency=2', '--test-reporter=tap', ...files.map((f) => `test/${f}.test.mjs`)], { env: { ...env, SWEEP: '1', ...more } }); if (e && (e.killed || e.signal)) return { bad: `no verdict: ${e.signal}` };
  const red = [...out.matchAll(/^\s*not ok \d+ - (.*)$/gm)].map((m) => m[1]).filter((x) => !x.endsWith('.test.mjs')); return { red, code: e ? e.code : 0, infra: out.includes('[kit-infra]') }; };
const calm = async () => { for (let k = 0; +loadavg()[1] >= 60; k++) { if (k > 480) throw new Error('this computer was too busy for two hours'); await new Promise((r) => setTimeout(r, 15000)); } };
const base = await run([...FAST, ...SLOW], {}); if (base.bad || base.code !== 0) { console.log('the tests fail without a planted bug:', JSON.stringify(base).slice(0, 600)); process.exit(1); }
const one = async ([i, b]) => { await calm(); const T = path.join(HERE, 'managed', `.sweep-${process.pid}-${i}`); try {
  mkdirSync(T, { recursive: true }); cpSync(path.join(HERE, 'contracts'), path.join(T, 'src'), { recursive: true }); const f = path.join(T, 'src', 'meter.compact'); let s = readFileSync(f, 'utf8');
  for (const k of ['', '2', '3']) { if (b['from' + k] === undefined) continue; if (s.split(b['from' + k]).length !== 2) return 'BROKEN: "from' + k + '" is not there once'; s = s.replace(b['from' + k], () => b['to' + k]); } writeFileSync(f, s);
  const c = await sh('compact', ['compile', '+0.37.0', '--skip-zk', f, path.join(T, 'build')]); if (c.e) return 'BROKEN: ' + String(c.err).replace(/\s+/g, ' ').slice(0, 220);
  const v = { METER_BUILD: path.join(T, 'build') }; let r = await run(FAST, v); if (!r.bad && !r.infra && !r.red.length && r.code === 0) r = await run(SLOW, v); let mine = ''; if (!r.bad && !r.infra && !r.red.length && r.code === 0) { r = await run(['planted'], v); mine = ', only by my own tests of a planted first state'; } if (r.bad) return r.bad; if (r.infra) return 'no verdict: the kit failed'; if (r.red.length) return `caught by ${r.red.length}${mine}` + (b.same ? '  (listed as no difference)' : ''); if (r.code !== 0) return 'no verdict: a test file died'; return b.same ? 'makes no difference: ' + b.same : 'ALIVE';
} finally { rmSync(T, { recursive: true, force: true }); } };
let look = 0; const next = todo.values(); await Promise.all(Array.from({ length: Math.min(4, cpus().length >> 1) }, async () => { for (const t of next) { const r = await one(t), line = `${t[0]}\t${t[1].name}\t${r}`; if (!/^(caught|makes)/.test(r)) look++; console.log(line); appendFileSync(LOG, line + '\n'); } }));
console.log(look ? `${look} to look at` : 'every planted bug was noticed'); process.exitCode = look ? 1 : 0;
