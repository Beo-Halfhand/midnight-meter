# Meter 0.1 · the interface

`DESIGN.md` says what must happen. This page only names things. Where the two seem to differ, the design wins; write it down.

Build: `managed/meter-keys` (a folder `compact compile` wrote, with keys). Payout, the pot: `managed/payout-keys`. Times are seconds since 1970, `bigint`. Codes and secrets are `Uint8Array(32)`. An amount is a `bigint`, `Uint<64>`.

## Deploy

`args: [terms]`, `terms = { rules, organiser, auditor, goal, maxEach }`. `organiser` and `auditor` are `roleId(secret)`.

## Circuits

| Circuit | Arguments | Witnesses it asks |
|---|---|---|
| `openRound` | `who` (array of 8 names, by place; sort them, so a place says nothing about a person), `closeAt`, `proveBy` | `secret` |
| `change` | `place` (0 to 7) | `secret`, `mine`, `step`, `fresh` |
| `prove` | none | `secret`, `openings` |
| `outcome` | `id` | none. Returns `{ about, answer, who, final, endsBy }` |

A witness gets `{ privateState }` and returns `[privateState, value]`:

| Witness | Value |
|---|---|
| `secret` | the caller's secret |
| `mine` | `{ nonce, amount }`: what is sealed at my place now. Before my first change: amount `0n`, any nonce |
| `step` | `[takeOut, howMuch]`, a boolean and a `bigint` |
| `fresh` | 32 new random bytes, never used before (`lib/client.mjs` makes them so that a lost one can be worked out again). After the change, `mine` is `{ nonce: these bytes, amount: the new amount }` |
| `openings` | array of 8 `{ nonce, amount }`, by place. For a place without any change the contract doesn't look at it |

Pure circuits (`module.pureCircuits`): `roleId(secret)`, `nameOf(secret, number, contractAddressBytes)`, `sealOf(opening, place, number, contractAddressBytes)`, `peopleOf(who)`, `aboutOf(terms, number, peopleOf(who), closeAt, proveBy, contractAddressBytes)`, `checkTerms(terms)` (throws when they are not allowed).

## Public ledger

`terms`, `number` (latest round, 0 before the first), `live` (its `about`), `rounds` (map: `about` to `{ number, people, closeAt, proveBy, answer }`), `people` (map: place to name), `seals` (map: place to sealed amount, all zero = no change yet).

`answer`: 0 none, 1 met, 2 notMet, 3 unproven. In `rounds` it is never 3; `outcome` says that by the clock.

## What a refusal says

`only the organiser` · `a round is running` · `closeAt must be at least an hour away` · `proveBy must be at least an hour after closeAt` · `a round can last 60 days at most` · `a name is empty` · `a name is there twice` · `no round has been opened` · `there are 8 places, 0 to 7` · `the round has closed` · `not your place in this round` · `nothing is sealed here yet` · `that is not what is sealed here` · `you can't take out more than you have in` · `that is over the limit per person` · `take new random bytes for every change` · `only the auditor` · `this round has its answer` · `the round is still open` · `too late to prove` · `an opening is not what is sealed at its place` · `fewer than 5 people have something in: no answer` · `organiser and auditor must be two keys` · `the limit per person must be at least 10` · `the goal must be at least 2 times the limit per person, plus 4` · `the goal must be at most 3 times the limit per person` · `this round's record is not right`

## Payout, in short

`args: [{ bytes: meterAddressBytes }, id, about, amount, beneficiary, sponsor, backstopAt]`; for a Meter round `id` and `about` are the same code, the round's `about`. Addresses are `{ bytes }`. Circuits without arguments: `fund` (takes the exact amount, once, only while the round has no answer and `proveBy` hasn't come), `release` (answer final and met: pays the beneficiary), `refund` (final and notMet or unproven: pays the sponsor), `backstop` (from `backstopAt`: pays the sponsor). `backstopAt` is at least 7 days after `endsBy` and at most 400 days away. Refusals: `this pot has had its money` · `the answer is about another question` · `there is already an answer, or the time to answer is over` · `the time to answer is over` · `backstopAt must be at least 7 days after the last possible answer` · `backstopAt is more than 400 days away` · `the answer is not final` · `the answer is not met` · `the answer is not against paying` · `there is no money in this pot` · `backstopAt has not come yet` · `the answer names a winner, and this pot has one beneficiary` · `the amount must be above zero` · `the pot must say what the answer is about` · `the beneficiary and the sponsor must be two addresses` · `an address is empty`

Public ledger: `judge` (the Meter), `caseId` and `about` (both the round's `about`), `amount`, `beneficiary`, `sponsor`, `backstopAt`, all fixed, and `state`: 0 waiting, 1 funded, 2 paid, 3 refunded. Pure circuit: `checkSetup(amount, about, beneficiary, sponsor)`.
