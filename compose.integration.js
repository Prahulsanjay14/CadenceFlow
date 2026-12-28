import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';

const origin = process.env.CADENCEFLOW_URL || 'http://127.0.0.1:3000';
const run = promisify(execFile);

async function ready() {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(origin + '/api/health', { signal: AbortSignal.timeout(2000) });
      if (response.ok && (await response.json()).ready === true) return;
    } catch {
      // The server has not started listening yet.
    }
    await delay(500);
  }
  assert.fail('CadenceFlow did not connect to MongoDB within 60 seconds.');
}

async function request(path, { method = 'GET', token, body, status = 200 } = {}) {
  const response = await fetch(origin + '/api/' + path, {
    method,
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10000)
  });
  if (status === undefined || status === null) {
    return { status: response.status, body: await response.json() };
  }
  const raw = await response.text();
  assert.equal(response.status, status, method + ' ' + path + ': ' + raw);
  return raw ? JSON.parse(raw) : undefined;
}

async function register(suffix) {
  const credentials = {
    email: randomUUID() + '-' + suffix + '@example.test',
    password: 'Test-passphrase-2026!'
  };
  await request('register', { method: 'POST', body: credentials, status: 201 });
  return (await request('login', { method: 'POST', body: credentials })).token;
}

test('Docker Compose and MongoDB support the complete lead workflow', { timeout: 240000 }, async t => {
  await ready();
  const home = await fetch(origin);
  assert.match(await home.text(), /<title>CadenceFlow<\/title>/);
  const client = await fetch(origin + '/app.js');
  assert.ok(client.ok);
  assert.match(await client.text(), /createRoot/);

  const token = await register('owner');
  const other = await register('other');
  await request('leads', { status: 401 });

  const email = 'lead@example.test';
  const lead = await request('leads', {
    method: 'POST', token, status: 201,
    body: { name: 'Jordan Lee', email, stage: 'New' }
  });
  const path = 'leads/' + lead._id;
  await request('leads', { method: 'POST', token, status: 409, body: { name: 'Duplicate', email } });
  await request('leads', {
    method: 'POST', token: other, status: 201,
    body: { name: 'Independent workspace', email }
  });
  await request(path, { token: other, status: 404 });
  await request(path, { method: 'PUT', token, body: { name: lead.name, email, stage: 'Contacted' } });

  const sequence = await request(path + '/sequence', {
    method: 'PUT', token, body: { steps: ['Email', 'LinkedIn'], version: lead.__v }
  });
  assert.equal(sequence.position, 0);

  await t.test('two simultaneous advances produce one success and one conflict', async () => {
    const advance = () => request(path + '/advance', {
      method: 'POST', token, status: null,
      body: { position: sequence.position, version: sequence.__v }
    });
    const outcomes = await Promise.all([advance(), advance()]);
    assert.deepEqual(outcomes.map(result => result.status).sort(), [200, 409]);
    assert.equal(outcomes.find(result => result.status === 200).body.position, 1);
    assert.equal(outcomes.find(result => result.status === 409).body.error,
      'Sequence changed, completed or unavailable. Refresh and retry.');
    const stored = await request(path, { token });
    assert.equal(stored.position, 1);
    assert.equal(stored.__v, sequence.__v + 1);
  });

  const imported = await request('import', {
    method: 'POST', token,
    body: { csv: 'name,email,stage\n"Taylor, Kim",taylor@example.test,Replied\nDuplicate,lead@example.test,New\nInvalid,bad-email,New' }
  });
  assert.equal(imported.added, 1);
  assert.equal(imported.duplicates, 1);
  assert.equal(imported.errors[0].row, 4);
  const search = await request('leads?q=Taylor', { token });
  assert.equal(search.total, 1);
  assert.equal(search.items[0].name, 'Taylor, Kim');
  const metrics = await request('metrics', { token });
  assert.equal(metrics.counts.Contacted, 1);
  assert.equal(metrics.counts.Replied, 1);
  assert.equal(metrics.replyRate, 0.5);

  await t.test('leads and sequence state survive a Compose shutdown and restart', async () => {
    await run('docker', ['compose', 'down'], { timeout: 45000 });
    await run('docker', ['compose', 'up', '-d', '--wait'], { timeout: 75000 });
    await ready();
    assert.equal((await request(path, { token })).position, 1);
    assert.equal((await request('leads?q=Taylor', { token })).total, 1);
  });

  await request(path, { method: 'DELETE', token, status: 204 });
  await request(path, { token, status: 404 });
});
