#!/usr/bin/env bash
# Keeps the devnet keeper running: restarts it 10s after any exit.
cd "$(dirname "$0")"
while true; do
  SPORTS="${SPORTS:-nba,nfl}" npx tsx src/main.ts --cluster devnet >> ../data/keeper-devnet.log 2>&1
  echo "[$(date -u +%T)] keeper exited ($?), restarting in 10s" >> ../data/keeper-devnet.log
  sleep 10
done
