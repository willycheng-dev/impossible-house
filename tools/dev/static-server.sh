#!/usr/bin/env bash
# (Re)start the dev server without file watching, so a capture run always sees one consistent snapshot of the sources.
# Without watching Vite never invalidates its module cache, so restart it after editing: tools/dev/static-server.sh
cd "$(dirname "$0")/../.." || exit 1
PIDF="${TMPDIR:-/tmp}/ih-static-server.pid"
[ -f "$PIDF" ] && kill "$(cat "$PIDF")" 2>/dev/null
IH_STATIC=1 nohup node node_modules/vite/bin/vite.js --port "${PORT:-5173}" --strictPort > "${TMPDIR:-/tmp}/ih-static-server.log" 2>&1 &
echo $! > "$PIDF"
for _ in $(seq 1 40); do curl -s -o /dev/null --max-time 2 "http://127.0.0.1:${PORT:-5173}/" && exit 0; sleep 0.5; done
echo "server did not start" >&2; exit 1
