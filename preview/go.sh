#!/bin/zsh
# Keeps the runner going: starts it again after a crash or a lost line, stops when it says "all done" (0) or "stopped for good" (3).
# It has a limit: after 200 starts it stops and says so (9). The pauses grow to 10 minutes, so that is over a day. Money in a pot isn't
# lost then: start it again, or send refund or release yourself. A rehearsal gives up after 40.
[ -n "$SANDBOX" ] && [ "$SANDBOX" != 1 ] && { echo "SANDBOX can only be 1 or empty. Nothing done"; exit 3; }
cd ${0:A:h}; export LIVE=1; O=${SANDBOX:+sandbox/}; mkdir -p ${O}logs; MAX=${STARTS:-${${SANDBOX:+40}:-200}}; P=${PAUSE:-20}
for ((n=1; n<=MAX; n++)); do T=$SECONDS; nice -n 10 node run.mjs; c=$?; (( c == 0 || c == 3 )) && { echo "RUN ENDED: $c"; exit $c; }
  (( n == MAX )) && break; (( SECONDS - T > 600 )) && P=${PAUSE:-20}; echo "the runner left with $c, start $((n+1)) of at most $MAX in $P s"; sleep $P; [ -n "$PAUSE" ] || P=$(( P * 3 / 2 > 600 ? 600 : P * 3 / 2 )); done
echo "RUN ENDED: 9, after $MAX starts. Money may still be in the pots: look with ./status.sh"; exit 9
