#!/bin/zsh
# Builds both contracts with their keys (unless they are there), puts the builds and the checker next to this folder's packages, and builds
# the forger: Meter with the checks on who you are and on what is sealed turned round, so that only a stranger with made-up numbers can prove
# it. Run it behind ../gate.sh, and again after every change in ../lib.
set -e; cd ${0:A:h}; for o in '' sandbox/ sandbox-fresh/; do P=$(cat ${o}state/run.pid 2>/dev/null || true); [ -n "$P" ] && ps -o command= -p $P | grep -q run.mjs && { echo "a run is alive (process $P)"; exit 1; }; done
for b in meter payout; do [ -d ../managed/$b-keys/keys ] || { rm -rf ../managed/.new-$b; OUT=managed/.new-$b ../compile.sh $b; rm -rf ../managed/$b-keys; mv ../managed/.new-$b ../managed/$b-keys; }; done
rm -rf managed; mkdir -p managed lib; trap 'rm -rf managed/forger' ZERR INT TERM; for b in meter payout; do cp -R ../managed/$b-keys managed/$b; done; cp ../lib/{check,client}.mjs lib/
T=managed/.src; cp -R ../contracts $T; F=$T/meter.compact
turn() { [ "$(grep -cF "$1" $F)" = 1 ] || { echo "not once: $1"; exit 1; }; node -e 'const fs=require("fs"),[f,a,b]=process.argv.slice(1);fs.writeFileSync(f,fs.readFileSync(f,"utf8").replace(a,()=>b))' $F "$1" "$2"; }
turn 'assert(roleId(secret()) == terms.auditor, "only the auditor");' 'assert(roleId(secret()) != terms.auditor, "forger");'
turn 'assert(nameOf(secret(), r.number, self) == people.lookup(p), "not your place in this round");' 'assert(nameOf(secret(), r.number, self) != people.lookup(p), "forger");'
turn 'assert(sealOf(o, place, n, self) == was, "an opening is not what is sealed at its place");' 'assert(sealOf(o, place, n, self) != was, "forger");'
SRC=preview/$F OUT=preview/managed/forger ../compile.sh forger; rm -rf $T
for b in meter payout; do for k in ../managed/$b-keys/keys/*.verifier; do cmp $k managed/$b/keys/${k:t}; done; done
for c in outcome openRound; do cmp managed/meter/keys/$c.verifier managed/forger/keys/$c.verifier; done
for c in change prove; do if cmp -s managed/meter/keys/$c.verifier managed/forger/keys/$c.verifier; then echo "the forger has the honest key for $c: it would prove nothing"; exit 1; fi; done
shasum -a 256 -c ../published-keys.sha256 >/dev/null || { echo "this build has other keys than the published ones (../published-keys.sha256)"; exit 1; }; echo "ready"
