# Meter 0.1

This project is built on the Midnight Network.

Eight people put amounts in and take them out during a round. At the end the public learns one thing: did they reach the goal together, yes or no. Not who gave what, and not the total.

**It ran on two Midnight test networks: on Preview on 2026-12-24, and on Preprod on 2026-12-27. It isn't ready for mainnet, and it has not run there.** On Preprod three of four rounds are over. The fourth waits until 2027-01-03 for [the way back after a week](#what-ran-on-preprod).

An organiser names the eight people and sets the goal and the dates. When the round has closed, each person gives their amount to one named auditor, who has the answer proven. The auditor can't choose the answer: the proof does the sum. A pot of money can wait for that answer and pay on it.

## Know this first

- **One script played all ten people** in every run so far: the eight, the organiser and the auditor. That tests the contracts. It says nothing about a real group.
- **The auditor sees every amount.** The organiser can know which name is whose. If those two are the same person, or friends, they know everything.
- **Everybody sees when a name makes a change,** and how often. Not how much, and not whether it went in or out. Only a first change can't be a removal.
- **Two of the eight who compare notes can get close to what the others gave,** and sometimes hit it exactly.
- **Nobody counts the cans.** Meter proves the sum of what people wrote down. It doesn't know if that is true.
- **One person can spoil a round** by not handing over their number. So can a silent auditor. Then there is no answer, and a pot goes back to its sponsor. The auditor knows the result before anybody else, so staying silent can be a choice. An auditor who gets numbers before the round closes can tip a close result together with one of the eight, so hand yours over only after that.
- **Fewer than 5 people with something in: no answer.** A yes or no from so few would say too much about each of them.
- **Whoever runs your proof server sees your key and your amount.** Run your own, as the command below does. The node and the indexer you use can see your internet address.
- **Paying the fee can give you away.** If one wallet pays for several people's changes, everybody can see they belong together.
- **Our runs don't prove the secrecy.** That rests on the design, the tests and the limits in [DESIGN.md](DESIGN.md). Nobody independent has audited it.
- **Dates, names and keys can't be changed** once a round is open. A lost key can't be replaced.
- **A network upgrade could shut every way out of a pot,** if Midnight stops accepting old contracts. So don't leave money in for long.
- **The command below works on a chain on your own computer only.** There is no command yet for a round on a public network, or for ten people on ten computers.

The rest of what it can't stop, and what people can find out, is in [DESIGN.md](DESIGN.md).

## Try it: a round of your own

