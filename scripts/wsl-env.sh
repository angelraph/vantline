#!/usr/bin/env bash
# Source inside WSL. Devnet only accepts SBPFv3 deployments (SIMD-0500), so builds use the
# Agave 4.x cargo-build-sbf with --arch v3. Override with SOL_VERSION / SBF_TOOLS / SBF_ARCH.
set -e
SOL_VERSION="${SOL_VERSION:-4.1.2}"
SOL_REL="$HOME/.local/share/solana/install/releases/$SOL_VERSION"
if [ -d "$SOL_REL/solana-release/bin" ]; then SOL_BIN="$SOL_REL/solana-release/bin"; else SOL_BIN="$SOL_REL/bin"; fi
export PATH="$SOL_BIN:$HOME/.cargo/bin:$HOME/.avm/bin:/usr/local/bin:/usr/bin:/bin"
export SBF_TOOLS="${SBF_TOOLS:-v1.57}"
export SBF_ARCH="${SBF_ARCH:-v3}"
cd "$(dirname "${BASH_SOURCE[0]}")/.."
