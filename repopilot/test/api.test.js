'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const path = require('path');
process.env.REPOPILOT_AUTH_PATH = path.join(os.tmpdir(), `repopilot-api-auth-${process.pid}`, 'auth.json');
const app = require('../server');
const sessions = require('../lib/sessions');

test('inspect, demo analysis, and explicit session cleanup work without an AI key', async (t) => {
  sessions.clear();
  const server = app.listen(0);
  t.after(() => { server.close(); sessions.clear(); });
  const address = server.address();
  const base = `http://127.0.0.1:${address.port}`;

  const authStatus = await fetch(`${base}/api/auth/status`).then((response) => response.json());
  assert.equal(authStatus.connected, false);
  assert.equal(authStatus.model, 'gpt-6-luna');

  const inspect = await fetch(`${base}/api/repo/inspect`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ files: [{ path: 'src/app.js', content: 'function hello() { return "ok"; }' }] })
  });
  assert.equal(inspect.status, 200);
  const repo = await inspect.json();
  assert.equal(repo.acceptedCount, 1);

  const demoResponse = await fetch(`${base}/api/demo`, { method: 'POST' });
  assert.equal(demoResponse.status, 200);
  const demo = await demoResponse.json();
  const analysisResponse = await fetch(`${base}/api/tasks/analyze`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId: demo.sessionId, task: 'missing item returns 404' })
  });
  const analysis = await analysisResponse.json();
  assert.equal(analysisResponse.status, 200);
  assert.equal(analysis.mode, 'demo');
  assert.equal(analysis.evidence[0].path, 'lib/items.js');

  const cleanup = await fetch(`${base}/api/sessions/${demo.sessionId}`, { method: 'DELETE' });
  assert.equal(cleanup.status, 204);
  const expired = await fetch(`${base}/api/tasks/analyze`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId: demo.sessionId, task: 'test' })
  });
  assert.equal(expired.status, 404);
});

test('rejects malformed task input before attempting provider calls', async (t) => {
  sessions.clear();
  const server = app.listen(0);
  t.after(() => { server.close(); sessions.clear(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const loaded = await fetch(`${base}/api/demo`, { method: 'POST' }).then((res) => res.json());
  const response = await fetch(`${base}/api/tasks/analyze`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId: loaded.sessionId, task: ' '.repeat(5) })
  });
  assert.equal(response.status, 400);
});
