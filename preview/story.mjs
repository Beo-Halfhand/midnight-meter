// Who does what next in one case, worked out from the chain and from which changes landed. Pure: no network, no memory. The same place
// always gives the same next step, so a runner that starts again goes on where the chain is.
export const H = 3600, DAY = 86400, ANSWER = ['none', 'met', 'notMet', 'unproven'], POT = ['waiting', 'funded', 'paid', 'refunded'], GOAL = 750, MAX = 250;
/** changes: [person, how many, take out?]. The auditor of `silent` never comes. */
export const CASES = {
  reached: { auditor: true, changes: [[0, 250], [1, 250], [2, 200], [3, 50], [5, 10], [4, 1], [5, 10, true]] },   // 751 from exactly 5 people; the sixth took it all out again
  missed: { auditor: true, changes: [[0, 249], [1, 249], [2, 249], [3, 1], [4, 1]] },                              // 749
  silent: { auditor: false, changes: [[0, 250], [1, 100]] },
};
export const EDGE = 60, LATE = 240, FUND = 900;   // wait this long after a date before acting on it; don't start something that has less than this left. Money goes in only while its transaction (it lives 10 minutes) can't outlive the round
/** f: { answer, state } as the chain numbers them, k: which change is next (undefined = none left), t: { closeAt, proveBy } in seconds, now: the chain's clock */
export function next(plan, f, k, t, now) {
  if (POT[f.state] === 'paid' || POT[f.state] === 'refunded') return { do: 'done' };
  if (POT[f.state] === 'waiting') return f.answer === 0 && now < t.closeAt - FUND ? { do: 'fund' } : { do: 'stuck', why: 'no money went in while the round was open' };
  if (f.answer === 1) return { do: 'release' }; if (f.answer === 2 || now >= t.proveBy + EDGE) return { do: 'refund' };
  if (k !== undefined && now < t.closeAt - LATE) return { do: 'change', k };
  if (plan.auditor && now < t.proveBy - LATE) return now >= t.closeAt + EDGE ? { do: 'prove' } : { do: 'wait', until: t.closeAt + EDGE };
  return { do: 'wait', until: t.proveBy + EDGE };
}