You need [Docker](https://www.docker.com) (running, with 4 GB of memory), Node 22.12 or newer, and the [Compact tool](https://github.com/midnightntwrk/compact/releases) with compiler 0.37.0:

```sh
compact update 0.37.0 --no-set-default
```

Compact 0.38.0 builds the same keys, but the command here asks for 0.37.0. Compact 0.31.1 is too old for these contracts.

Then, in this folder:

```sh
./round.sh new "Cans for the pantry"
```

That starts a small Midnight chain on your computer, builds the contracts, deploys a Meter, opens a round for eight people, deploys a pot, checks it all, and puts 10 test tNIGHT in. The first time takes some minutes, because it downloads about 2 GB. After that it takes one to two minutes. This runs on a practice chain on your own computer. What's on it stays there, so you need no wallet and no faucet.

You play everybody. The quickest way to a payment, about three minutes:

```sh
./round.sh fill 250 250 200 50 1   # five people put something in: 751 together, and the goal is 750
./round.sh skip                    # moves the chain's clock to when the round closes
./round.sh prove                   # the auditor: reached
./round.sh pay                     # the winner has the money
```

A round is open for at least an hour, and the auditor has at least an hour after that. `skip` saves you the wait, because this chain's clock is yours to move. A real one isn't. `skip` moves every round on your chain, so play one at a time.

Were you stopped halfway? Look with `status` first. `fill` says what somebody should have in, so it can be repeated. `put` adds. After a stopped `skip`, another `skip` finishes that one and goes no further.

`./round.sh status` says where the round is and what can happen next. Its last lines show everybody's amounts. They come from this folder, not from the chain, and you see them only because you play everybody. `./round.sh down` takes the chain away again, and all its rounds.

One person at a time, and in any order:

```sh
./round.sh put 3 50     # person 3 puts 50 in
./round.sh take 3 20    # and takes 20 out again
```

Change the terms when you start a round:

```sh
./round.sh new "Hours for the garden" --limit 40 --goal 100 --amount 25 --open 120 --prove 90
```

`--limit` is the most one person can have in, at least 10. `--goal` must lie between 2 times the limit plus 4, and 3 times the limit: outside of that, an answer would say too much about one person. `--open` and `--prove` are minutes, at least 60 each. `--winner` takes an address of the local chain. Without it, one is made up. `./round.sh` alone lists everything.

| What happens | Who gets the money | When |
|---|---|---|
| the goal is reached | the winner | as soon as the auditor has proven it |
| the goal is missed | the sponsor, back | as soon as the auditor has proven it |
| no answer: a silent auditor, a missing number, or fewer than 5 people | the sponsor, back | after the auditor's time |
| nobody presses pay for a week after the last date | the sponsor can have it back with `./round.sh back`, also when the goal was reached | from then on |

Nothing moves by itself: somebody has to send the money on, and anybody can.

There is one chain per computer, and it belongs to the copy of this folder that started it. `down` works from every copy, and takes the chain away from all of them.

`./round.sh down` leaves the `rounds/` folder with the test keys, about 850 MB of packages and builds in this folder, and Docker's images. To get rid of the rest, delete this folder, and the images with `docker rmi midnightntwrk/midnight-node:2.1.101 midnightntwrk/indexer-standalone:4.4.101 midnightntwrk/proof-server:9.0.2 debian:bookworm-slim` (about 1.7 GB, unless something else of yours uses them). The Compact compiler is yours to keep.

The scripts need zsh. Tried on a Mac with an Apple chip, not on Linux.

## Before you put money on somebody else's round

Whoever sets up a round gets a file, `rounds/1/round.json`. It holds the words, the goal, the dates, the eight names, the addresses and the two contracts, and no key and no amount of anybody. Ask for that file and no other. Then:

```sh
./round.sh check round.json
```

**If the round is yours: give away `round.json` and nothing else.** Not the folder, not `keys.json`, not `journal.jsonl`, and not what `status` prints. Those hold the secrets or every amount.

The check reads both contracts and both deployments from the chain, and compares them with the file and with the contracts you built yourself. It also tries out, on your computer, whether the pot would take the money. The last lines are the answer: YES, NO, NOT YET (the words are missing in the file), TOO LATE, or COULD NOT CHECK. Only YES ends with exit code 0, also a YES with a WATCH OUT above it. YES is about paying: once the pot has its money it says TOO LATE and how much the pot really holds, and then, until 15 minutes before the closing, tells one of the eight whether the round is in order. It sends nothing, and it says until when a YES holds. The file can come from the other side, so read what it prints: is that what you agreed on? A YES is for the pot it names and no other.

A file with anything extra in it, or anything twice, gets no YES. Words can promise what the contract doesn't do, and no computer can judge that: read them next to the lines below them. It warns about hidden characters and about many letters that only look like others, but no list of those is complete. If a word or a number matters, type it yourself and compare.

It believes the indexer it asks: on Preview that is Midnight's public one. If that shows no block from the last three minutes, or your clock is wrong, you get COULD NOT CHECK. It can't tell who is behind a name or a key. An organiser could fill places with keys of their own. So ask the eight, some other way, whether each finds their own name in the list, and ask who the auditor is.

**Money that goes back goes to the sponsor's address, not to whoever paid it in.** So pay in only if that address is yours, or belongs to somebody you trust.

You can't pay from the file yet: `./round.sh fund` pays only into pots that were set up in this folder.

To practise, set up a round and leave the pot empty: `./round.sh new "Hours for the garden" --no-money`, then `check`, then `./round.sh fund`. The files of our three Preview rounds work too, and end with TOO LATE because those pots are done. Their words aren't in the files, so it says ONLY A CODE: `./round.sh check evidence/preview-1224/reached.json`.

The words themselves aren't on the chain. What is there is the SHA-256 of the words followed by 32 random bytes, `salt` in the file.

## What ran on Preprod

Four rounds, each with a pot of 10 tNIGHT. Three ended as designed, and their pots are empty now. **The fourth is not over.**

| Round | What the people did | The answer | Who got the tNIGHT | Payment | Block |
|---|---|---|---|---|---|
| reached | 7 changes by 6 people, one of whom took it all out again. 751 in, from 5 | reached | the winner | `59b3441c5dd619cdbe3bd7e5b320922b83cd5359e70fa6de1b9611dd3f8396b7` | 4019339 |
| missed | 5 changes, 749 in | not reached | the sponsor, back | `0b461cd4d5837e6c78ffe206fd3fb269235a3e964754f082dcc41a034076b3eb` | 4019166 |
| silent | 2 changes, and an auditor who never came | none | the sponsor, back | `53ae1de0d79d4d94ad2a884287a6dfbde6236f6b5b4988419b11b2c1864035c3` | 4020543 |
| the week | 5 changes, an auditor who never came, and nobody presses pay | none | **nobody yet.** From 2027-01-03 it can go back to the sponsor | not yet | |

We also sent four forgeries: a change by a stranger, an honest change with part of its proof wiped, and twice a made-up "reached" by a stranger. Preprod's node refused all four (`1010 Invalid Transaction, Custom error: 115`). A refused transaction leaves nothing on the chain, so for these you have only our word. The same goes for 751 and 749: the chain shows no amounts.

The run has taken 40 transactions and 49.403 DUST so far. [All 40, and the eight contracts](evidence/preprod-1227/transactions.md), are in `evidence/`.

To look a payment up, put its hash behind `https://midnight-preprod.subscan.io/extrinsic/0x`. Dates here are Pacific time and Subscan shows UTC, so some of them say 2026-12-28 there. Midnight's own public indexer for Preprod is switched off, so the `curl` line further down works for Preview only, and `./round.sh check` can't read Preprod yet.

## What passed on Preview

Three rounds, each with a pot of 10 tNIGHT. All ended as designed, and the pots are empty now.

| Round | What the people did | The answer | Who got the money | Payment | Block |
|---|---|---|---|---|---|
| reached | 7 changes by 6 people, one of whom took it all out again. 751 in, from 5 | reached | the winner | `76b20690157daa66e6923d96815490edf6a879b7ffcfbaf470c394cee9b41c95` | 687299 |
| missed | 5 changes, 749 in | not reached | the sponsor, back | `270fc32249e01d84126c03d64b5104d90a0f540652ad1afcf6c4853bcdd7c215` | 687343 |
| silent | 2 changes, and an auditor who never came | none | the sponsor, back | `4efe0fb551e226fdd434e8513715da2cd2529feb49dc43e793e2482ea72b69d9` | 687972 |

The amounts are in `preview/story.mjs`, because we played everybody. The chain shows none of them, so 751 and 749 are our word.

The way back after a week has not run on Preview, and on Preprod it is still waiting. So far it has only run on a [local chain whose clock we moved](evidence/local-1224/way-back.txt), there also after a goal that was reached.

We also sent three forgeries: a change by a stranger, an honest change with part of its proof wiped, and a made-up "reached" by a stranger. Preview's node refused all three (`1010 Invalid Transaction, Custom error: 115`). A refused transaction leaves nothing on the chain, so for these three you have only our word.

The run took 32 transactions and 37.255 DUST. [All 32](evidence/preview-1224/transactions.md), and [the six contracts and what we read back](evidence/preview-1224/readback.txt), are in `evidence/`.

Look a payment up yourself:

```sh
curl -s https://indexer.preview.midnight.network/api/v4/graphql -H 'content-type: application/json' \
  -d '{"query":"{ transactions(offset:{hash:\"76b20690157daa66e6923d96815490edf6a879b7ffcfbaf470c394cee9b41c95\"}) { block { height } ... on RegularTransaction { transactionResult { status } unshieldedCreatedOutputs { owner value } } } }"}'
```

`10000000` is 10 tNIGHT: the chain counts in millionths. For a payment on your own chain, use `http://127.0.0.1:28089/api/v4/graphql` and the transaction that `pay` prints.

## What is in here

| File | What it is |
|---|---|
| [DESIGN.md](DESIGN.md) | Who may do what and when, what people can find out, what it can't stop. Read this before you use it |
| [INTERFACE.md](INTERFACE.md) | Every circuit, witness, field and refusal |
| `contracts/meter.compact` | The contract |
| `contracts/payout.compact`, `contracts/Verdict1.compact` | One pot, and the shape of an answer it pays on. Inspector, another project of ours, uses the same two files |
| `published-keys.sha256` | The key of every circuit. Your build must give the same ones, and `./round.sh` stops if it doesn't |
| `lib/check.mjs` | The check behind `./round.sh check`, as a library |
| `lib/client.mjs` | Helpers for the people: sorted names, random bytes you can work out again, no early hand-over |
| `round.sh`, `preview/round.mjs` | The command above |
| `preview/` | Also the program that did the Preview run, and the tool that moves the local chain's clock. You don't need them for a round of your own |
| `card/`, `designs/` | The privacy card, the settings the design was checked with, and how the goal's limits were found |

## Tests

```sh
npm ci
compact update 0.31.1 --no-set-default   # one test wants a key in the old format
./all.sh                                 # builds everything, all tests, two runs on Midnight's ledger library
```

Some of the tests run the whole check on rounds and pots that lie and on 77 changed files, against a stand-in for the chain.

This needs a proof server 9.0.2 on port 6300. `./round.sh new` starts one if there is none. `./gate.sh node sweep.mjs` plants bugs in the contract and checks that the tests notice them; it takes much longer.

The runs on the ledger library don't check contract proofs: that library accepts a damaged one. Only a real node shows that a forged answer is refused, which is why the runs on Preview and Preprod tried it.

## Licence

[Apache 2.0](LICENSE). Made by Beo Halfhand, [halfhand.dev](https://halfhand.dev).
