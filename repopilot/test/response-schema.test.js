'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseModelJson, validateResponse } = require('../lib/response-schema');

const source = [{ path: 'src/app.js', startLine: 1, endLine: 3, content: '1: first line\n2: second line\n3: third line' }];

test('parses JSON wrapped in a markdown code fence', () => {
  assert.deepEqual(parseModelJson('```json\n{"summary":"ok"}\n```'), { summary: 'ok' });
});

test('validates citations and builds excerpts from uploaded content', () => {
  const result = validateResponse({
    summary: 'There is a handler here.',
    evidence: [{ path: 'src/app.js', startLine: 2, endLine: 3, reason: 'Handler logic.' }],
    plan: ['Add a missing case.'],
    patchDraft: '--- a/src/app.js\n+++ b/src/app.js'
  }, source);
  assert.equal(result.evidence[0].excerpt, 'second line\nthird line');
  assert.equal(result.uncertain, false);
  assert.equal(result.patchDraft.startsWith('---'), true);
});

test('drops hallucinated files and out-of-range citations and marks result uncertain', () => {
  const result = validateResponse({
    summary: 'Possible location.',
    evidence: [
      { path: '../outside.js', startLine: 1, endLine: 1 },
      { path: 'src/app.js', startLine: 2, endLine: 5 }
    ], plan: []
  }, source);
  assert.equal(result.evidence.length, 0);
  assert.equal(result.uncertain, true);
});

test('rejects malformed model JSON and empty summary', () => {
  assert.throws(() => parseModelJson('{bad'), /unreadable/);
  assert.throws(() => validateResponse({ summary: '' }, source), /summary/);
});
