#!/bin/zsh
# Meter without keys (tests), with keys (pots and ledger runs), Payout with keys, and an old-format key for run/check-run.mjs. One heavy step at a time (gate.sh)
cd ${0:A:h}; ./gate.sh ./compile.sh meter --skip-zk || exit 1
for b in meter payout; do OUT=managed/$b-keys ./gate.sh ./compile.sh $b || exit 1; done
./gate.sh compact compile +0.31.1 test/stand-in/old.compact managed/old-keys || exit 1
./gate.sh ./sizes.sh meter
