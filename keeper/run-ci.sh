#!/usr/bin/env bash
# One keeper run on GitHub Actions (see .github/workflows/keeper.yml).
# Restores the encrypted state from refs/keeper/state, runs the keeper for RUN_MINUTES, and saves
# the state back every two minutes and once more at the end. The state lives outside refs/heads so
# hosts that deploy every branch (Vercel) never see it; the old keeper-state branch is read only if newer.
set -uo pipefail
cd "$(dirname "$0")"
: "${DATA_DIR:?}" "${KEYS_DIR:?}" "${STATE_KEY:?}"
mkdir -p "$DATA_DIR" "$KEYS_DIR"
ENC="$RUNNER_TEMP/state.enc"

STATE_REF=refs/keeper/state
git fetch -q origin "+$STATE_REF:$STATE_REF" 2>/dev/null
git fetch -q origin "+refs/heads/keeper-state:refs/remotes/origin/keeper-state" 2>/dev/null
src=
for r in "$STATE_REF" refs/remotes/origin/keeper-state; do
  git rev-parse -q --verify "$r" >/dev/null || continue
  if [ -z "$src" ] || [ "$(git log -1 --format=%ct "$r")" -gt "$(git log -1 --format=%ct "$src")" ]; then src=$r; fi
done
if [ -n "$src" ]; then
  echo "restoring from $src"
  git show "$src:state.enc" | base64 -d | openssl enc -d -aes-256-cbc -pbkdf2 -pass env:STATE_KEY | tar xz -C "$DATA_DIR"
  echo "restored state: $(ls "$DATA_DIR" | tr '\n' ' ')"
fi
npx tsx src/boot.ts

save() {
  tar czf - -C "$DATA_DIR" --exclude='*.lock' --exclude='events-*' --exclude='*.tmp' . \
    | openssl enc -aes-256-cbc -pbkdf2 -salt -pass env:STATE_KEY | base64 -w0 > "$ENC" || return
  local blob tree commit
  blob=$(git hash-object -w "$ENC")
  tree=$(printf '100644 blob %s\tstate.enc\n' "$blob" | git mktree)
  commit=$(GIT_AUTHOR_NAME=vantline-keeper GIT_AUTHOR_EMAIL=keeper@vantline.invalid GIT_COMMITTER_NAME=vantline-keeper GIT_COMMITTER_EMAIL=keeper@vantline.invalid git commit-tree "$tree" -m "keeper state")
  for try in 1 2 3; do
    git push -q -f origin "$commit:$STATE_REF" && return
    sleep $((try * 5))
  done
  echo "state push failed"
}

# Each run queues its successor when it starts. If GitHub ever drops that queued run, queue another,
# so the chain never depends on the watchdog's schedule (GitHub sometimes skips scheduled runs).
successor() {
  [ -n "${GH_TOKEN:-}" ] && [ -n "${GITHUB_RUN_ID:-}" ] || return 0
  local n
  n=$(gh run list --repo "$GITHUB_REPOSITORY" --workflow keeper.yml --limit 10 --json databaseId,status \
    -q "[.[] | select(.status != \"completed\" and .databaseId != $GITHUB_RUN_ID)] | length" 2>/dev/null) || return 0
  if [ "$n" = "0" ]; then
    echo "no next run queued: queuing one"
    gh workflow run keeper.yml --repo "$GITHUB_REPOSITORY" --ref "${GITHUB_REF_NAME:-main}" || true
  fi
}

timeout --signal=TERM "${RUN_MINUTES:-345}m" npx tsx src/main.ts --cluster devnet &
KEEPER=$!
# Mainnet runs player pools only: users pay to open and fund them; this keeper launches and settles them.
MAINNET=
if [ "${MAINNET_ON:-1}" = "1" ] && [ -f "$KEYS_DIR/keeper-mainnet.json" ]; then
  MAINNET_KEEPER=1 MAINNET_POOLS=1 timeout --signal=TERM "${RUN_MINUTES:-345}m" npx tsx src/main.ts --cluster mainnet 2>&1 | sed -u 's/^/[mainnet] /' &
  MAINNET=$!
fi
tick=0
while kill -0 "$KEEPER" 2>/dev/null; do
  sleep 120
  save
  tick=$((tick + 1))
  [ $((tick % 10)) = 0 ] && successor
done
wait "$KEEPER"
[ -n "$MAINNET" ] && wait "$MAINNET"
save
successor
echo "run finished; the next queued run takes over"
