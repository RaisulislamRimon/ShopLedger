'use strict';

function parseModelJson(raw) {
  if (typeof raw !== 'string') throw new Error('The AI response was empty. Try again.');
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try { return JSON.parse(cleaned); } catch (_error) { throw new Error('The AI returned an unreadable response. Try again.'); }
}

function validateResponse(data, retrieved) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('The AI returned an invalid response.');
  const summary = typeof data.summary === 'string' ? data.summary.trim().slice(0, 1200) : '';
  if (!summary) throw new Error('The AI response did not include a summary. Try again.');
  const available = new Map(retrieved.map((item) => [item.path, item]));
  const evidence = [];
  for (const item of Array.isArray(data.evidence) ? data.evidence.slice(0, 6) : []) {
    const source = item && available.get(item.path);
    const startLine = Number(item && item.startLine);
    const endLine = Number(item && item.endLine);
    if (!source || !Number.isInteger(startLine) || !Number.isInteger(endLine) || startLine < source.startLine || endLine < startLine || endLine > source.endLine || endLine - startLine > 12) continue;
    const snippetLines = source.content.split('\n').map((line) => line.replace(/^\d+: /, ''));
    const snippetOffset = startLine - source.startLine;
    evidence.push({
      path: source.path,
      startLine,
      endLine,
      excerpt: snippetLines.slice(snippetOffset, snippetOffset + (endLine - startLine + 1)).join('\n'),
      reason: typeof item.reason === 'string' ? item.reason.trim().slice(0, 240) : ''
    });
  }
  const plan = Array.isArray(data.plan)
    ? data.plan.filter((step) => typeof step === 'string' && step.trim()).slice(0, 6).map((step) => step.trim().slice(0, 300))
    : [];
  const patchDraft = typeof data.patchDraft === 'string' && data.patchDraft.trim() ? data.patchDraft.slice(0, 12000) : null;
  return {
    summary,
    evidence,
    plan,
    patchDraft,
    uncertain: evidence.length === 0,
    uncertaintyNote: evidence.length === 0 ? 'No verifiable file citations were returned. Treat this as a hypothesis and inspect the repository before acting.' : null
  };
}

module.exports = { parseModelJson, validateResponse };
