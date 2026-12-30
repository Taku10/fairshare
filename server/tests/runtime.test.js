const assert = require('node:assert/strict');
const test = require('node:test');
const { once } = require('node:events');
const express = require('express');
const http = require('node:http');
const { Server } = require('socket.io');
const { installRuntime, handleRequestError, createWriteLimiter } = require('../runtime');

async function setup(t) {
  const app = express();
  const db = { command: t.mock.fn(async () => ({ ok: 1 })) };
  const mongoose = { connection: { readyState: 1, db }, disconnect: t.mock.fn(async () => {}) };
  const runtime = installRuntime(app, mongoose);
  app.use('/api', express.json({ limit: '100kb' }));
  app.use('/api/test/:member', (req, res, next) => {
    req.user = { roommateId: req.params.member };
    next();
  }, createWriteLimiter(), (req, res) => res.sendStatus(204));
  app.use('/api', (req, res) => res.sendStatus(401));
  app.use(handleRequestError);
  const server = http.createServer(app);
  const io = new Server(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => runtime.shutdown(io));
  const request = (path, options) => fetch('http://127.0.0.1:' + server.address().port + path, options);
  return { mongoose, db, runtime, app, io, request };
}

test('probes distinguish process health from database availability and recover', async t => {
  const { mongoose, db, request } = await setup(t);
  mongoose.connection.readyState = 0;
  const live = await request('/healthz');
  assert.equal(live.status, 200);
  assert.equal(live.headers.get('cache-control'), 'no-store');
  assert.equal(live.headers.get('x-powered-by'), null);
  assert.equal((await request('/readyz')).status, 503);
  assert.equal((await request('/api/households')).status, 503);
  assert.equal(db.command.mock.callCount(), 0);
  mongoose.connection.readyState = 1;
  db.command.mock.mockImplementationOnce(async () => { throw new Error('sensitive test detail'); });
  const unavailable = await request('/readyz');
  assert.equal(unavailable.status, 503);
  assert.deepEqual(await unavailable.json(), { status: 'unavailable' });
  assert.equal((await request('/healthz')).status, 200);
  assert.equal((await request('/readyz')).status, 200);
  assert.deepEqual(db.command.mock.calls[1].arguments, [{ ping: 1 }, { timeoutMS: 1000 }]);
  assert.equal((await request('/api/households')).status, 401);
});

test('bad and oversized JSON fail without reflecting request data', async t => {
  const { request } = await setup(t);
  for (const [status, body] of [[400, '{"secret":'], [413, JSON.stringify({ secret: 'x'.repeat(102400) })]]) {
    const res = await request('/api/households', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
    });
    assert.equal(res.status, status);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.doesNotMatch(await res.text(), /secret|SyntaxError|stack/);
  }
});

test('shutdown stops readiness, finishes HTTP requests and disconnects once', async t => {
  const { runtime, io, request, mongoose, app } = await setup(t);
  let finish;
  const started = new Promise(resolve => {
    app.get('/work', (req, res) => {
      finish = () => res.send('complete');
      resolve();
    });
  });
  const result = request('/work');
  await started;
  const closing = runtime.shutdown(io);
  assert.equal(runtime.connected(), false);
  assert.equal(runtime.shutdown(io), closing);
  assert.equal(mongoose.disconnect.mock.callCount(), 0);
  finish();
  assert.equal(await (await result).text(), 'complete');
  await closing;
  assert.equal(mongoose.disconnect.mock.callCount(), 1);
});

test('write limits are independent per member and leave reads available', async t => {
  const { request } = await setup(t);
  for (let i = 0; i < 30; i++) {
    assert.equal((await request('/api/test/a', { method: 'POST' })).status, 204);
  }
  assert.equal((await request('/api/test/a', { method: 'DELETE' })).status, 429);
  assert.equal((await request('/api/test/a')).status, 204);
  assert.equal((await request('/api/test/b', { method: 'PATCH' })).status, 204);
});
