#!/usr/bin/env bash
# Saves or restores both parity databases: tmp/parity/rails.sqlite3 (Rails) and .wrangler/state/v3/d1
# (the Worker's local D1). Write cases change both, so save after parity/setup.ts and restore after
# parity/writes.ts. Both servers must be stopped (parity/stop.sh). restore clears the dirty marker.
#
#   parity/state.sh save | restore
set -euo pipefail
cd "$(dirname "$0")/.."
P=tmp/parity
SAVED=$P/saved
D1=.wrangler/state/v3/d1

for port in 3037 8787; do
  if lsof -nP -tiTCP:$port -sTCP:LISTEN >/dev/null; then echo "port $port is in use: run parity/stop.sh first" >&2; exit 1; fi
done

case "${1:-}" in
  save)
    [ -f $P/dirty ] && { echo "the databases hold writes: restore them, don't save them" >&2; exit 1; }
    rm -rf "$SAVED"
    mkdir -p "$SAVED"
    cp -p $P/rails.sqlite3* "$SAVED/"
    cp -Rp "$D1" "$SAVED/d1"
    echo "saved to $SAVED"
    ;;
  restore)
    [ -f "$SAVED/rails.sqlite3" ] && [ -d "$SAVED/d1" ] || { echo "nothing saved: run parity/state.sh save" >&2; exit 1; }
    rm -f $P/rails.sqlite3*
    cp -p "$SAVED"/rails.sqlite3* $P/
    rm -rf "$D1"
    cp -Rp "$SAVED/d1" "$D1"
    rm -f $P/dirty
    echo "restored from $SAVED"
    ;;
  *)
    echo "usage: parity/state.sh save | restore" >&2
    exit 1
    ;;
esac
