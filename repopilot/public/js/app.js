'use strict';

const state = { sessionId: null, demo: false, busy: false, connected: false, modelAvailable: false };
const input = document.getElementById('folder-input');
const dropzone = document.getElementById('dropzone');
const taskInput = document.getElementById('task-input');
const analyzeButton = document.getElementById('analyze-button');
const demoButton = document.getElementById('demo-button');
const signInButton = document.getElementById('sign-in-button');
const signOutButton = document.getElementById('sign-out-button');
const authNote = document.getElementById('auth-note');
const preview = document.getElementById('file-preview');
const repoMap = document.getElementById('repo-map');
const resultBox = document.getElementById('result');
const errorBox = document.getElementById('error-box');
const providerStatus = document.getElementById('provider-status');

const ignored = /(^|\/)(\.git|node_modules|dist|build|coverage|vendor|target|__pycache__|\.next)(\/|$)/i;
const secret = /(^|\/)(\.env(?:\.|$)|[^/]*(secret|credential|private[-_]?key|id_rsa)[^/]*)(\/|$)/i;
const extensions = new Set(['.c','.cc','.cfg','.conf','.cpp','.cs','.css','.csv','.go','.h','.hpp','.html','.java','.js','.jsx','.json','.md','.mjs','.php','.py','.rb','.rs','.sh','.sql','.svg','.toml','.ts','.tsx','.txt','.vue','.xml','.yaml','.yml']);

function eligiblePath(file) {
  const filePath = file.webkitRelativePath || file.name;
  const extension = filePath.slice(filePath.lastIndexOf('.')).toLowerCase();
  return filePath && !secret.test(filePath) && !ignored.test(filePath) && extensions.has(extension) && file.size <= 100 * 1024;
}

function setError(message) {
  errorBox.textContent = message || '';
  errorBox.classList.toggle('hidden', !message);
}

function updateButton() {
  const canAnalyze = state.demo || (state.connected && state.modelAvailable);
  analyzeButton.disabled = state.busy || !state.sessionId || !taskInput.value.trim() || !canAnalyze;
}

function releaseSession() {
  if (state.sessionId) fetch(`/api/sessions/${encodeURIComponent(state.sessionId)}`, { method: 'DELETE', keepalive: true }).catch(() => {});
  state.sessionId = null;
}

function clearResult() {
  resultBox.replaceChildren();
  resultBox.classList.add('hidden');
}

async function api(url, options = {}) {
  const response = await fetch(url, { ...options, headers: { 'Content-Type': 'application/json', ...(options.headers || {}) } });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
  return data;
}

async function refreshAuthStatus() {
  const data = await api('/api/auth/status');
  state.connected = data.connected === true;
  state.modelAvailable = data.modelAvailable === true;
  signInButton.classList.toggle('hidden', state.connected);
  signOutButton.classList.toggle('hidden', !state.connected);
  if (state.connected && state.modelAvailable) {
    providerStatus.textContent = 'GPT-6 Luna ready';
    authNote.textContent = `Connected${data.email ? ` as ${data.email}` : ''}. Your available ChatGPT/Codex usage will be used for analysis.`;
  } else if (state.connected) {
    providerStatus.textContent = 'GPT-6 Luna unavailable';
    authNote.textContent = data.error || 'This account does not list GPT-6 Luna. Check the model access included with your Build with Codex invitation.';
  } else {
    providerStatus.textContent = 'Demo ready';
    authNote.textContent = data.error || 'Continue with ChatGPT to use GPT-6 Luna with your available ChatGPT/Codex usage, or try the demo.';
  }
  updateButton();
  return data;
}

function showMap(data) {
  const map = data.repoMap;
  repoMap.replaceChildren();
  const title = document.createElement('h3');
  title.textContent = `Project map - ${map.fileCount} files`;
  repoMap.append(title);
  const chips = document.createElement('div');
  chips.className = 'map-chips';
  [...map.detectedStack, ...map.entryPoints.slice(0, 2), ...map.routes.slice(0, 2), ...map.keyFiles.slice(0, 2), `${map.tests.length} test files`].forEach((value) => {
    const chip = document.createElement('span');
    chip.className = 'chip';
    chip.textContent = value;
    chips.append(chip);
  });
  repoMap.append(chips);
  repoMap.classList.remove('hidden');
}

