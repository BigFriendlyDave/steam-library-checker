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
