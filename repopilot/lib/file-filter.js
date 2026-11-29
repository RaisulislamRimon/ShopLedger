'use strict';

const path = require('path');
const config = require('../config');

const allowedExtensions = new Set([
  '.c', '.cc', '.cfg', '.conf', '.cpp', '.cs', '.css', '.csv', '.go', '.h',
  '.hpp', '.html', '.java', '.js', '.jsx', '.json', '.md', '.mjs', '.php',
  '.py', '.rb', '.rs', '.sh', '.sql', '.svg', '.toml', '.ts', '.tsx', '.txt',
  '.vue', '.xml', '.yaml', '.yml'
]);
const ignoredDirectories = new Set([
  '.git', '.next', '.nuxt', '.cache', '.venv', 'coverage', 'dist', 'build',
  'vendor', 'node_modules', '__pycache__', 'target'
]);
const secretName = /(^|\/)(\.env(?:\.|$)|[^/]*(?:secret|credential|private[-_]?key|id_rsa)[^/]*)(?:\/|$)/i;

function normalizePath(value) {
  if (typeof value !== 'string' || !value || value.length > 240) return null;
  const unified = value.replace(/\\/g, '/');
  if (unified.startsWith('/') || /^[a-z]:/i.test(unified) || unified.includes('\0')) return null;
  const segments = unified.split('/');
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) return null;
  return segments.join('/');
}

function isAllowedPath(value) {
  const filePath = normalizePath(value);
  if (!filePath || secretName.test(filePath)) return false;
  const segments = filePath.split('/');
  if (segments.some((segment) => ignoredDirectories.has(segment.toLowerCase()))) return false;
  if (segments.some((segment) => segment.startsWith('.') && segment !== '.github' && segment !== '.vscode')) return false;
  return allowedExtensions.has(path.posix.extname(filePath).toLowerCase());
}

function redactSecrets(content) {
  return String(content)
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED PRIVATE KEY]')
    .replace(/(\b(?:aws[_-]?access[_-]?key(?:[_-]?id)?|api[_-]?key|access[_-]?key|private[_-]?key|credential|secret|password|token|client[_-]?secret)\b\s*[=:]\s*["']?)[^\s"'`,;]+/gi, '$1[REDACTED]')
    .replace(/\b(?:AKIA[0-9A-Z]{16}|sk-[A-Za-z0-9_-]{16,}|sk-or-v1-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9_]{20,})\b/g, '[REDACTED TOKEN]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]{20,}={0,2}/gi, 'Bearer [REDACTED TOKEN]');
}

function validateFiles(files, options = {}) {
  const limits = { ...config, ...options };
  if (!Array.isArray(files) || files.length === 0) throw new Error('Choose at least one supported text file.');
  if (files.length > limits.maxFiles) throw new Error(`Select no more than ${limits.maxFiles} files.`);

  const seen = new Set();
  let totalBytes = 0;
  const accepted = [];
  const skipped = [];
  for (const entry of files) {
    const filePath = entry && normalizePath(entry.path);
    if (!filePath || !isAllowedPath(filePath)) {
      skipped.push(entry && typeof entry.path === 'string' ? entry.path : 'Unknown file');
      continue;
    }
    if (seen.has(filePath)) throw new Error(`Duplicate file path: ${filePath}`);
    if (typeof entry.content !== 'string') {
      skipped.push(filePath);
      continue;
    }
    const bytes = Buffer.byteLength(entry.content, 'utf8');
    if (bytes > limits.maxFileBytes) {
      skipped.push(filePath);
      continue;
    }
    totalBytes += bytes;
    if (totalBytes > limits.maxTotalBytes) throw new Error(`Selected text exceeds the ${Math.round(limits.maxTotalBytes / 1024)} KB total limit.`);
    if (entry.content.includes('\0')) {
      skipped.push(filePath);
      totalBytes -= bytes;
      continue;
    }
    seen.add(filePath);
    accepted.push({ path: filePath, content: entry.content.replace(/\r\n/g, '\n') });
  }
  if (!accepted.length) throw new Error('No supported text files remained after filtering.');
  return { files: accepted, skipped, totalBytes };
}

module.exports = { normalizePath, isAllowedPath, redactSecrets, validateFiles };
