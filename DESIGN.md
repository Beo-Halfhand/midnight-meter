# Meter 0.1 · the design

**What it is.** Eight people put amounts in and take them out during a round. At the end one question is answered in public: did the round reach the goal, yes or no. Nobody outside sees an amount. One named auditor sees them all.

**The example.** Eight pantry volunteers log cans for a week. Each can have at most 250 in. The goal is 750. The public learns "reached" or "not reached".

## Who may do what, and when

| Who | May | When |
|---|---|---|
| **Organiser** (one key) | open a round: name the 8 people, set `closeAt` and `proveBy` | when no round is running |
| **Each of the 8** | change their own amount, in or out, with one `change` call, as often as they like | before `closeAt` |
| **Auditor** (one key) | have the answer proven, once | from `closeAt`, before `proveBy` |
| **Anybody** | read the answer; another contract can too | always |

People get a new name every round, made from their secret. No amount carries over to the next round.

## The rules

- **One yes or no per round.** The proof works it out from the sealed amounts. The auditor can't choose it.
- **At least 5 people must have something in** when the round ends, or there is no answer.
- **Your own amount stays between 0 and the limit.** You can only take out what you put in this round. A change of 0 is allowed and looks like any other.
- **Every change needs new random bytes.** The contract refuses the same seal twice in a row. An older one coming back would show that the amount is the old one again.
- **Silence ends by itself.** No answer by `proveBy` means `unproven`, for ever. Nobody has to press a button. `unproven` is not a no.
- **An answer is final at once.** Nobody can object, because the proof does the sum.
- **The dates are fixed when the round opens.** At least 1 hour to put things in, at least 1 hour to prove, at most 60 days in all. Nobody can cancel a round, so a wrong date or name costs that round.
- **The goal is at least 2 times the limit plus 4, and at most 3 times the limit.** The limit is at least 10. The contract refuses other numbers.
- **All 8 places are filled when the round opens**, so the contract's part of every change costs the same and two in one block don't get in each other's way.

## The answer

The shape is `Verdict1.compact`, the same file that Inspector uses, another project of ours. So the same Payout pays on both. `about` is a code of the rules text, both keys, goal, limit, round number, the 8 names, both dates and this contract's address. It is also the id to ask for. `endsBy` is `proveBy`. `who` is always empty, because a round has no winner. An empty answer means: no such round here.

## What people can find out

**Everybody sees** the goal, the limit, the dates, the key codes, the 8 names, the answer, and **when each name made a change**. Not how much, and not which way, with one exception: a name's first change can't be a removal.

- **An answer says that at least 5 people had something in.** If only 5 names made a change, that is all 5.
- **No answer** means a silent auditor, a missing number, or fewer than 5 people. Under 5 names, everybody knows which.
- **Inside the goal's band the answer rules out no amount above 0 of anybody else,** for an outsider or for one of the 8 alone. It does make high or low amounts likelier.
- **Two who pool what they know can get close to the others' amounts, or hit them exactly.** With goal 750 reached by 5 people, two who had 1 each know that the others had 248 to 250.
- **A place can give a person away over the rounds,** if the names are always listed in the same order. The organiser should sort them; `lib/check.mjs` says when they aren't. Habits in timing can still do it.
- **Your proof server** gets everything a proof is made from: your secret, your amount and its random part. Use one of your own. The node you send through and the indexer you ask can see your internet address.
- **Whoever pays the fee of a change is a trace.** One wallet that pays for several people ties them together, and a wallet you use elsewhere ties you to that.
- **Asking the same steady amounts again**, against another goal or round after round, narrows the sum.

## What the contract can't stop

- **Nobody counts the cans.** Meter proves the sum of what people wrote down, not that it is true.
- **The auditor sees every amount** under its round name, and what they are given proves it to others too. **The organiser can know which name is whose.** Together they know everything. They must have different keys, but the contract can't see whether they are different people.
- **An organiser can fill places with their own keys** and learn about the few real people. Each person should know the other seven.
- **An auditor who gets the numbers early can steer.** With one of the 8 they can tip a close result before `closeAt`. So **hand your number over only after `closeAt`**, and leave a day or more to prove.
- **One person can spoil the answer** by not handing over their number and its random part, or by losing it (`lib/client.mjs` can work a lost one out again). So can a silent auditor, and the auditor knows the result first, so silence can be a choice: it turns "reached" into "no answer". A pot then goes back to the sponsor, and the next round waits for `proveBy`.
- **A lost key.** The organiser's and the auditor's can't be replaced: deploy a new Meter.

## Before you use one, or put money on a round

The deployer wrote it. `./round.sh check` looks at everything but point 4, for a round with a pot. `lib/check.mjs` does it as a library, also without a pot.

1. **The published code, and nobody who can change it.**
2. **A first state exactly as the published constructor makes it,** read from the deployment itself. The chain lets a deployer start with things already written, such as a round that never ends or a pot that says it was already paid, or with the right numbers in a form that the circuits can't read.
3. **The terms, the names, the dates and the address** are the ones you agreed on.
4. **Everybody recognises their own name,** and the keys belong to who you think. A new secret for every Meter keeps them unlinked.
5. **Put money in before `closeAt`.** After that, the auditor may already know the answer. The pot itself takes money until `proveBy`.

## What Ground Fault says

Ground Fault 0.2.0 on `designs/pantry.json`, before any code. Two findings, both accepted:

- **A total can come down to one person's amount** when others take theirs out. Accepted: no answer below 5 people with something in, and nothing carries over.
- **Everybody sees which round reached the goal.** Accepted: that is the one fact Meter is for.

It notes that timing is public, that the auditor sees each amount, and that it checks one round only. It calls goals from 2 times the limit plus 1 clean; it doesn't know that an answer means 5 people. A full count (`designs/band.py`) does, and moved that to plus 4.
