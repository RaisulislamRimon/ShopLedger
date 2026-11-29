const express = require('express');
const { getItem } = require('./lib/items');
const app = express();

app.get('/health', (_req, res) => res.json({ status: 'ok' }));
app.get('/items/:id', (req, res) => res.json({ id: req.params.id }));
app.listen(3000);

module.exports = app;
