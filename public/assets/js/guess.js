// "It knows the way back": fuzzy-match the broken URL against the real pages.

export const ROUTES = [
  { path: '/', title: 'Home', words: ['home', 'index', 'main', 'start'], blurb: 'The front door.' },
  { path: '/about', title: 'About', words: ['about', 'team', 'who', 'story', 'company'], blurb: 'Who made this and why.' },
  { path: '/pricing', title: 'Pricing', words: ['pricing', 'price', 'prices', 'plans', 'plan', 'cost', 'buy', 'subscribe'], blurb: 'What it costs (nothing).' },
  { path: '/blog', title: 'Blog', words: ['blog', 'posts', 'post', 'news', 'articles', 'article', 'writing'], blurb: 'Notes from the build.' },
  { path: '/contact', title: 'Contact', words: ['contact', 'email', 'mail', 'help', 'support', 'reach', 'talk'], blurb: 'How to reach us.' },
];

// Edit distance where swapping two neighbouring letters counts as one typo (blgo -> blog).
function lev(a, b) {
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 0; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[m][n];
}

const sim = (a, b) => 1 - lev(a, b) / Math.max(a.length, b.length);

function score(token, word) {
  let s = sim(token, word);
  // People rarely mistype the first letter, so 'lost' is not 'cost' and 'deep' is not 'help'.
  if (token[0] !== word[0]) s *= 0.7;
  if (token.length >= 3 && (word.startsWith(token) || token.startsWith(word))) s = Math.max(s, 0.8);
  return s;
}

export function guessRoute(path) {
  const tokens = String(path).toLowerCase().split(/[/\-_.\s+%]+/).filter((x) => x.length > 1).slice(0, 12);
  let best = null;
  let bestScore = 0;
  for (const r of ROUTES) {
    if (r.path === '/') continue;
    for (const tok of tokens) {
      for (const w of r.words) {
        const s = score(tok.slice(0, 30), w);
        if (s > bestScore) { bestScore = s; best = r; }
      }
    }
  }
  return bestScore > 0.6 ? best : null;
}

export function searchSite(q) {
  q = String(q || '').toLowerCase().trim();
  if (!q) return ROUTES;
  return ROUTES.filter((r) =>
    r.title.toLowerCase().includes(q) ||
    r.blurb.toLowerCase().includes(q) ||
    r.words.some((w) => w.includes(q) || score(q, w) >= 0.7));
}
