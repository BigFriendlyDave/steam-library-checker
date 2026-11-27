const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/lib/steam.js');
const { createPriceStore, staleKeys, PRICE_MAX_AGE_MS } = require('../src/lib/prices.js');

const HOUR = 60 * 60 * 1000;
const po = (final) => ({ price_overview: { currency: 'USD', initial: 2000, final, discount_percent: 50, initial_formatted: '$20.00', final_formatted: '$' + (final / 100).toFixed(2) } });

function setup({ appResponse, pkgResponse } = {}) {
  const data = {};
  let t = 0;
  const appCalls = [];
  const pkgCalls = [];
  const store = createPriceStore({
    fetchAppPrices: async (ids) => {
      appCalls.push(ids);
      if (appResponse) return appResponse(ids);
      return Object.fromEntries(ids.map((id) => [id, { success: true, data: po(id % 1000) }]));
    },
    fetchPackage: async (id) => {
      pkgCalls.push(id);
      return pkgResponse ? pkgResponse(id) : { [id]: { success: true, data: { apps: [], price: { currency: 'USD', initial: 1999, final: 499, discount_percent: 75 } } } };
    },
    storage: { get: async (k) => data[k], set: async (k, v) => { data[k] = v; } },
    now: () => t,
  });
  return { store, appCalls, pkgCalls, advance: (ms) => { t += ms; } };
}

test('PRICE_MAX_AGE_MS is 1 hour', () => assert.equal(PRICE_MAX_AGE_MS, HOUR));

test('batches 120 ids into 3 requests', async () => {
  const s = setup();
  const ids = Array.from({ length: 120 }, (_, i) => 1000 + i);
  const r = await s.store.getPrices({ apps: ids, subs: [] });
  assert.equal(s.appCalls.length, 3);
  assert.ok(s.appCalls.every((c) => c.length <= 50));
  assert.equal(Object.keys(r.apps).length, 120);
  assert.equal(r.apps[1005].final, 5);
});

test('cached prices are not refetched within 1 hour', async () => {
  const s = setup();
  await s.store.getPrices({ apps: [1, 2], subs: [] });
  s.advance(HOUR - 1);
  const r = await s.store.getPrices({ apps: [1, 2], subs: [] });
  assert.equal(s.appCalls.length, 1);
  assert.equal(r.apps[2].final, 2);
});

test('refetched after 1 hour', async () => {
  const s = setup();
  await s.store.getPrices({ apps: [1], subs: [] });
  s.advance(HOUR + 1);
  await s.store.getPrices({ apps: [1], subs: [] });
  assert.equal(s.appCalls.length, 2);
});

test('missing price is cached as null', async () => {
  const s = setup({ appResponse: () => ({ 570: { success: true, data: [] } }) });
  const r = await s.store.getPrices({ apps: [570], subs: [] });
  assert.equal(r.apps[570], null);
  await s.store.getPrices({ apps: [570], subs: [] });
  assert.equal(s.appCalls.length, 1);
});

test('fetch failure gives nulls and is not cached', async () => {
  let fail = true;
  const s = setup({ appResponse: (ids) => { if (fail) throw new Error('down'); return { [ids[0]]: { success: true, data: po(300) } }; } });
  let r = await s.store.getPrices({ apps: [7], subs: [] });
  assert.equal(r.apps[7], null);
  fail = false;
  r = await s.store.getPrices({ apps: [7], subs: [] });
  assert.equal(s.appCalls.length, 2);
  assert.equal(r.apps[7].final, 300);
});

test('html response gives nulls and is not cached', async () => {
  const s = setup({ appResponse: () => '<html>' });
  const r = await s.store.getPrices({ apps: [7], subs: [] });
  assert.equal(r.apps[7], null);
  await s.store.getPrices({ apps: [7], subs: [] });
  assert.equal(s.appCalls.length, 2);
});

test('sub prices come from fetchPackage', async () => {
  const s = setup();
  const r = await s.store.getPrices({ apps: [], subs: [45615] });
  assert.deepEqual(s.pkgCalls, [45615]);
  assert.equal(r.subs[45615].finalFormatted, '$4.99');
  assert.equal(s.appCalls.length, 0);
});

test('staleKeys', () => {
  assert.deepEqual(staleKeys({ 'pkg:1': { at: 0 }, 'pkg:2': { at: 90 }, 'price:app:1': { at: 0 }, owned: {} }, 'pkg:', 100, 50), ['pkg:1']);
});
