#!/usr/bin/env bash
# Stops the servers parity/start.sh started: each recorded pid and every process under it.
cd "$(dirname "$0")/.."

tree() { # a pid and all its descendants
  echo "$1"
  for child in $(pgrep -P "$1"); do tree "$child"; done
}

for name in rails worker sink; do
  file="tmp/parity/$name.pid"
  [ -s "$file" ] || continue
  pids=$(tree "$(cat "$file")")
  kill $pids 2>/dev/null && echo "stopped $name ($(echo $pids | tr '\n' ' '))"
  rm -f "$file"
done
