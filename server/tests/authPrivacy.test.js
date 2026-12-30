const assert = require('node:assert/strict');
const test = require('node:test');
const admin = require('firebase-admin');
const Roommate = require('../models/Roommate');

test('credential, token and database details stay out of auth logs and responses', async t => {
  const marker = 'private-test-value';
  const fail = () => { throw new Error(marker); };
  const logs = [];
  for (const method of ['log', 'warn', 'error']) {
    t.mock.method(console, method, (...args) => logs.push(args.join(' ')));
  }
  const original = process.env;
  process.env = {
    ...original,
    NODE_ENV: 'test',
    ALLOW_DEV_AUTH: 'false',
    SERVICE_ACCOUNT_PATH: marker,
    FIREBASE_PROJECT_ID: marker,
    FIREBASE_CLIENT_EMAIL: marker,
    FIREBASE_PRIVATE_KEY: marker,
  };
  t.after(() => { process.env = original; });

  t.mock.method(admin, 'initializeApp', fail);
  t.mock.method(admin.credential, 'cert', fail);
  t.mock.getter(admin, 'auth', () => () => ({ verifyIdToken: fail }));
  t.mock.method(Roommate, 'findOneAndUpdate', fail);
  const auth = require('../middleware/auth');
  const response = {
    status(value) { this.statusCode = value; return this; },
    json(value) { this.body = value; },
  };
  const request = { headers: { authorization: 'Bearer ' + marker } };
  await auth(request, response, assert.fail);
  assert.equal(response.statusCode, 401);
  assert.deepEqual(response.body, { error: 'Invalid token' });

  process.env.ALLOW_DEV_AUTH = 'true';
  await auth(request, response, assert.fail);
  assert.equal(response.statusCode, 500);
  assert.deepEqual(response.body, { error: 'Dev auth error' });
  assert.ok(!logs.join('\n').includes(marker));
});
