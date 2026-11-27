const test = require('node:test');
const assert = require('node:assert/strict');
const { parseSteamLink } = require('../src/lib/links.js');

test('app link with slug and query', () => {
  assert.deepEqual(parseSteamLink('https://store.steampowered.com/app/1488200/Symphony_of_War/?snr=1'), { kind: 'app', id: 1488200 });
});
test('youtube redirect wrapping a sub link', () => {
  assert.deepEqual(parseSteamLink('https://www.youtube.com/redirect?event=video_description&q=https%3A%2F%2Fstore.steampowered.com%2Fsub%2F45615'), { kind: 'sub', id: 45615 });
});
test('bundle link', () => {
  assert.deepEqual(parseSteamLink('https://store.steampowered.com/bundle/232/'), { kind: 'bundle', id: 232 });
});
test('agecheck app link', () => {
  assert.deepEqual(parseSteamLink('https://store.steampowered.com/agecheck/app/990080/'), { kind: 'app', id: 990080 });
});
test('non-steam hosts are ignored', () => {
  assert.equal(parseSteamLink('https://example.com/app/5'), null);
  assert.equal(parseSteamLink('https://www.youtube.com/@nookrium'), null);
  assert.equal(parseSteamLink('not a url'), null);
});
test('only store-page links count', () => {
  assert.equal(parseSteamLink('https://store.steampowered.com/news/app/1488200/view/1'), null);
  assert.equal(parseSteamLink('https://store.steampowered.com/recommended/morelike/app/1488200/'), null);
});
