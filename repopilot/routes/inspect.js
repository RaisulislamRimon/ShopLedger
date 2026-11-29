'use strict';

const express = require('express');
const { validateFiles } = require('../lib/file-filter');
const { inspectRepository } = require('../lib/repo-index');
const sessions = require('../lib/sessions');

const router = express.Router();
router.post('/repo/inspect', (req, res) => {
  try {
    const result = validateFiles(req.body && req.body.files);
    const repoMap = inspectRepository(result.files, result.skipped);
    const sessionId = sessions.create({ files: result.files, repoMap, demo: false });
    res.json({ sessionId, repoMap, acceptedCount: result.files.length, skippedCount: result.skipped.length, totalBytes: result.totalBytes });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

router.post('/demo', (_req, res) => {
  const files = [
    { path: 'package.json', content: '{\n  "name": "tiny-node-app",\n  "dependencies": { "express": "^4.17.1" }\n}\n' },
    { path: 'server.js', content: "const express = require('express');\nconst app = express();\napp.get('/health', (req, res) => res.json({ status: 'ok' }));\napp.get('/items/:id', (req, res) => res.json({ id: req.params.id }));\napp.listen(3000);\n" },
    { path: 'lib/items.js', content: "const items = [{ id: 'a1', name: 'Notebook' }];\nfunction getItem(id) {\n  return items.find((item) => item.id === id);\n}\nmodule.exports = { getItem };\n" },
    { path: 'test/items.test.js', content: "const { getItem } = require('../lib/items');\n// TODO: add a test for an unknown item id\nconsole.log(getItem('a1'));\n" },
    { path: 'README.md', content: '# Tiny Node App\nA tiny Express service. The items endpoint should return 404 when an item does not exist.\n' }
  ];
  const repoMap = inspectRepository(files);
  const sessionId = sessions.create({ files, repoMap, demo: true });
  res.json({ sessionId, repoMap, acceptedCount: files.length, skippedCount: 0, totalBytes: files.reduce((n, file) => n + Buffer.byteLength(file.content), 0) });
});

module.exports = router;
