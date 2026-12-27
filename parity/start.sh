#!/usr/bin/env bash
# Starts Rails (port 3037) on tmp/parity/rails.sqlite3 and the Worker (port 8787) on local D1, with a
# stand-in bucket for the Worker's uploads (9137),
# for parity/run.ts. Run node parity/setup.ts first. Stop them with parity/stop.sh, which stops
# only the processes recorded here.
set -euo pipefail
cd "$(dirname "$0")/.."
API="$PWD"
P="$API/tmp/parity"
RAILS_CHECKOUT="${RAILS_CHECKOUT:-$API/../synthwaves}"

for port in 3037 8787 9137; do
  if lsof -nP -tiTCP:$port -sTCP:LISTEN >/dev/null; then echo "port $port is taken; stop that server first" >&2; exit 1; fi
done

cd "$RAILS_CHECKOUT"
DATABASE_URL="sqlite3:$P/rails.sqlite3" nohup bundle exec ruby "$API/parity/rails-server.rb" 3037 >"$P/rails.log" 2>&1 &
echo $! >"$P/rails.pid"
cd "$API"
nohup node parity/storage-sink.ts 9137 >"$P/sink.log" 2>&1 &
echo $! >"$P/sink.pid"
WRANGLER_HIDE_BANNER=true nohup npx wrangler dev --port 8787 --var STORAGE_UPLOAD_ENDPOINT:http://127.0.0.1:9137 --var YOUTUBE_API_BASE:http://127.0.0.1:9137/youtube/v3 >"$P/worker.log" 2>&1 &
echo $! >"$P/worker.pid"

for _ in $(seq 1 90); do
  curl -sf -o /dev/null http://127.0.0.1:3037/up && curl -s -o /dev/null http://127.0.0.1:8787/ && break
  sleep 1
done
curl -sf -o /dev/null http://127.0.0.1:3037/up || { echo "rails did not start; see $P/rails.log" >&2; exit 1; }
curl -s -o /dev/null http://127.0.0.1:8787/ || { echo "the worker did not start; see $P/worker.log" >&2; exit 1; }
echo "rails pid $(cat "$P/rails.pid"), worker pid $(cat "$P/worker.pid")"
