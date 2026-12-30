#!/usr/bin/env bash
# Usage: scripts/smoke-chat.sh <local FairShare server image>
# No host ports, persistent data or Firebase credentials. Test identities are
# bound to different API processes, so a local-only Socket.IO room cannot pass.
set -euo pipefail
image=${1:?Pass a locally built FairShare server image}
network=$(docker network create --internal "fairshare-chat-$$-$RANDOM")
containers=()
cleanup() {
  if (( ${#containers[@]} )); then docker rm -fv "${containers[@]}" >/dev/null || true; fi
  docker network rm "$network" >/dev/null
}
trap cleanup EXIT

mongo=$(docker run -d --network "$network" --network-alias db mongo:7)
containers+=("$mongo")
for attempt in {1..30}; do
  if docker exec "$mongo" mongosh --quiet --eval 'db.adminCommand({ ping: 1 })' >/dev/null 2>&1; then
    break
  fi
  if [[ "$attempt" == 30 ]]; then echo 'MongoDB startup timed out' >&2; exit 1; fi
  sleep 1
done

for identity in owner member; do
  api=$(docker run -d --network "$network" --network-alias "$identity" \
    -e MONGO_URI=mongodb://db:27017/fairshare_chat_smoke \
    -e NODE_ENV=test -e ALLOW_DEV_AUTH=true -e PORT=5000 \
    -e DEV_FIREBASE_UID="smoke-$identity" -e DEV_EMAIL="$identity@example.test" \
    -e DEV_NAME="$identity" "$image")
  containers+=("$api")
done

# Use the browser client distributed with socket.io and Node 22's WebSocket.
docker exec -i "$api" node - <<'JS'
const assert = require('node:assert/strict');
const { setTimeout: sleep } = require('node:timers/promises');
const { io } = require('./node_modules/socket.io/client-dist/socket.io.js');
const owner = 'http://owner:5000';
const member = 'http://member:5000';

async function until(check, description, timeout = 10000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await check()) return;
    await sleep(50);
  }
  throw new Error('Timed out waiting for ' + description);
}

async function request(origin, method, path, body, status = 200) {
  const response = await fetch(origin + '/api/' + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  });
  // Paths may contain invitation codes. Never include them in the output.
  assert.equal(response.status, status, method + ' on ' + origin + ' returned ' + response.status);
  return response.json();
}

async function createSharedHousehold(name) {
  const home = await request(owner, 'POST', 'households', { name }, 201);
  const joined = await request(member, 'POST', 'households/join/' + home.code);
  assert.equal(joined._id, home._id);
  return home._id;
}

function client(origin) {
  const socket = io(origin, { transports: ['websocket'], reconnection: false });
  const messages = [];
  const errors = [];
  socket.on('chatMessage', message => messages.push(message));
  socket.on('errorMessage', reason => errors.push(reason));
  return {
    socket, messages, errors,
    async join(id) {
      const ok = await socket.timeout(5000).emitWithAck('joinHousehold', id);
      assert.equal(ok, true, 'Expected join acknowledgement from ' + origin);
    },
    send(householdId, text) {
      socket.emit('sendMessage', { householdId, text });
    },
    received(id, text) {
      return until(() => messages.some(m => m.householdId === id && m.text === text),
        origin + ' receiving ' + text);
    },
  };
}

async function run() {
  await Promise.all([owner, member].map(origin => until(async () => {
    try {
      const response = await fetch(origin + '/readyz', { signal: AbortSignal.timeout(1000) });
      return response.ok;
    } catch {
      return false;
    }
  }, origin + ' readiness', 30000)));

  const room = await createSharedHousehold('Removal test');
  const retained = await createSharedHousehold('Retained access');
  const profile = await request(member, 'GET', 'roommates/me');
  const a = client(owner);
  const b = client(member);
  try {
    await Promise.all([a, b].map(async client => {
      await client.join(room);
      await client.join(retained);
    }));
    const saved = await a.socket.timeout(5000).emitWithAck('sendMessage', {
      householdId: room, text: 'before removal',
    });
    assert.equal(saved, true, 'Expected persistence acknowledgement');
    await b.received(room, 'before removal');
    const history = 'households/' + room + '/messages';
    await request(member, 'POST', history, { text: 'HTTP reply' }, 201);
    await a.received(room, 'HTTP reply');
    assert.deepEqual(b.errors, []);
    console.log('Cross-instance Socket.IO and HTTP delivery passed');

    await request(owner, 'DELETE', 'households/' + room + '/members/' + profile._id);
    // Publish immediately, without waiting for any eviction notification.
    a.send(room, 'owner only');
    await request(owner, 'POST', history, { text: 'private HTTP' }, 201);
    await a.received(room, 'owner only');
    await a.received(room, 'private HTTP');
    await until(() => b.errors.includes('Household not found'), 'remote eviction');

    const previousErrors = b.errors.length;
    b.send(room, 'removed member attempt');
    await until(() => b.errors.length > previousErrors, 'removed sender denial');
    assert.equal(b.errors.at(-1), 'Household not found');
    await request(member, 'GET', history, undefined, 404);

    // This later delivery proves the same remote subscriber is still live.
    a.send(retained, 'still connected');
    await b.received(retained, 'still connected');
    assert.equal(b.socket.connected, true);
    assert.deepEqual(a.errors, []);
    assert.ok(!b.messages.some(m => m.text === 'owner only' || m.text === 'private HTTP'));
    const records = await request(owner, 'GET', history);
    assert.ok(!records.some(m => m.text === 'removed member attempt'));
    console.log('Remote revocation, blocked sends and retained household delivery passed');
  } finally {
    a.socket.disconnect();
    b.socket.disconnect();
  }
}

run().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
JS
