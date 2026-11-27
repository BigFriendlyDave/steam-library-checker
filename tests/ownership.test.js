const test = require('node:test');
const assert = require('node:assert/strict');
const { ownershipStatus } = require('../src/lib/ownership.js');

const owned = { apps: new Set([1, 2]), packages: new Set([9]) };
test('apps', () => {
  assert.equal(ownershipStatus({ kind: 'app', id: 1 }, owned), 'owned');
  assert.equal(ownershipStatus({ kind: 'app', id: 3 }, owned), 'not-owned');
  assert.equal(ownershipStatus({ kind: 'app', id: 1 }, null), 'unknown');
});
test('packages', () => {
  assert.equal(ownershipStatus({ kind: 'sub', id: 9 }, owned), 'owned');
  assert.equal(ownershipStatus({ kind: 'sub', id: 8 }, owned, [1, 2]), 'owned');
  assert.equal(ownershipStatus({ kind: 'sub', id: 8 }, owned, [1, 3]), 'not-owned');
  assert.equal(ownershipStatus({ kind: 'sub', id: 8 }, owned, null), 'unknown');
  assert.equal(ownershipStatus({ kind: 'sub', id: 8 }, owned, []), 'unknown');
});
test('bundles are unknown', () => {
  assert.equal(ownershipStatus({ kind: 'bundle', id: 1 }, owned), 'unknown');
});
test('wishlist', () => {
  const o = { apps: new Set([1]), packages: new Set(), wishlist: new Set([1, 5]) };
  assert.equal(ownershipStatus({ kind: 'app', id: 5 }, o), 'wishlisted');
  assert.equal(ownershipStatus({ kind: 'app', id: 1 }, o), 'owned');
  assert.equal(ownershipStatus({ kind: 'app', id: 6 }, o), 'not-owned');
  assert.equal(ownershipStatus({ kind: 'app', id: 5 }, { apps: new Set(), packages: new Set() }), 'not-owned');
  assert.equal(ownershipStatus({ kind: 'bundle', id: 5 }, o), 'unknown');
});
