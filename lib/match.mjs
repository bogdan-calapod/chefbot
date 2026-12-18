import { normText } from './util.mjs';

export function tokens(s, stopwords = []) {
  const stop = new Set(stopwords.map(normText));
  return normText(s).split(' ').filter(Boolean).filter((t) => !stop.has(t));
}

export function matchTargets(products, targets, stopwords = []) {
  const out = [];
  const seen = new Set();

  for (const target of targets) {
    const tt = tokens(target, stopwords);
    if (!tt.length) continue;

    for (const p of products) {
      const pt = new Set(tokens(p.name, stopwords));
      if (!tt.every((t) => pt.has(t))) continue;
      if (seen.has(p.key)) continue;
      seen.add(p.key);
      out.push({ target, key: p.key, name: p.name, cat: p.cat });
    }
  }
  return out;
}

export function pickRandom(arr, rnd = Math.random) {
  if (!arr.length) return null;
  return arr[Math.floor(rnd() * arr.length)];
}
