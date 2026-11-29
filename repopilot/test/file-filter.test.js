'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizePath, isAllowedPath, redactSecrets, validateFiles } = require('../lib/file-filter');

test('normalizes safe relative paths and rejects traversal or absolute paths', () => {
  assert.equal(normalizePath('src\\routes\\orders.js'), 'src/routes/orders.js');
  assert.equal(normalizePath('../secrets.txt'), null);
  assert.equal(normalizePath('C:\\private\\key.js'), null);
  assert.equal(normalizePath('/etc/passwd.js'), null);
});

test('filters generated, hidden, secret, binary, and unsupported paths', () => {
  assert.equal(isAllowedPath('src/server.js'), true);
  assert.equal(isAllowedPath('node_modules/pkg/index.js'), false);
  assert.equal(isAllowedPath('.env'), false);
  assert.equal(isAllowedPath('config/id_rsa'), false);
  assert.equal(isAllowedPath('image.png'), false);
  assert.equal(isAllowedPath('.gitignore'), false);
});

test('redacts common credential assignments and token formats', () => {
  const value = redactSecrets('api_key = "abcdef" and AWS_ACCESS_KEY_ID=awsSecretValue and sk-or-v1-abcdefghijklmnopqr');
  assert.match(value, /\[REDACTED\]/);
  assert.match(value, /\[REDACTED TOKEN\]/);
  assert.doesNotMatch(value, /awsSecretValue/);
  assert.doesNotMatch(value, /abcdefghijklmnopqr/);
});

test('validates in-memory uploads, records skipped items, and enforces limits', () => {
  const result = validateFiles([
    { path: 'src/app.js', content: 'hello' },
    { path: '.env', content: 'secret' },
    { path: 'assets/image.png', content: 'binary' }
  ]);
  assert.equal(result.files.length, 1);
  assert.equal(result.skipped.length, 2);
  assert.throws(() => validateFiles([{ path: 'src/a.js', content: 'x'.repeat(20) }], { maxFileBytes: 10 }), /No supported/);
  assert.throws(() => validateFiles([{ path: 'src/a.js', content: '12345' }, { path: 'src/b.js', content: '67890' }], { maxTotalBytes: 8 }), /total limit/);
});
