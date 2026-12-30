#!/usr/bin/env bash
# Exercise only disposable containers, without host ports, credentials or app data.
set -euo pipefail
cd "$(dirname "$0")/.."
image=${1:-fairshare-api:runtime-test}
network=$(docker network create --internal "fairshare-test-$$-$RANDOM")
mongo=
api=
cleanup() {
  if [[ -n "$api" ]]; then docker rm -fv "$api" >/dev/null; fi
  if [[ -n "$mongo" ]]; then docker rm -fv "$mongo" >/dev/null; fi
  docker network rm "$network" >/dev/null
}
trap cleanup EXIT

mongo=$(docker run -d --network "$network" --network-alias db mongo:7)
api=$(docker run -d --network "$network" -e MONGO_URI=mongodb://db:27017/fairshare_smoke "$image")

probe() {
  docker exec "$api" node -e '
    fetch("http://127.0.0.1:5000" + process.argv[1], {signal: AbortSignal.timeout(3000)})
      .then(r => process.exit(r.status === Number(process.argv[2]) ? 0 : 1))
      .catch(() => process.exit(1))' "$1" "$2"
}

wait_for_status() {
  for _ in {1..30}; do
    if probe "$1" "$2"; then echo "$1 returned $2"; return; fi
    sleep 1
  done
  echo "Timed out waiting for $1 to return $2" >&2
  return 1
}

wait_for_status /readyz 200
docker exec "$api" sh -c 'test "$(id -u)" != 0 && test ! -e /app/.env && test ! -e /app/tests'
wait_for_status /api/households 401
docker stop --timeout 10 "$mongo" >/dev/null
wait_for_status /readyz 503
wait_for_status /healthz 200
docker start "$mongo" >/dev/null
wait_for_status /readyz 200
docker stop --timeout 30 "$api" >/dev/null
test "$(docker inspect --format '{{.State.ExitCode}}' "$api")" = 0
echo 'SIGTERM completed with exit code 0'
