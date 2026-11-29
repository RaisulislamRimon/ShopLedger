'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { inspectRepository } = require('../lib/repo-index');
const { retrieve } = require('../lib/retrieval');

const files = [
  { path: 'server.js', content: "app.get('/items/:id', getItem);\n" },
  { path: 'lib/items.js', content: 'function getItem(id) {\n  return items.find((item) => item.id === id);\n}\n' },
  { path: 'README.md', content: '# Sample\n' }
];

test('repository map detects entry points, routes, tests, and stack from in-memory files', () => {
  const map = inspectRepository([
    ...files,
    { path: 'package.json', content: '{"dependencies":{"express":"4"}}' },
    { path: 'test/items.test.js', content: '' }
  ]);
  assert.deepEqual(map.detectedStack, ['Node.js']);
  assert.deepEqual(map.entryPoints, ['server.js']);
  assert.deepEqual(map.routes, []);
  assert.deepEqual(map.tests, ['test/items.test.js']);
});

test('retrieval ranks matching paths and produces bounded, numbered excerpts', () => {
  const result = retrieve(files, 'getItem returns undefined for unknown item id', { maxChars: 1200 });
  assert.equal(result[0].path, 'lib/items.js');
  assert.match(result[0].content, /^1: function getItem/m);
  assert.ok(result.reduce((sum, item) => sum + item.content.length, 0) <= 1200);
});

test('retrieval returns no snippets when task terms do not match', () => {
  assert.deepEqual(retrieve(files, 'volcanic geology'), []);
});

test('retrieval centers its bounded excerpt around a match late in a file', () => {
  const content = Array.from({ length: 70 }, (_value, index) => index === 58 ? 'function repairBrokenInvoice() { return true; }' : `// unrelated section ${index}`).join('\n');
  const result = retrieve([{ path: 'src/large.js', content }], 'repair broken invoice', { maxChars: 1800 });
  assert.ok(result[0].startLine > 1);
  assert.match(result[0].content, /repairBrokenInvoice/);
  assert.ok(result[0].endLine <= 70);
});
