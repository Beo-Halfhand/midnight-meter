#!/bin/zsh
# Read only: is it alive, and where is every pot on the chain
cd ${0:A:h}; unset SANDBOX FRESH; P=$(cat state/run.pid 2>/dev/null); if [ -n "$P" ] && ps -o command= -p $P | grep -q run.mjs; then echo "running (process $P)"; else print -r -- "not running: $(grep 'RUN ENDED' logs/run.log | tail -1)"; fi
grep -vE "RPC-CORE|API/INIT|RUN ENDED|sync|restored|^ +at " logs/run.log | tail -1; node readback.mjs --short 2>/dev/null