function showFilePreview(label, files, skipped = 0) {
  preview.replaceChildren();
  const summary = document.createElement('div');
  summary.textContent = `${label}${skipped ? ` - ${skipped} skipped` : ''}`;
  preview.append(summary);
  const list = document.createElement('ul');
  list.className = 'file-list';
  files.slice(0, 8).forEach((file) => {
    const item = document.createElement('li');
    item.textContent = typeof file === 'string' ? file : file.path;
    list.append(item);
  });
  if (files.length > 8) {
    const rest = document.createElement('li');
    rest.textContent = `and ${files.length - 8} more`;
    list.append(rest);
  }
  preview.append(list);
  preview.classList.remove('hidden');
}

async function loadFiles(fileList) {
  setError(''); clearResult();
  const sourceFiles = [...fileList];
  const candidates = sourceFiles.filter(eligiblePath).slice(0, 100);
  if (!candidates.length) return setError('No supported files found. Choose a source folder with code, tests, or documentation.');
  let total = 0;
  const selected = [];
  for (const file of candidates) {
    total += file.size;
    if (total > 1024 * 1024) break;
    selected.push(file);
  }
  const files = await Promise.all(selected.map(async (file) => ({
    path: (file.webkitRelativePath || file.name).replace(/^[^/]+\//, ''),
    content: await file.text()
  })));
  try {
    releaseSession();
    const data = await api('/api/repo/inspect', { method: 'POST', body: JSON.stringify({ files }) });
    state.sessionId = data.sessionId;
    state.demo = false;
    showFilePreview(`${data.acceptedCount} files ready - ${(data.totalBytes / 1024).toFixed(0)} KB`, files, sourceFiles.length - selected.length + data.skippedCount);
    showMap(data);
    updateButton();
  } catch (error) { setError(error.message); }
}

input.addEventListener('change', () => loadFiles(input.files));
taskInput.addEventListener('input', updateButton);

demoButton.addEventListener('click', async () => {
  setError(''); clearResult(); demoButton.disabled = true;
  try {
    releaseSession();
    const data = await api('/api/demo', { method: 'POST', body: '{}' });
    state.sessionId = data.sessionId;
    state.demo = true;
    showFilePreview('Tiny Node app - 5 sample files', ['package.json', 'server.js', 'lib/items.js', 'test/items.test.js', 'README.md']);
    repoMap.classList.add('hidden');
    showMap(data);
    taskInput.value = 'The item endpoint returns success even when the item ID does not exist. Show the right code path and suggest a fix.';
    providerStatus.textContent = 'Demo mode';
    updateButton();
  } catch (error) { setError(error.message); }
  finally { demoButton.disabled = false; }
});

signInButton.addEventListener('click', async () => {
  setError(''); signInButton.disabled = true;
  const popup = window.open('about:blank', '_blank');
  if (!popup) {
    signInButton.disabled = false;
    setError('Your browser blocked the sign-in window. Allow pop-ups for this local app and try again.');
    return;
  }
  try {
    const data = await api('/api/auth/start', { method: 'POST', body: '{}' });
    popup.location.href = data.authorizationUrl;
    providerStatus.textContent = 'Waiting for ChatGPT sign-in';
    for (let attempt = 0; attempt < 120; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 2500));
      const status = await refreshAuthStatus();
      if (status.connected) {
        if (!status.modelAvailable) setError(status.error || 'GPT-6 Luna is not available for this account.');
        return;
      }
      if (status.error) { setError(status.error); return; }
      if (popup.closed) { setError('The ChatGPT sign-in window was closed before the connection completed.'); return; }
    }
    setError('Sign-in has not completed yet. Finish the OpenAI browser step, then try again.');
  } catch (error) {
    if (popup && !popup.closed) popup.close();
    setError(error.message);
    await refreshAuthStatus().catch(() => {});
  } finally { signInButton.disabled = false; }
});

signOutButton.addEventListener('click', async () => {
  signOutButton.disabled = true; setError('');
  try {
    const result = await api('/api/auth/signout', { method: 'POST', body: '{}' });
    await refreshAuthStatus();
    if (!result.revoked) setError('RepoPilot disconnected locally, but OpenAI could not confirm remote sign-out. You can disconnect RepoPilot from ChatGPT settings.');
  } catch (error) { setError(error.message); }
  finally { signOutButton.disabled = false; }
});

