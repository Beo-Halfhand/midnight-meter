#!/bin/zsh
# build, every test, then both runs on the ledger library. Each step waits its turn (gate.sh). Ends 0 only if everything passed
cd ${0:A:h}; mkdir -p logs; bad=0; ./build.sh || exit 1
# the tests of the whole check use the packages, the builds and the checker in preview/, like ./round.sh does
[ -f preview/node_modules/.done ] || { echo "downloading packages for preview/ (once)"; (cd preview && npm ci --no-audit --no-fund > ../logs/npm.log 2>&1) || { echo "npm failed, see logs/npm.log"; exit 1; }; touch preview/node_modules/.done; }
[ -f preview/managed/forger/keys/prove.verifier ] || ./gate.sh ./preview/prepare.sh > logs/prepare.log 2>&1 || { echo "the build for preview/ failed, see logs/prepare.log"; exit 1; }; cp lib/{check,client}.mjs preview/lib/
for f in test/*.test.mjs preview/story.test.mjs; do t=${${f:t}%.test.mjs}; ./gate.sh node --test --test-reporter=spec $f > logs/test-$t.log 2>&1 || bad=1; grep -E "✖|^ℹ (tests|pass|fail)|rror" logs/test-$t.log | tr '\n' ' ' | cut -c1-400; echo " <- $t"; done
./gate.sh node run/cases.mjs || bad=1; ./gate.sh node run/check-run.mjs || bad=1
(( bad )) && { echo "NOT EVERYTHING PASSED, see above and logs/"; exit 1; }; echo "EVERYTHING PASSED"
