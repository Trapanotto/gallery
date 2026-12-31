// Keep React out of the entry module. Vite can now fetch React, Three, the
// gallery and CSS in parallel without pulling any scene code into 2D visits.
async function start() {
  const collection = new URLSearchParams(location.search).get('mode') === '2d';
  const [{ mountGallery }, scene] = await Promise.all([
    import('./app/mount'),
    collection ? null : import('./app/page').catch(() => null),
  ]);
  mountGallery(scene?.default, collection);
}

void start().catch(() => {
  document.documentElement.classList.remove('collection');
  const status = document.getElementById('gate');
  if (status) status.textContent = document.documentElement.lang === 'en'
    ? 'Loading failed. Please reload the page.'
    : 'Laden fehlgeschlagen. Bitte Seite neu laden.';
});
