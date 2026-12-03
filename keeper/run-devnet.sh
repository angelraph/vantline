#!/usr/bin/env bash
# Keeps the devnet keeper running: restarts it 10s after any exit.
cd "$(dirname "$0")"
while true; do
  # Optional settings that must stay out of git, such as DEVNET_RPC=https://... with an API key.
  if [ -f ../keys/devnet.env ]; then set -a; . ../keys/devnet.env; set +a; fi
  SPORTS="${SPORTS:-nba,nfl,soccer}" npx tsx src/main.ts --cluster devnet >> ../data/keeper-devnet.log 2>&1
  echo "[$(date -u +%T)] keeper exited ($?), restarting in 10s" >> ../data/keeper-devnet.log
  sleep 10
done
