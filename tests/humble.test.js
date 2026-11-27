const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { extractHumbleItems, normalizeTitle, pickSteamMatch, createTitleMatcher, MATCH_MAX_AGE_MS, makersOverlap, isHumbleGamePage, withMakers } = require('../src/lib/humble.js');

const fixture = (n) => fs.readFileSync(path.join(__dirname, 'fixtures', n), 'utf8');

test('extracts bundle games and whether they are Steam keys', () => {
  assert.deepEqual(extractHumbleItems(fixture('humble-bundle.html')).map(({ title, steam }) => ({ title, steam })), [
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

function setup(respond, makersFor = () => ({ developers: ['Dev'], publishers: [] })) {
  const data = {};
  let t = 0;
  const calls = [];
  const m = createTitleMatcher({
    search: async (title) => { calls.push(title); return respond(title); },
    details: async (appid) => ({ [appid]: { success: true, data: makersFor(appid) } }),
    storage: { get: async (k) => data[k], set: async (k, v) => { data[k] = v; } },
    now: () => t,
  });
  return { m, calls, advance: (ms) => { t += ms; } };
}
test('MATCH_MAX_AGE_MS is 30 days', () => assert.equal(MATCH_MAX_AGE_MS, 30 * 24 * 60 * 60 * 1000));
test('matcher caches matches for 30 days and misses for 1 day', async () => {
  const s = setup((t) => (t === 'Zoominoes' ? search([[3282420, 'Zoominoes']]) : search([])));
  const items = [{ title: 'Zoominoes', makers: ['Dev'] }, { title: 'Nope', makers: [] }];
  let r = await s.m.find(items);
  assert.deepEqual(r, { Zoominoes: { appid: 3282420, verified: true }, Nope: { appid: null, reason: 'no-match' } });
  s.advance(2 * 24 * 60 * 60 * 1000);
  r = await s.m.find(items);
  assert.deepEqual(s.calls, ['Zoominoes', 'Nope', 'Nope']);
});
test('matcher does not cache failures', async () => {
  let fail = true;
  const s = setup(() => { if (fail) throw new Error('down'); return search([[1, 'X']]); });
  assert.deepEqual(await s.m.find([{ title: 'X', makers: ['Dev'] }]), { X: null });
  fail = false;
  assert.deepEqual(await s.m.find([{ title: 'X', makers: ['Dev'] }]), { X: { appid: 1, verified: true } });
});

test('extracts developers/publishers with each item', () => {
  const items = extractHumbleItems(fixture('humble-bundle.html'));
  assert.deepEqual(items.find((i) => i.title === 'Zoominoes').makers, ['Starlight Games']);
  assert.ok(items.find((i) => i.title === 'Into The Grid').makers.includes('Flatline Studios'));
  const choice = extractHumbleItems(fixture('humble-choice.html'));
  assert.ok(choice.find((i) => i.title === 'Space Haven').makers.includes('Bugbyte Ltd.'));
});

test('makersOverlap tolerates company suffixes and small naming differences', () => {
  assert.equal(makersOverlap(['Starlight Games'], ['Starlight Games inc.']), true);
  assert.equal(makersOverlap(['Bugbyte Ltd.'], ['Bugbyte']), true);
  assert.equal(makersOverlap(['Hangar 13'], ['Hangar 13', '2K']), true);
  assert.equal(makersOverlap(['Clumsy Bear Studio'], ['Some Other Company']), false);
  assert.equal(makersOverlap(['SEGA'], ['SEGA of America, Inc.']), true);
  assert.equal(makersOverlap(['Co'], ['Coffee Stain']), false, 'tiny names must match exactly');
});

test('matcher: same name but different developer → not trusted', async () => {
  const s = setup(() => search([[3048840, 'Hungry Horrors']]), () => ({ developers: ['Some Other Company'], publishers: [] }));
  assert.deepEqual(await s.m.find([{ title: 'Hungry Horrors', makers: ['Clumsy Bear Studio'] }]),
    { 'Hungry Horrors': { appid: null, reason: 'different-developer' } });
});

test('matcher: no developer info on one side → match by name only, flagged unverified', async () => {
  const s = setup(() => search([[5, 'Thing']]), () => ({ developers: ['Dev'] }));
  assert.deepEqual(await s.m.find([{ title: 'Thing', makers: [] }]), { Thing: { appid: 5, verified: false } });
});

test('matcher: Steam details failing is not cached', async () => {
  let fail = true;
  const data = {};
  const m = createTitleMatcher({
    search: async () => search([[5, 'Thing']]),
    details: async (id) => { if (fail) throw new Error('down'); return { [id]: { success: true, data: { developers: ['Dev'] } } }; },
    storage: { get: async (k) => data[k], set: async (k, v) => { data[k] = v; } },
    now: () => 0,
  });
  assert.deepEqual(await m.find([{ title: 'Thing', makers: ['Dev'] }]), { Thing: null });
  fail = false;
  assert.deepEqual(await m.find([{ title: 'Thing', makers: ['Dev'] }]), { Thing: { appid: 5, verified: true } });
});

test('only bundle and Choice pages are scanned', () => {
  assert.equal(isHumbleGamePage('/games/deck-the-halls-with-deckbuilders'), true);
  assert.equal(isHumbleGamePage('/membership'), true);
  assert.equal(isHumbleGamePage('/membership/november-2026'), true);
  assert.equal(isHumbleGamePage('/store'), false);
  assert.equal(isHumbleGamePage('/store/search'), false);
  assert.equal(isHumbleGamePage('/home/keys'), false);
  assert.equal(isHumbleGamePage('/home/library'), true);
  assert.equal(isHumbleGamePage('/home/library/content/abc'), true);
  assert.equal(isHumbleGamePage('/'), false);
});

test('makersOverlap recognises initials (Ryu Ga Gotoku Studio = RGG Studio)', () => {
  assert.equal(makersOverlap(['Ryu Ga Gotoku Studio'], ['RGG Studio', 'SEGA']), true);
  assert.equal(makersOverlap(['Clumsy Bear Studio'], ['XYZ Studio']), false);
  assert.equal(makersOverlap(['Two Words'], ['TW']), false, 'two-letter initials are too weak');
});

test('library: titles from the page get developers from matching page data (by normalized name)', () => {
  const pageItems = [{ title: 'DYSMANTLE', steam: true, makers: ['10tons'] }, { title: 'Space Haven', steam: true, makers: ['Bugbyte Ltd.'] }];
  assert.deepEqual(withMakers(['Dysmantle', 'Space Haven', 'Crisol: Theatre of Idols'], pageItems), [
    { title: 'Dysmantle', makers: ['10tons'] },
    { title: 'Space Haven', makers: ['Bugbyte Ltd.'] },
    { title: 'Crisol: Theatre of Idols', makers: [] },
  ]);
});
