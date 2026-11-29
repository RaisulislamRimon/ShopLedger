'use strict';

const stopWords = new Set(('about after again also among because before being below between both could does doing during each few from further have having here into itself just more most other over same some such than that their them then there these they this those through under until very what when where which while with would your file files code change issue bug feature fix make update please should repo repository').split(' '));

function tokens(text) {
  const expanded = String(text).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ');
  return (expanded.toLowerCase().match(/[a-z0-9]{2,}/g) || [])
    .filter((word) => !stopWords.has(word));
}

function retrieve(files, task, options = {}) {
  const maxChars = options.maxChars || 18000;
  const maxFiles = options.maxFiles || 12;
  const terms = [...new Set(tokens(task))];
  const termSet = new Set(terms);
  const ranked = files.map((file) => {
    const words = tokens(file.content);
    const counts = new Map();
    for (const word of words) counts.set(word, (counts.get(word) || 0) + 1);
    let score = 0;
    for (const term of terms) {
      const occurrences = (counts.get(term) || 0) + (file.path.toLowerCase().includes(term) ? 1 : 0);
      if (occurrences) score += Math.min(occurrences, 8) * (file.path.toLowerCase().includes(term) ? 4 : 1);
    }
    const lines = file.content.split('\n');
    let bestLine = 0;
    let bestLineScore = 0;
    lines.forEach((line, index) => {
      const lineWords = tokens(line);
      const lineScore = lineWords.reduce((sum, word) => sum + (termSet.has(word) ? 1 : 0), 0);
      if (lineScore > bestLineScore) { bestLine = index; bestLineScore = lineScore; }
    });
    return { file, score, lines, bestLine };
  }).sort((a, b) => b.score - a.score || a.file.path.localeCompare(b.file.path));

  const selected = ranked.filter((item) => item.score > 0).slice(0, maxFiles);
  if (!selected.length) return [];
  let budget = maxChars;
  const results = [];
  for (const item of selected) {
    if (budget < 160) break;
    const cap = Math.min(item.lines.length, Math.max(8, Math.floor(budget / Math.max(1, selected.length)) / 80));
    const offset = Math.max(0, Math.min(item.bestLine - Math.floor(cap / 2), item.lines.length - cap));
    const chunkLines = item.lines.slice(offset, offset + cap);
    const excerpt = chunkLines.map((line, index) => `${offset + index + 1}: ${line}`).join('\n');
    const bounded = excerpt.slice(0, budget);
    const includedLineNumbers = bounded.match(/^(\d+):/gm) || [];
    const lastNumber = includedLineNumbers.length ? includedLineNumbers[includedLineNumbers.length - 1].match(/^(\d+):/) : null;
    results.push({
      path: item.file.path,
      score: item.score,
      startLine: offset + 1,
      endLine: lastNumber ? Number(lastNumber[1]) : offset,
      content: bounded
    });
    budget -= bounded.length;
  }
  return results;
}

module.exports = { tokens, retrieve };
