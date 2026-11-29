'use strict';

const crypto = require('crypto');
const config = require('../config');

const sessions = new Map();

function removeExpired(now = Date.now()) {
  for (const [id, session] of sessions) {
    if (now - session.updatedAt > config.sessionTtlMs) sessions.delete(id);
  }
}

function create(data) {
  removeExpired();
  while (sessions.size >= 20) sessions.delete(sessions.keys().next().value);
  const id = crypto.randomBytes(18).toString('hex');
  sessions.set(id, { ...data, updatedAt: Date.now() });
  return id;
}

function get(id) {
  const session = sessions.get(id);
  if (!session) return null;
  if (Date.now() - session.updatedAt > config.sessionTtlMs) {
    sessions.delete(id);
    return null;
  }
  session.updatedAt = Date.now();
  return session;
}

function remove(id) {
  return sessions.delete(id);
}

function clear() {
  sessions.clear();
}

module.exports = { create, get, remove, clear, _sessions: sessions };
