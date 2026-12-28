import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp, leadInput, stages } from './server.js';

test('accepts each stage and normalizes names and emails', () => {
  for (const stage of stages) {
    assert.deepEqual(leadInput({ name: ' Sam ', email: 'SAM@example.org ', stage }),
      { name: 'Sam', email: 'sam@example.org', stage });
  }
});

test('rejects malformed and non-string input', () => {
  for (const input of [null, {}, { name: 'A', email: { $ne: '' } }, { name: 'A', email: 'x@y.z', stage: 'Unknown' }]) {
    assert.throws(() => leadInput(input), { status: 400 });
  }
});

test('serves the client, reports database status and protects workspace routes', async () => {
  const server = createApp('local-only-testing-key-longer-than-32').listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const origin = 'http://127.0.0.1:' + server.address().port;
    assert.match(await (await fetch(origin)).text(), /CadenceFlow/);
    assert.deepEqual(await (await fetch(origin + '/api/health')).json(), { ready: false });
    for (const route of ['leads', 'metrics', 'me']) {
      assert.equal((await fetch(origin + '/api/' + route)).status, 401);
    }
    const invalid = await fetch(origin + '/api/register', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}'
    });
    assert.equal(invalid.status, 400);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
