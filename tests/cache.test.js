const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/lib/steam.js');
const { createOwnedStore, MAX_AGE_MS } = require('../src/lib/cache.js');

const HOUR = 60 * 60 * 1000;
function setup(responses) {
  const data = {};
  let t = 1000;
  let calls = 0;
  const store = createOwnedStore({
    fetchUserdata: async () => {
      const r = responses[Math.min(calls, responses.length - 1)];
      calls++;
      if (r instanceof Error) throw r;
      return r;
    },
    storage: { get: async (k) => data[k], set: async (k, v) => { data[k] = v; } },
    now: () => t,
  });
  return { store, advance: (ms) => { t += ms; }, calls: () => calls, data };
}
const OK = { rgOwnedApps: [1, 2], rgOwnedPackages: [9], rgWishlist: [4] };

test('MAX_AGE_MS is 6 hours', () => assert.equal(MAX_AGE_MS, 6 * HOUR));

test('first get fetches and caches', async () => {
  const s = setup([OK]);
  const st = await s.store.get();
  assert.deepEqual(st.apps, [1, 2]);
  assert.deepEqual(st.packages, [9]);
  assert.deepEqual(st.wishlist, [4]);
  assert.equal(st.loggedIn, true);
  assert.equal(st.updatedAt, 1000);
  assert.equal(st.error, null);
  assert.equal(s.calls(), 1);
});

test('fresh cache does not refetch', async () => {
  const s = setup([OK]);
  await s.store.get();
  s.advance(HOUR);
  await s.store.get();
  assert.equal(s.calls(), 1);
});

test('stale cache refetches', async () => {
  const s = setup([OK, { rgOwnedApps: [1, 2, 3], rgOwnedPackages: [9] }]);
  await s.store.get();
  s.advance(7 * HOUR);
  const st = await s.store.get();
  assert.equal(s.calls(), 2);
  assert.deepEqual(st.apps, [1, 2, 3]);
});

test('refresh failure keeps cache', async () => {
  const s = setup([OK, '<html>login</html>', new Error('network')]);
  await s.store.get();
  let st = await s.store.refresh();
  assert.deepEqual(st.apps, [1, 2]);
  assert.equal(st.updatedAt, 1000);
  assert.ok(st.error);
  st = await s.store.refresh();
  assert.deepEqual(st.apps, [1, 2]);
  assert.ok(st.error);
});

test('logged out keeps previous lists', async () => {
  const s = setup([OK, { rgOwnedApps: [], rgOwnedPackages: [] }]);
  await s.store.get();
  const st = await s.store.refresh();
  assert.equal(st.loggedIn, false);
  assert.deepEqual(st.apps, [1, 2]);
  assert.deepEqual(st.wishlist, [4]);
  assert.equal(st.updatedAt, 1000);
});

test('logged out with no cache', async () => {
  const s = setup([{ rgOwnedApps: [], rgOwnedPackages: [] }]);
  const st = await s.store.get();
  assert.deepEqual(st.apps, []);
  assert.equal(st.loggedIn, false);
  assert.equal(st.updatedAt, null);
});

test('no data: retries at most once a minute', async () => {
  const s = setup([{ rgOwnedApps: [], rgOwnedPackages: [] }]);
  await s.store.get();
  s.advance(10 * 1000);
  await s.store.get();
  assert.equal(s.calls(), 1);
  s.advance(60 * 1000);
  await s.store.get();
  assert.equal(s.calls(), 2);
});
