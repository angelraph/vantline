#!/usr/bin/env bash
# Build the ScoreFeed program + IDL inside WSL. Build output goes to the Linux filesystem
# (much faster than /mnt/c), then artifacts are copied back into target/.
#   MSYS_NO_PATHCONV=1 wsl -d Ubuntu-24.04 --cd /mnt/c/Users/Admin/Desktop/Meridian -- bash scripts/build-program.sh
source "$(dirname "$0")/wsl-env.sh"
REPO="$(pwd)"
WORK="$HOME/vantline-build"
mkdir -p "$WORK"
rsync -a --delete --exclude target --exclude node_modules --exclude apps --exclude .git \
  "$REPO/programs" "$REPO/Cargo.toml" "$REPO/Anchor.toml" "$REPO/.cargo" "$WORK/"
cd "$WORK"
# Resolve dependency versions compatible with the platform-tools Rust (MSRV-aware lockfile).
rm -f Cargo.lock && cargo generate-lockfile
# blake3 >=1.8 pulls digest 0.11 / block-buffer 0.12 (edition 2024); keep the edition-2021 line.
cargo update -p blake3 --precise 1.5.5 || true
SKIP_IDL="${SKIP_IDL:-0}"
(cd programs/scorefeed && cargo-build-sbf --tools-version "$SBF_TOOLS" --arch "$SBF_ARCH" --sbf-out-dir "$WORK/target/deploy")
mkdir -p target/idl target/types
anchor idl build -p scorefeed -o target/idl/scorefeed.json -t target/types/scorefeed.ts
mkdir -p "$REPO/target/deploy" "$REPO/target/idl" "$REPO/target/types" "$REPO/packages/config/idl"
cp target/deploy/scorefeed.so "$REPO/target/deploy/"
cp target/idl/scorefeed.json "$REPO/target/idl/"
cp target/idl/scorefeed.json "$REPO/packages/config/idl/"
cp target/types/scorefeed.ts "$REPO/target/types/"
ls -la "$REPO/target/deploy" "$REPO/target/idl"
