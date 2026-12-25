#!/bin/zsh
# A round of your own on a chain on this computer. Test money, and you play all ten people. Only check can look at Preview, and it only
# reads there.
usage() { cat <<'U'
  ./round.sh new "what it is about"      sets everything up: a chain, both contracts, 8 people, the check, and 10 tNIGHT in the pot
      --limit 250                        the most one person can have in (at least 10)
      --goal 750                         from 2 times the limit plus 4, to 3 times the limit. Left out: 3 times the limit
      --amount 10                        tNIGHT in the pot
      --open 60 --prove 60               minutes for the amounts, and then for the auditor (at least 60 each)
      --no-money                         leaves the pot empty, so you or somebody else can check it first
      --winner mn_addr_undeployed1…      who gets the money if the goal is reached. Left out: an address made up for this round
  ./round.sh check <round.json>          before you put money or an amount in: is this round what the file says? Sends nothing. Also for Preview. YES is about paying
  ./round.sh fund                        checks again, then puts the money in (new does this by itself)
  ./round.sh put 3 50                    person 3 puts 50 in
  ./round.sh take 3 20                   person 3 takes 20 out
  ./round.sh fill 250 250 200 50 1       what persons 1, 2, 3 … should have in: one change for each who hasn't
  ./round.sh skip                        moves this chain's clock to the next date, so you don't wait an hour (--week: to the way back)
  ./round.sh prove                       the auditor, once the round has closed: reached or not
  ./round.sh pay                         anybody: sends the money where the answer says
  ./round.sh back                        anybody, a week after the last date: back to the sponsor, whatever the answer
  ./round.sh status                      where the round is, and what can happen next. Reads only
  ./round.sh down                        takes the chain away, and every round on it
  The commands work on your newest round. For an older one: --round 1
U
}
(( ${ROUND_DEPTH:=0} < 1 )) || { echo "round.sh was started by itself: stopped" >&2; exit 1; }; export ROUND_DEPTH=1
HERE=$PWD; cd ${0:A:h}; export SANDBOX=1; unset FRESH CRASH FORGE_HONEST; mkdir -p logs; keep() { [ -n "$(find logs/round-errors.log -size +1000k 2>/dev/null)" ] && mv logs/round-errors.log logs/round-errors.old.log; print -r -- "== $(date '+%m-%d %H:%M:%S')" >> logs/round-errors.log; }; no() { print -r -- "$1"; exit 1; }
HANGS="the chain on this computer is there but doesn't answer. Wait a minute and try again. If it stays like that: ./round.sh down, which also deletes its rounds"
docks() { docker info >/dev/null 2>&1 || no "Docker isn't running. Start it and try again"; }
proof() { preview/sandbox.sh alive || { echo "starting the proof server"; preview/sandbox.sh proof || exit 1; }; }
mine() { preview/sandbox.sh mine || no "the chain on this computer was started from another copy of this folder. Use that copy. Or take it away with ./round.sh down, and every round on it"; }
# every time, not only after a build: your build has the published keys, and the checker is the newest one
same() {
  (cd preview && shasum -a 256 -c ../published-keys.sha256 >/dev/null 2>&1) || no "your build of the contracts doesn't have the published keys (published-keys.sha256). If the contracts here are unchanged, delete managed and preview/managed and try again. Nothing done"
  for f in check client; do cmp -s lib/$f.mjs preview/lib/$f.mjs || cp lib/$f.mjs preview/lib/$f.mjs; done
}
# what every command needs once: packages, and the contracts built with your own compiler
build() {
  node -e 'const [a,b]=process.versions.node.split(".");process.exit(+a>22||(+a===22&&+b>=12)?0:1)' 2>/dev/null || no "this needs Node 22.12 or newer"
  if [ ! -f preview/managed/forger/keys/prove.verifier ]; then [ -f .local ] && . ./.local; compact compile +0.37.0 --version >/dev/null 2>&1 || no "the Compact compiler 0.37.0 isn't installed. Get it with: compact update 0.37.0 --no-set-default"; fi
  [ -f preview/node_modules/.done ] && [ -f preview/managed/forger/keys/prove.verifier ] || one
  [ -f preview/node_modules/.done ] || { echo "downloading packages (once)"; (cd preview && npm ci --no-audit --no-fund > ../logs/npm.log 2>&1) || no "npm failed, see logs/npm.log"; touch preview/node_modules/.done; }
  [ -f preview/managed/forger/keys/prove.verifier ] || { echo "building the contracts (once)"; GATE_SAY=3 ./gate.sh ./preview/prepare.sh 3>&1 > logs/build.log 2>&1 || no "the build failed, see logs/build.log"; }
  same
}
# one command at a time that sends something or moves the clock. The system frees this by itself when the command ends, however it ends
one() { zmodload zsh/system && : >> logs/.one && zsystem flock -t 0 logs/.one 2>/dev/null || no "another ./round.sh is at work here. Wait until it is done"; }
case $1 in
new) (( $# > 1 )) || { usage; exit 2; }
  docks; one; build
  if preview/sandbox.sh chain; then mine; proof; elif preview/sandbox.sh there; then no "$HANGS"
  else { docker image inspect midnightntwrk/midnight-node:2.1.101 >/dev/null 2>&1 && echo "starting a chain on this computer" || echo "starting a chain on this computer. Docker downloads about 1.7 GB first"; }; preview/sandbox.sh up 2> logs/chain.log | grep -v '^up$'; preview/sandbox.sh alive || no "the chain didn't start, see logs/chain.log. Before you try again: ./round.sh down"
    preview/sandbox.sh moves || echo "(this chain's clock can't be moved, so ./round.sh skip won't work here, and a round takes over an hour. Often the reason is that Docker can't see this folder: put it under your home folder, then ./round.sh down and new. Else see logs/chain.log)"; fi;;
put|take|fill|skip|prove|pay|back|status|fund) docks; [ -d preview/managed/payout ] || no 'no round yet. Start with: ./round.sh new "what it is about"'
  preview/sandbox.sh chain || { preview/sandbox.sh there && no "$HANGS"; no "there is no chain here any more, and its rounds went with it. ./round.sh new starts a new one"; }; mine; [ $1 = status ] || one; same; [ $1 = status ] || [ $1 = skip ] || proof
  [ $1 != skip ] || preview/sandbox.sh moves || no "this chain's clock can't be moved (see logs/chain.log from the start). Wait for the real time instead: ./round.sh status shows the dates";;
check) (( $# == 2 )) || { usage; exit 2; }; unset MIDNIGHT_PROOF_SERVER; F=$2; [[ $F == /* ]] || F=$HERE/$F; [ -d $F ] && no "that is a folder. The file is round.json in it"; [ -f $F ] || no "there is no such file"; build
  case $(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1])).network' $F 2>/dev/null) in undeployed) preview/sandbox.sh chain || no "COULD NOT CHECK, so pay nothing: this round is on the chain of one computer, and that chain isn't running here";; preview) unset SANDBOX;; *) no "COULD NOT CHECK, so pay nothing: this file is damaged or incomplete, or not a round file for a chain I know (undeployed or preview). Ask for it again";; esac
  keep; node preview/check-round.mjs $F 2>> logs/round-errors.log; e=$?; (( e == 0 )) && exit 0; (( e == 3 )) || echo "COULD NOT CHECK, so pay nothing. See logs/round-errors.log"; exit 1;;
down) (( $# == 1 )) || no "down takes no other words: it takes the whole chain away"; docks; one; [ -n "$(docker ps -aq --filter label=meter.chain)" ] || { echo "there is no chain of ours here"; exit 0; }; L=$(preview/sandbox.sh down); [ -z "$L" ] || no "still there: $L"; echo "the chain is gone, and every round on it. What stays: rounds/ with the test keys, and Docker's images"; exit 0;;
*) [ -z "$1" ] || [[ "$1" == (help|--help|-h) ]] || echo "I don't know that command. What I know:"; usage; [ -z "$1" ] || [[ "$1" == (help|--help|-h) ]]; exit $(( $? * 2 ));; esac
keep; node preview/round.mjs "$@" 2>> logs/round-errors.log; e=$?
(( e == 3 )) && exit 1   # it has said why
(( e )) && { echo "it stopped unexpectedly. See where the round is with ./round.sh status. More in logs/round-errors.log"; exit 1; }; exit 0
