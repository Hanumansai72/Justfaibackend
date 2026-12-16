const { test } = require('node:test');
const assert = require('node:assert/strict');

test('freelancer signup charges only the authentication rate limit', async t => {
  const counters = new Map();
  const rateStores = require('../src/services/rateLimitStore.service');
  t.mock.method(rateStores, 'createStore', prefix => ({
    prefix,
    async increment() {
      const totalHits = (counters.get(prefix) || 0) + 1;
      counters.set(prefix, totalHits);
      return { totalHits, resetTime: new Date(Date.now() + 900_000) };
    },
    async decrement() {},
    async resetKey() {},
  }));

  const express = require('express');
  const app = express();
  app.use(express.json());
  app.use('/api/freelancers', require('../src/Route/FreelancerRoutes.routes'));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await new Promise((resolve, reject) => server.once('listening', resolve).once('error', reject));

  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/freelancers/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    // Missing profile fields are rejected before any account lookup or write.
    body: JSON.stringify({ email: 'signup@example.test', password: 'test-only-password', fullName: 'Test User' }),
  });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).field, 'hourlyRate');
  assert.deepEqual([...counters], [['auth:rate:', 1]]);
});
