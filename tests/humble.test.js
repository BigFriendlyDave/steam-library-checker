const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { extractHumbleItems, normalizeTitle, pickSteamMatch, createTitleMatcher, MATCH_MAX_AGE_MS } = require('../src/lib/humble.js');

const fixture = (n) => fs.readFileSync(path.join(__dirname, 'fixtures', n), 'utf8');

test('extracts bundle games and whether they are Steam keys', () => {
  assert.deepEqual(extractHumbleItems(fixture('humble-bundle.html')), [
    { title: 'Zoominoes', steam: true },
    { title: 'Into The Grid', steam: true },
    { title: 'Hungry Horrors', steam: true },
    { title: 'Panzer Deck', steam: true },
    { title: 'STICKER/BALL', steam: true },
    { title: 'Lost For Swords', steam: true },
    { title: 'Doors of Insanity: ReOpened', steam: true },
  ]);
});
test('extracts Choice games; non-Steam items are marked steam:false', () => {
  const items = extractHumbleItems(fixture('humble-choice.html'));
  const byTitle = Object.fromEntries(items.map((i) => [i.title, i.steam]));
  assert.equal(byTitle['Space Haven'], true);
  assert.equal(byTitle['Mafia: The Old Country'], true);
  assert.equal(byTitle['The Outer Worlds 2'], false);
});
test('no data → empty list', () => {
  assert.deepEqual(extractHumbleItems('<html></html>'), []);
  assert.deepEqual(extractHumbleItems(null), []);
});

test('normalizeTitle', () => {
  assert.equal(normalizeTitle(' STICKER/BALL '), 'sticker ball');
  assert.equal(normalizeTitle('DYSMANTLE™'), 'dysmantle');
  assert.equal(normalizeTitle('Yakuza 6: The Song of Life'), 'yakuza 6 the song of life');
  assert.equal(normalizeTitle('Mafia®: The Old Country'), 'mafia the old country');
  assert.equal(normalizeTitle('Café Owner'), 'cafe owner');
});

const search = (items) => ({ total: items.length, items: items.map(([id, name]) => ({ type: 'app', id, name })) });
test('pickSteamMatch takes an exact (normalized) name match only', () => {
  assert.equal(pickSteamMatch('Into The Grid', search([[2576200, 'Into The Grid'], [3132890, 'Into The Grid Demo']])), 2576200);
  assert.equal(pickSteamMatch('STICKER/BALL', search([[3537690, ' STICKER/BALL'], [3870380, ' STICKER/BALL Demo']])), 3537690);
  assert.equal(pickSteamMatch('Space Haven', search([[979110, 'Space Haven Demo']])), null);
  assert.equal(pickSteamMatch('Space Haven', search([])), null);
  assert.equal(pickSteamMatch('Space Haven', '<html>'), null);
});
test('pickSteamMatch: two exact matches is ambiguous → null', () => {
  assert.equal(pickSteamMatch('Doom', search([[1, 'DOOM'], [2, 'Doom']])), null);
});

function setup(respond) {
  const data = {};
  let t = 0;
  const calls = [];
  const m = createTitleMatcher({
    search: async (title) => { calls.push(title); return respond(title); },
    storage: { get: async (k) => data[k], set: async (k, v) => { data[k] = v; } },
    now: () => t,
  });
  return { m, calls, advance: (ms) => { t += ms; } };
}
test('MATCH_MAX_AGE_MS is 30 days', () => assert.equal(MATCH_MAX_AGE_MS, 30 * 24 * 60 * 60 * 1000));
test('matcher caches matches for 30 days and misses for 1 day', async () => {
  const s = setup((t) => (t === 'Zoominoes' ? search([[3282420, 'Zoominoes']]) : search([])));
  let r = await s.m.find(['Zoominoes', 'Nope']);
  assert.deepEqual(r, { Zoominoes: 3282420, Nope: null });
  s.advance(2 * 24 * 60 * 60 * 1000);
  r = await s.m.find(['Zoominoes', 'Nope']);
  assert.deepEqual(s.calls, ['Zoominoes', 'Nope', 'Nope']);
});
test('matcher does not cache failures', async () => {
  let fail = true;
  const s = setup(() => { if (fail) throw new Error('down'); return search([[1, 'X']]); });
  assert.deepEqual(await s.m.find(['X']), { X: null });
  fail = false;
  assert.deepEqual(await s.m.find(['X']), { X: 1 });
});
