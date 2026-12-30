import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { defaultFilters, filterWorks, workLink } from './collection.ts';
import { TRAILS } from './trails.ts';
import { PAINTING_SLOTS } from './architecture-spec.ts';

const counts = new Map();
const works = JSON.parse(readFileSync(new URL('../../public/art/manifest.json', import.meta.url))).map(art => {
  const i = counts.get(art.category) ?? 0;
  counts.set(art.category, i + 1);
  return { ...art, id: art.category + '-' + i };
});
const search = (patch, saved = []) => filterWorks(works, { ...defaultFilters, ...patch }, new Set(saved));

test('all displayed works have unique English and German notes and valid destinations', () => {
  for (const key of ['description', 'descriptionDe']) {
    assert.equal(new Set(works.map(w => w[key])).size, 200);
    assert.ok(works.every(w => w[key].length > 25));
  }
  assert.deepEqual(works.map(w => w.id).sort(), PAINTING_SLOTS.map(p => p.id).sort());
});

test('title, motif, room, floor, wing and favourites combine without changing order', () => {
  assert.equal(search({ query: 'Gletscherspalte' })[0].title, 'Stairway of Ice');
  assert.equal(search({ query: 'blue whale' })[0].id, '12-0');
  assert.equal(search({ room: '0', floor: '0' }).length, 10);
  assert.equal(search({ wing: 'oneiric', floor: '1' }).length, 50);
  assert.deepEqual(search({ saved: true, wing: 'helvetia' }, ['7-0','19-0']).map(a => a.id), ['7-0']);
  for (const tour of TRAILS) assert.deepEqual(search({ tour: tour.id }).map(a => a.id), tour.stops.map(s => s.art));
});

test('share links keep the deployment base and omit personal parameters', () => {
  const url = 'https://example.org/gallery/?diagnose#cabinet=private';
  assert.equal(workLink(url, '7-0', 'de'), 'https://example.org/gallery/?mode=2d&work=7-0&lang=de');
  assert.equal(workLink(url, '7-0', 'en', '3d'), 'https://example.org/gallery/?work=7-0&lang=en');
});

test('repeated searches respect edits and replacements with the same artwork ID', () => {
  const work = { ...works[0], title: 'Morning', description: 'dawn', descriptionDe: 'Morgengrauen' };
  const matches = (query, item = work) => filterWorks([item], { ...defaultFilters, query }, new Set()).length;
  assert.equal(matches('MORNING morgengrauen'), 1);
  work.descriptionDe = 'Abendrot';
  assert.equal(matches('Morgengrauen'), 0);
  assert.equal(matches('abendrot'), 1);
  assert.equal(matches('dawn', { ...work, description: 'sunset' }), 0);
  work.category = 6;
  assert.equal(matches('clockwork botanica'), 1);
});
