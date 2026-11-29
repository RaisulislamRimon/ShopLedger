'use strict';

const express = require('express');
const path = require('path');
const config = require('./config');
const inspectRoutes = require('./routes/inspect');
const taskRoutes = require('./routes/tasks');
const authRoutes = require('./routes/auth');

const app = express();
app.use(express.json({ limit: '3mb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/api', inspectRoutes);
app.use('/api', authRoutes);
app.use('/api', taskRoutes);
app.get('/api/health', (_req, res) => res.json({ ok: true, provider: 'chatgpt-plan', model: config.model }));
app.use((error, _req, res, _next) => {
  if (error && error.type === 'entity.too.large') return res.status(413).json({ error: 'Upload is too large. Choose fewer or smaller files.' });
  return res.status(400).json({ error: 'Request could not be processed.' });
});

if (require.main === module) {
  app.listen(config.port, '127.0.0.1', () => console.log(`RepoPilot listening on http://localhost:${config.port}`));
}

module.exports = app;
