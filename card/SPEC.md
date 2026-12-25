# SPEC — Meter 0.1, the pantry

## Purpose

Eight people put amounts in and take them out during a round. The public learns one yes or no per round: did the round reach the goal.

## Roles

| Role | Recognised by | Can |
|---|---|---|
| Organiser | `roleId(secret)` equals `terms.organiser` | open a round when none is running |
| Person | `nameOf(secret, round, contract)` equals `people[place]` | change their own amount before `closeAt` |
| Auditor | `roleId(secret)` equals `terms.auditor` | have the answer proven once, from `closeAt`, before `proveBy` |
| Anyone | no check | read the answer |

## Public ledger fields

| Field | Type | Written by | Why public |
|---|---|---|---|
| `terms` | `Terms`, sealed | constructor | the goal, the limit, the rules' code and both keys' codes |
| `number` | `Uint<64>` | `openRound` | which round is the latest |
| `live` | `Bytes<32>` | `openRound` | the id of the latest round |
| `rounds` | `Map<Bytes<32>, Round>` | `openRound`, `prove` | dates and the one answer of each round |
| `people` | `Map<Uint<8>, Bytes<32>>` | `openRound` | the 8 names of this round |
| `seals` | `Map<Uint<8>, Bytes<32>>` | `openRound`, `change` | a sealed amount per place |

## Private state

Each person keeps one secret, and per round their amount and its random part. The auditor keeps one secret and gets the 8 amounts and random parts off chain. The organiser keeps one secret.

## Circuits

| Circuit | Caller | Args | Effect | Asserts |
|---|---|---|---|---|
| constructor | deployer | `t: Terms` | fixes the terms | `organiser and auditor must be two keys`; `the limit per person must be at least 10`; `the goal must be at least 2 times the limit per person, plus 4`; `the goal must be at most 3 times the limit per person` |
| `openRound` | organiser | `who: Vector<8, Bytes<32>>, closeAt: Uint<64>, proveBy: Uint<64>` | writes names and dates, empties all places | `only the organiser`; `a round is running`; `closeAt must be at least an hour away`; `proveBy must be at least an hour after closeAt`; `a round can last 60 days at most`; `a name is empty`; `a name is there twice` |
| `change` | person | `place: Uint<8>` | seals the new amount | `no round has been opened`; `there are 8 places, 0 to 7`; `the round has closed`; `not your place in this round`; `nothing is sealed here yet`; `that is not what is sealed here`; `you can't take out more than you have in`; `that is over the limit per person`; `take new random bytes for every change` |
| `prove` | auditor | — | writes met or notMet | `only the auditor`; `no round has been opened`; `this round has its answer`; `the round is still open`; `too late to prove`; `an opening is not what is sealed at its place`; `fewer than 5 people have something in: no answer` |
| `outcome` | anyone, other contracts | `id: Bytes<32>` | returns the answer; changes nothing | `this round's record is not right` |

## Witnesses

| Witness | Returns | From private state |
|---|---|---|
| `secret` | `Bytes<32>` | the caller's own secret |
| `mine` | `Opening` | the amount and random part sealed at the caller's place |
| `step` | `[Boolean, Uint<64>]` | in or out, and how much |
| `fresh` | `Bytes<32>` | new random bytes |
| `openings` | `Vector<8, Opening>` | what the auditor was given |

## Privacy invariants

- Never on chain: a secret, an amount, a direction, or the random part of a seal. → `secret`, `mine`, `step`, `fresh`, `openings`

## Accepted leaks

- When each name made a change, and how many changes.
- Which round reached the goal: that is the one fact this meter is for (GF-L04).
- An answer also says that at least 5 people had something in (GF-L12).
- The auditor sees every amount. The organiser can know which name is whose.

## Out of scope

- A public total, more than 8 people, amounts that carry over, replacing a lost key, checking that the cans exist.
