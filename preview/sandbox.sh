#!/bin/zsh
# A chain of your own on this computer: Midnight's dev preset, a node and an indexer (ports 29945 and 28089), and a proof server if none
# answers yet. Only this computer can reach them. Memory is capped, and they go first if Docker runs out.
# The node's clock can be moved forward (clock/shift.c, built here in a container, for ../round.sh skip). Without that the clock is the real one.
# up | proof (only the proof server) | down | alive | chain | there | mine | moves | room | status
(( ${METER_DEPTH:=0} < 4 )) || { echo "sandbox.sh keeps calling itself: stopped" >&2; exit 1; }; export METER_DEPTH=$((METER_DEPTH + 1))
D=${0:A:h}/sandbox; mkdir -p $D/clock; N=meter-node X=meter-indexer P=meter-proof; PV=9.0.2 L=(--label meter.chain=1); all() { docker ps -aq --filter label=meter.chain; }; PURL=${${MIDNIGHT_PROOF_SERVER:-http://127.0.0.1:6300}%/}; PP=${PURL##*:}; [[ $PP == <1-65535> ]] || { echo "MIDNIGHT_PROOF_SERVER must look like http://127.0.0.1:6300"; exit 1; }
case $1 in
up) R=$($0 room); (( ${R:-0} >= 900 )) || { echo "only ${R:-?} MB free in Docker's machine, and the chain needs 900. Not started"; exit 1; }
  for p in 29945 28089; do lsof -nP -iTCP:$p -sTCP:LISTEN >/dev/null && { echo "port $p is taken. If an old chain of ours is still there: ./round.sh down"; exit 1; }; done
  $0 proof || exit 1
  [ -f $D/clock/shift.so ] || { docker run --rm -i --memory 400m debian:bookworm-slim sh -c 'cat > /tmp/shift.c && { apt-get update -qq && apt-get install -y -qq --no-install-recommends gcc libc6-dev && gcc -shared -fPIC -O2 -o /tmp/shift.so /tmp/shift.c -ldl; } >&2 && cat /tmp/shift.so' < ${0:A:h}/clock/shift.c > $D/clock/shift.new && mv $D/clock/shift.new $D/clock/shift.so || rm -f $D/clock/shift.new; }
  # the chain is new, so what a wallet remembers of an older one is wrong
  for s in $D ${D}-fresh; do [ -f $s/state/wallet.json ] && mkdir -p $D/old && mv $s/state/wallet.json $D/old/wallet-$(date +%m%d-%H%M%S)-$RANDOM.json; done
  rm -f $D/clock/until; echo 0 > $D/clock/offset; echo 1 > $D/clock/speed; docker network create $L meter-devnet >/dev/null; C=(); [ -f $D/clock/shift.so ] && C=(-v $D/clock:/clock:ro -e LD_PRELOAD=/clock/shift.so)
  docker run -d --name $N $L --label meter.folder=$D --network meter-devnet --network-alias node --memory 1000m --memory-swap 1000m --cpus 1.5 --oom-score-adj 1000 -p 127.0.0.1:29945:9944 $C -e CFG_PRESET=dev -e SIDECHAIN_BLOCK_BENEFICIARY=04bcf7ad3be7a5c790460be82a713af570f22e0f801f6659ab8e84a52be6969e midnightntwrk/midnight-node:2.1.101 >/dev/null || exit 1
  for i in {1..60}; do curl -sf -m 5 http://127.0.0.1:29945/health >/dev/null && break; sleep 1; done
  docker run -d --restart on-failure:20 --name $X $L --network meter-devnet --memory 700m --memory-swap 700m --cpus 3 --oom-score-adj 1000 -p 127.0.0.1:28089:8088 -e RUST_LOG=info -e APP__APPLICATION__NETWORK_ID=undeployed -e APP__INFRA__NODE__URL=ws://node:9944 -e APP__INFRA__STORAGE__PASSWORD=indexer -e APP__INFRA__PUB_SUB__PASSWORD=indexer -e APP__INFRA__LEDGER_STATE_STORAGE__PASSWORD=indexer -e APP__INFRA__SPO_NODE__URL=ws://node:9944 -e APP__INFRA__SPO_NODE__BLOCKFROST_ID=dummy-not-using-spo -e APP__INFRA__SECRET=303132333435363738393031323334353637383930313233343536373839303132 midnightntwrk/indexer-standalone:4.4.101 >/dev/null || exit 1
  for i in {1..90}; do $0 alive && { echo up; exit 0; }; sleep 1; done; echo "the chain, its indexer or the proof server does not answer. Look: docker ps -a, docker logs $N"; exit 1;;
proof)
  if curl -sf -m 5 $PURL/health >/dev/null; then V=$(curl -s -m 5 $PURL/version); [ "$V" = $PV ] || { print -r -- "the proof server on port $PP says it is version ${(V)V[1,20]}, this needs $PV. Leave it alone and let me start one on another port: export MIDNIGHT_PROOF_SERVER=http://127.0.0.1:6399"; exit 1; }
  else [ -z "$(docker ps -q --filter label=meter.chain --filter name=^$P\$)" ] || { echo "our proof server is there but doesn't answer: it may be busy. Wait a minute and try again"; exit 1; }
    old=$(docker ps -aq --filter label=meter.chain --filter name=^$P\$); [ -z "$old" ] || docker rm -f $old >/dev/null 2>&1; docker run -d --name $P $L --memory 2000m --memory-swap 2000m --oom-score-adj 1000 -p 127.0.0.1:$PP:6300 midnightntwrk/proof-server:$PV >/dev/null || { echo "the proof server could not start"; exit 1; }; fi
  for i in {1..60}; do curl -sf -m 5 $PURL/health >/dev/null && exit 0; sleep 1; done; echo "the proof server doesn't answer on port $PP"; exit 1;;
there) docker ps -aq --filter name=^$N\$ | grep -q .;;
mine) [ "$(docker inspect $N --format '{{index .Config.Labels "meter.folder"}}' 2>/dev/null)" = "$D" ];;   # started from this folder, whose clock file it follows
moves) docker exec $N test -s /clock/shift.so 2>/dev/null;;
alive) $0 chain && curl -sf -m 5 $PURL/health >/dev/null;;
chain) curl -sf -m 5 http://127.0.0.1:29945/health >/dev/null && curl -sf -m 5 -X POST -H 'content-type: application/json' -d '{"query":"{ block { height } }"}' http://127.0.0.1:28089/api/v4/graphql | grep -q height;;
room) docker run --rm --entrypoint cat midnightntwrk/proof-server:$PV /proc/meminfo | awk '/MemAvailable/{print int($2/1024)}';;   # MB left in Docker's machine
down) ids=($(all)); (( $#ids )) && docker rm -f $ids >/dev/null 2>&1; nets=($(docker network ls -q --filter label=meter.chain)); (( $#nets )) && docker network rm $nets >/dev/null 2>&1; docker ps -a --filter label=meter.chain --format '{{.Names}}';;   # only what carries our label
*) docker ps --filter label=meter.chain --format '{{.Names}} {{.Status}}';; esac
