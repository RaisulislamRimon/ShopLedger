'use strict';

module.exports = {
  port: Number(process.env.REPOPILOT_PORT || 4173),
  model: 'gpt-6-luna',
  maxFiles: 100,
  maxFileBytes: 100 * 1024,
  maxTotalBytes: 1024 * 1024,
  maxPromptChars: 18000,
  sessionTtlMs: 20 * 60 * 1000
};
