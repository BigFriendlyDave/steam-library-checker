const test = require('node:test');
const assert = require('node:assert/strict');
const { parseUserdata, parsePackageApps } = require('../src/lib/steam.js');

test('parseUserdata logged in', () => {
  assert.deepEqual(parseUserdata({ rgOwnedApps: [10, 20], rgOwnedPackages: [5], rgWishlist: [] }), { loggedIn: true, apps: [10, 20], packages: [5], wishlist: [] });
});
test('parseUserdata logged out', () => {
  assert.deepEqual(parseUserdata({ rgOwnedApps: [], rgOwnedPackages: [] }), { loggedIn: false, apps: [], packages: [], wishlist: [] });
});
test('parseUserdata rejects non-JSON-shaped data', () => {
  assert.equal(parseUserdata('<html>login</html>'), null);
  assert.equal(parseUserdata({}), null);
  assert.equal(parseUserdata(null), null);
});
test('parsePackageApps', () => {
  assert.deepEqual(parsePackageApps({ 45615: { success: true, data: { apps: [{ id: 38400 }, { id: 38410 }] } } }, 45615), [38400, 38410]);
  assert.equal(parsePackageApps({ 45615: { success: false } }, 45615), null);
  assert.equal(parsePackageApps('<html>', 45615), null);
});
test('parseUserdata wishlist', () => {
  assert.deepEqual(parseUserdata({ rgOwnedApps: [1], rgOwnedPackages: [], rgWishlist: [7, 8] }).wishlist, [7, 8]);
  assert.deepEqual(parseUserdata({ rgOwnedApps: [1], rgOwnedPackages: [] }).wishlist, []);
  assert.deepEqual(parseUserdata({ rgOwnedApps: [1], rgOwnedPackages: [], rgWishlist: 'x' }).wishlist, []);
});

const { parseAppPrices, parsePackageDetails, formatPrice } = require('../src/lib/steam.js');
test('formatPrice', () => {
  assert.deepEqual(formatPrice({ final: 899, initial: 2999, discount: 70, finalFormatted: '$8.99', initialFormatted: '$29.99' }), { text: '-70% $8.99', title: 'Was $29.99' });
  assert.deepEqual(formatPrice({ final: 899, initial: 899, discount: 0, finalFormatted: '$8.99', initialFormatted: '$8.99' }), { text: '$8.99', title: '' });
  assert.equal(formatPrice(null), null);
});
test('parseAppPrices', () => {
  assert.deepEqual(parseAppPrices({
    2292800: { success: true, data: { price_overview: { currency: 'USD', initial: 1999, final: 999, discount_percent: 50, initial_formatted: '$19.99', final_formatted: '$9.99' } } },
    570: { success: true, data: [] },
    1: { success: false },
  }), {
    2292800: { final: 999, initial: 1999, discount: 50, finalFormatted: '$9.99', initialFormatted: '$19.99' },
    570: null,
    1: null,
  });
  assert.deepEqual(parseAppPrices('<html>'), {});
});
test('parsePackageDetails', () => {
  assert.deepEqual(parsePackageDetails({ 45615: { success: true, data: { apps: [{ id: 38400 }], price: { currency: 'USD', initial: 1999, final: 499, discount_percent: 75 } } } }, 45615),
    { apps: [38400], price: { final: 499, initial: 1999, discount: 75, finalFormatted: '$4.99', initialFormatted: '$19.99' } });
  assert.deepEqual(parsePackageDetails({ 9: { success: true, data: { apps: [{ id: 1 }] } } }, 9), { apps: [1], price: null });
  assert.equal(parsePackageDetails({ 9: { success: false } }, 9), null);
});
