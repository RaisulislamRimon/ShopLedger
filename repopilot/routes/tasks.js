'use strict';

const express = require('express');
const config = require('../config');
const sessions = require('../lib/sessions');
const { retrieve } = require('../lib/retrieval');
const { parseModelJson, validateResponse } = require('../lib/response-schema');
const chatgpt = require('../lib/chatgpt-plan');

const router = express.Router();

function demoResult(session) {
  const files = session.files;
  const file = files.find((item) => item.path === 'lib/items.js');
  return validateResponse({
    summary: 'The item lookup returns undefined for an unknown ID, and the route always responds with 200. Add an explicit not-found response before returning the item.',
    evidence: [{ path: file.path, startLine: 2, endLine: 4, reason: 'The lookup can return undefined when no ID matches.' }],
    plan: ["Import getItem into the route module.", 'Look up the requested ID and return 404 when no item exists.', 'Add route tests for a known and unknown ID.'],
    patchDraft: "--- a/server.js\n+++ b/server.js\n@@\n-app.get('/items/:id', (req, res) => res.json({ id: req.params.id }));\n+app.get('/items/:id', (req, res) => {\n+  const item = getItem(req.params.id);\n+  if (!item) return res.status(404).json({ error: 'Item not found' });\n+  return res.json(item);\n+});"
  }, [{ path: file.path, startLine: 1, endLine: file.content.split('\n').length, content: file.content.split('\n').map((line, index) => `${index + 1}: ${line}`).join('\n') }]);
}

router.post('/tasks/analyze', async (req, res) => {
  const body = req.body || {};
  const session = sessions.get(body.sessionId);
  if (!session) return res.status(404).json({ error: 'This repository session expired. Load the repository again.' });
  if (typeof body.task !== 'string' || !body.task.trim() || body.task.length > 1200) {
    return res.status(400).json({ error: 'Enter a task between 1 and 1,200 characters.' });
  }
  if (session.demo) return res.json({ ...demoResult(session), mode: 'demo' });

  const retrieved = retrieve(session.files, body.task);
  if (!retrieved.length) {
    return res.json({
      summary: 'I could not find uploaded files matching this task. Try adding a distinctive function, route, error message, or filename.',
      evidence: [], plan: [], patchDraft: null, uncertain: true,
      uncertaintyNote: 'No relevant excerpts were found, so no model request was made.', mode: 'local'
    });
  }
  try {
    const raw = await chatgpt.analyze(body.task.trim(), retrieved);
    const result = validateResponse(parseModelJson(raw), retrieved);
    res.json({ ...result, mode: 'chatgpt-plan', model: config.model });
  } catch (error) {
    res.status(error.status || 502).json({ error: error.message || 'Analysis failed. Try again.' });
  }
});

router.delete('/sessions/:id', (req, res) => {
  sessions.remove(req.params.id);
  res.status(204).end();
});

module.exports = router;
