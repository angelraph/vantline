#!/usr/bin/env bash
# Deploy ScoreFeed to devnet with the WSL default wallet.
#   MSYS_NO_PATHCONV=1 wsl -d Ubuntu-24.04 --cd /mnt/c/Users/Admin/Desktop/Meridian -- bash scripts/deploy-devnet.sh
source "$(dirname "$0")/wsl-env.sh"
solana config set --url devnet >/dev/null
solana balance
solana program deploy target/deploy/scorefeed.so --program-id keys/scorefeed-keypair.json --with-compute-unit-price 1000 --max-sign-attempts 30
solana program show 5vNnUes8KDKVAsk3PpVkmhyJF9KBsGKPqwmbAbd62wf3
