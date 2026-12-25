// shared by my own tests: a Meter with keys, eight people and an auditor who gets everything
import { execFileSync } from 'node:child_process'; import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'; import path from 'node:path';
import { makeWorld, bytes32, loadBuild, removeOnExit } from './sim.mjs';
export const M = new URL('../managed/', import.meta.url).pathname, BUILD = process.env.METER_BUILD ?? `${M}meter`, H = 3600n, Z = { nonce: new Uint8Array(32), amount: 0n };
export const W = { secret: ({ privateState: p }) => [p, p.sk], mine: ({ privateState: p }) => [p, p.at ?? Z], step: ({ privateState: p }) => [p, p.step], fresh: ({ privateState: p }) => [p, p.nonce], openings: ({ privateState: p }) => [p, p.all] };
export const honest = await loadBuild(BUILD), P = honest.pureCircuits;
export const cast = () => { const org = { sk: bytes32() }, aud = { sk: bytes32() }; return { org, aud, ppl: Array.from({ length: 8 }, () => ({ sk: bytes32() })), terms: { rules: bytes32(), organiser: P.roleId(org.sk), auditor: P.roleId(aud.sk), goal: 750n, maxEach: 250n } }; };
export const names = (d, w, n = 1n) => d.ppl.map((p) => P.nameOf(p.sk, n, w.self));
export async function meter() { const d = cast(); d.w = await makeWorld({ build: BUILD, witnesses: W, args: [d.terms] }); return d; }
export async function opened() { const d = await meter(); await d.w.call(d.org, 'openRound', names(d, d.w), d.w.now + 2n * H, d.w.now + 4n * H); return d; }
export const step = (p, by, out = false) => ({ ...p, nonce: bytes32(), step: [out, by] });
export async function put(d, i, by, out = false) { const s = step(d.ppl[i], by, out); await d.w.call(s, 'change', BigInt(i)); d.ppl[i].at = { nonce: s.nonce, amount: (d.ppl[i].at?.amount ?? 0n) + (out ? -by : by) }; }
export const auditor = (d, all = d.ppl.map((p) => p.at ?? Z)) => ({ ...d.aud, all });
/** Compile a changed contract (all of `changes` must apply once), without keys. */
export async function changed(kind, changes) { const dir = removeOnExit(path.join(M, `.${kind}-${process.pid}`)); mkdirSync(dir, { recursive: true }); cpSync(`${M}../contracts`, `${dir}/src`, { recursive: true }); let s = readFileSync(`${dir}/src/meter.compact`, 'utf8');
  for (const [a, b] of changes) { if (s.split(a).length !== 2) throw new Error(`[kit-infra] the change no longer applies: ${a.slice(0, 60)}`); s = s.replace(a, () => b); } writeFileSync(`${dir}/src/meter.compact`, s);
  try { execFileSync('compact', ['compile', '+0.37.0', '--skip-zk', `${dir}/src/meter.compact`, `${dir}/out`], { stdio: 'pipe' }); } catch (e) { throw new Error('[kit-infra] ' + String(e.stderr).slice(0, 400)); }
  return loadBuild(`${dir}/out`); }
