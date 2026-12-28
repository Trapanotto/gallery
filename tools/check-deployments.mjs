// The two base paths produce different bundle names even for identical sources.
const [pages = 'https://trapanotto.github.io/gallery/', vps = 'https://gallery.trapanotto.ch/'] = process.argv.slice(2);

async function inspect(label, url) {
  const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`${url} – HTTP ${response.status}`);
  const html = await response.text();
  const revision = html.match(/<meta\b[^>]*name=["']gallery-revision["'][^>]*content=["']([^"']+)["']/i)?.[1];
  const entry = html.match(/<script\b[^>]*src=["']([^"']*\/assets\/index-[^"']+\.js)["']/i)?.[1];
  console.log(label, url, revision ?? 'ohne Versionsangabe', entry ?? 'kein Einstiegsskript');
  return entry && /^[a-f0-9]{40}$/.test(revision) ? revision : null;
}

const results = await Promise.allSettled([inspect('Pages', pages), inspect('VPS', vps)]);
for (const result of results) {
  if (result.status === 'rejected') console.error(result.reason);
}
const [a, b] = results.map((result) => result.value);
if (!a || !b) {
  console.error('Versionsgleichheit nicht nachweisbar.');
  process.exitCode = 2;
} else if (a !== b) {
  console.error('Pages und VPS verwenden unterschiedliche Commits.');
  process.exitCode = 1;
} else {
  console.log('Beide Seiten melden denselben Commit.');
}
