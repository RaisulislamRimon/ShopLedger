'use strict';

function parseJsonFile(files, filePath) {
  const file = files.find((item) => item.path === filePath);
  if (!file) return null;
  try { return JSON.parse(file.content); } catch (_error) { return null; }
}

function inspectRepository(files, skipped = []) {
  const paths = files.map((file) => file.path).sort();
  const packageJson = parseJsonFile(files, 'package.json');
  const detected = [];
  if (packageJson) detected.push('Node.js');
  if (paths.some((name) => name.endsWith('.py'))) detected.push('Python');
  if (paths.some((name) => name.endsWith('.go'))) detected.push('Go');
  if (paths.some((name) => name.endsWith('.rs'))) detected.push('Rust');
  if (paths.some((name) => name.endsWith('.java'))) detected.push('Java');
  if (paths.some((name) => /(^|\/)(tsconfig\.json|vite\.config\.[jt]s)$/.test(name))) detected.push('TypeScript tooling');

  const entryPattern = /(^|\/)(server|app|main|index|cli)\.(js|mjs|ts|tsx|py|go|rs|java)$/i;
  const testPattern = /(^|\/)(__tests__|test|tests|spec)(\/|\.)|\.(test|spec)\.[jt]sx?$/i;
  const routePattern = /(^|\/)(routes?|controllers?)(\/|$)/i;
  const entryPoints = paths.filter((name) => entryPattern.test(name)).slice(0, 12);
  const tests = paths.filter((name) => testPattern.test(name)).slice(0, 30);
  const routes = paths.filter((name) => routePattern.test(name)).slice(0, 30);
  const dependencies = packageJson && packageJson.dependencies ? Object.keys(packageJson.dependencies).slice(0, 12) : [];

  return {
    fileCount: files.length,
    detectedStack: detected.length ? [...new Set(detected)] : ['Could not infer from selected files'],
    entryPoints,
    routes,
    tests,
    keyFiles: paths.filter((name) => /(^|\/)(readme\.md|agents\.md|package\.json|pyproject\.toml|cargo\.toml|go\.mod)$/i.test(name)).slice(0, 20),
    dependencies,
    skippedCount: skipped.length,
    paths
  };
}

module.exports = { inspectRepository };
