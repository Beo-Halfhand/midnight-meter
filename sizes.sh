#!/bin/zsh
# rows and class per circuit, by the compiler's own counter, on a copy
set -eu; cd ${0:A:h}; V=${V:-0.37.0}; [ -f .local ] && . ./.local; Z=$(ls ${COMPACT_DIRECTORY:-$HOME/.compact}/versions/$V/*/zkir-v3 | head -1)
for n in "$@"; do t=$(mktemp -d); cp managed/$n/zkir/*.zkir $t/; nice -n 10 $Z mock-compile-many $t 2>&1 | sed -nE 's/.*circuit "([^"]+)" \(k=([0-9]+), rows=([0-9]+)\).*/\1 \2 \3/p' | awk -v n=$n '{printf "%-26s %-14s k=%d rows=%6d %5.1f%%\n", n,$1,$2,$3,100*$3/(2^$2)}'; rm -rf $t; done
