#!/bin/zsh
# The Preview run of 2026-12-24 was started with an earlier version of this. You don't need it for a round of your own (that is ../round.sh).
#   ./start.sh --check  looks and sends nothing · ./start.sh --go  starts it
# The run gets a session of its own, so it goes on when its window closes. --go again after a restart of the computer is
# safe: it goes on from its journal and the chain, and a second runner refuses to work. Log: logs/run.log
[ -n "$SANDBOX" ] && { echo "SANDBOX is set here, so it isn't clear which chain you mean. Nothing done"; exit 2; }
cd ${0:A:h}; unset FRESH CRASH FORGE_HONEST LIMIT STARTS PAUSE; PORT=47207 LOG=logs/run.log; bad=0; mkdir -p logs
say() { if [ "$1" = 0 ]; then print -r -- "ok    $2"; else print -r -- "STOP  $2"; bad=1; fi }
alive() { lsof -nP -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1; }
check() { alive && { echo "it is already running. Look with ./status.sh"; exit 0; }
  curl -sf -m 5 ${MIDNIGHT_PROOF_SERVER:-http://127.0.0.1:6300}/health >/dev/null; say $? "the proof server answers"
  G=$(git status --porcelain --untracked-files=no .. 2>&1) && [ -z "$G" ]; say $? "nothing changed since the last commit ($(git log -1 --format=%h))"
  shasum -a 256 -c ../published-keys.sha256 >/dev/null 2>&1; say $? "the built contracts have the published keys"
  cmp -s ../lib/check.mjs lib/check.mjs && cmp -s ../lib/client.mjs lib/client.mjs; say $? "the run uses the newest checker"
  ! grep -q '"is":"STOP"' state/journal.jsonl 2>/dev/null; say $? "no earlier run has stopped for good"
  B=$(perl -e 'alarm 900; exec @ARGV' node balance.mjs 2>/dev/null | grep "tNIGHT" | tail -1); N=$(echo "$B" | sed -n 's/.*tNIGHT \([0-9]*\).*/\1/p'); if grep '"step":"fund"' state/journal.jsonl 2>/dev/null | grep -qv '"is":"refused"'; then say 0 "it goes on where it was: ${N:-?} tNIGHT in the wallet, the rest is in pots"; else [ "${N:-0}" -ge 30 ]; say $? "the wallet holds ${N:-?} tNIGHT, it needs 30"; fi; }
echo "network: Midnight Preview"
case $1 in
--check) check; (( bad )) && exit 1; echo "ready. Nothing was sent";;
--go) check; (( bad )) && { echo "not started"; exit 1; }
  KEEP=; command -v caffeinate >/dev/null && KEEP="caffeinate -i"
  perl -MPOSIX -e 'exit if fork; POSIX::setsid(); exec @ARGV' /bin/zsh -c "exec $KEEP ./go.sh >> $LOG 2>&1 < /dev/null"
  for i in {1..20}; do sleep 1; alive && { echo "started. It goes on when this window closes. Look with ./status.sh"; exit 0; }; done; print -r -- "it did not start: $(tail -1 $LOG)"; exit 1;;
*) echo "use --check or --go"; exit 2;; esac
