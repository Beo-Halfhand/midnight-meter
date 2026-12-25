#!/bin/zsh
# compile.sh <name> [extra flags]   contracts/<name>.compact -> managed/<name>. V=0.38.0 tries another compiler version.
# The compiler comes from the Compact tool's own folder, or from COMPACT_DIRECTORY
set -eu
cd ${0:A:h}; V=${V:-0.37.0}; n=$1; shift; [ -f .local ] && . ./.local
nice -n 10 compact compile +$V "$@" ${SRC:-contracts/$n.compact} ${OUT:-managed/$n}