analyzeButton.addEventListener('click', async () => {
  if (!state.sessionId || state.busy) return;
  state.busy = true; updateButton(); setError(''); clearResult();
  analyzeButton.textContent = 'Finding the trail...';
  try {
    const data = await api('/api/tasks/analyze', { method: 'POST', body: JSON.stringify({ sessionId: state.sessionId, task: taskInput.value.trim() }) });
    renderResult(data);
    providerStatus.textContent = data.mode === 'chatgpt-plan' ? 'GPT-6 Luna analysis complete' : data.mode === 'demo' ? 'Demo mode' : 'Local analysis';
  } catch (error) { setError(error.message); }
  finally { state.busy = false; analyzeButton.innerHTML = 'Scout this task <span aria-hidden="true">&rarr;</span>'; updateButton(); }
});

function addSectionLabel(text) {
  const label = document.createElement('p'); label.className = 'section-label'; label.textContent = text; resultBox.append(label);
}

function renderResult(data) {
  resultBox.replaceChildren(); resultBox.classList.remove('hidden');
  const top = document.createElement('div'); top.className = 'result-top';
  const title = document.createElement('h3'); title.textContent = 'Your starting point';
  const tag = document.createElement('span'); tag.className = 'mode-tag'; tag.textContent = data.mode === 'chatgpt-plan' ? 'GPT-6 LUNA' : data.mode === 'demo' ? 'GUIDED DEMO' : 'LOCAL MATCH';
  top.append(title, tag); resultBox.append(top);
  const summary = document.createElement('p'); summary.className = 'summary'; summary.textContent = data.summary || 'No summary available.'; resultBox.append(summary);
  if (data.evidence && data.evidence.length) {
    addSectionLabel('Repository evidence');
    data.evidence.forEach((item) => {
      const card = document.createElement('article'); card.className = 'evidence-card';
      const head = document.createElement('div'); head.className = 'evidence-head';
      const file = document.createElement('strong'); file.textContent = item.path;
      const lines = document.createElement('span'); lines.textContent = `L${item.startLine}-${item.endLine}`;
      head.append(file, lines); card.append(head);
      if (item.reason) { const reason = document.createElement('p'); reason.textContent = item.reason; card.append(reason); }
      const excerpt = document.createElement('pre'); excerpt.textContent = item.excerpt || ''; card.append(excerpt); resultBox.append(card);
    });
  }
  if (data.plan && data.plan.length) {
    addSectionLabel('Suggested plan');
    const list = document.createElement('ol'); list.className = 'plan-list';
    data.plan.forEach((step) => { const li = document.createElement('li'); li.textContent = step; list.append(li); });
    resultBox.append(list);
  }
  if (data.uncertain) { const note = document.createElement('p'); note.className = 'uncertainty'; note.textContent = data.uncertaintyNote || 'Evidence is limited. Verify this hypothesis in your code before acting.'; resultBox.append(note); }
  if (data.patchDraft) {
    addSectionLabel('Patch draft - review before use');
    const patch = document.createElement('pre'); patch.className = 'patch-box'; patch.textContent = data.patchDraft; resultBox.append(patch);
    const actions = document.createElement('div'); actions.className = 'patch-actions';
    const note = document.createElement('span'); note.textContent = 'Draft only - RepoPilot never applies changes.';
    const download = document.createElement('button'); download.type = 'button'; download.className = 'copy-button'; download.textContent = 'Download .diff';
    download.addEventListener('click', () => {
      const blob = new Blob([data.patchDraft], { type: 'text/x-diff' });
      const anchor = document.createElement('a'); anchor.href = URL.createObjectURL(blob); anchor.download = 'repopilot-draft.diff'; anchor.click(); URL.revokeObjectURL(anchor.href);
    });
    actions.append(note, download); resultBox.append(actions);
  }
}

dropzone.addEventListener('dragover', (event) => { event.preventDefault(); dropzone.classList.add('dragging'); });
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragging'));
dropzone.addEventListener('drop', (event) => { event.preventDefault(); dropzone.classList.remove('dragging'); loadFiles(event.dataTransfer.files); });

window.addEventListener('beforeunload', () => {
  if (state.sessionId) fetch(`/api/sessions/${encodeURIComponent(state.sessionId)}`, { method: 'DELETE', keepalive: true }).catch(() => {});
});

refreshAuthStatus().catch(() => {
  providerStatus.textContent = 'Demo mode available';
  authNote.textContent = 'Sign-in status could not be checked. You can still use the sample demo.';
});
