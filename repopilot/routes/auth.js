'use strict';

const express = require('express');
const auth = require('../lib/chatgpt-auth');
const chatgpt = require('../lib/chatgpt-plan');

const router = express.Router();

router.get('/auth/status', async (_req, res) => {
  res.json(await chatgpt.status());
});

router.post('/auth/start', async (_req, res) => {
  try {
    const login = await auth.startLogin();
    res.json({ authorizationUrl: login.authorizationUrl });
  } catch (error) {
    res.status(502).json({ error: error.message || 'Could not start ChatGPT sign-in.' });
  }
});

router.post('/auth/signout', async (_req, res) => {
  const result = await auth.signOut();
  chatgpt._clearModelCache();
  res.json({ ok: true, revoked: result.revoked });
});

module.exports = router;
