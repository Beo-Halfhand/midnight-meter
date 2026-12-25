#!/bin/zsh
# One heavy step at a time (a lock folder), and only while the 5-minute load is under 60. Then it runs the command, niced.
cd ${0:A:h} && [ -f .local ] && . ./.local; cd $OLDPWD
load() { if [ -r /proc/loadavg ]; then awk '{print int($2)}' /proc/loadavg; else /usr/sbin/sysctl -n vm.loadavg | awk '{print int($3)}'; fi; }
L=${0:A:h}/.lock; say() { echo "[gate] $1" >&${GATE_SAY:-2}; }
T=$SECONDS; old() { [ -f $L/pid ] && { ! kill -0 $(cat $L/pid) 2>/dev/null; return; }; [ -n "$(find $L -maxdepth 0 -mmin +1 2>/dev/null)" ]; }   # its owner is gone, or it never got one
until mkdir $L 2>/dev/null; do old && { rm -rf $L; continue; }; (( W++ )) || say "another heavy step runs in this folder, waiting"; (( SECONDS - T < 3600 )) || { say "still waiting after an hour, so this gives up. If nothing runs here, delete the folder .lock"; exit 1; }; sleep 3; done
echo $$ > $L/pid; trap 'rm -rf $L' EXIT; trap 'exit 130' INT TERM
w=0; while (( $(load) >= 60 )); do (( w++ == 0 )) && say "this computer is busy (load $(load), it has to be under 60), waiting"; (( w <= 360 )) || { say "still too busy after two hours, so this gives up"; exit 1; }; sleep 20; done
(( w )) && say "waited $((w*20)) s"
nice -n 10 "$@"
