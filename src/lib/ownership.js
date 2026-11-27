// Decides owned / not-owned / unknown. Never guesses: any doubt is 'unknown'.
(function (root) {
  // owned: { apps: Set<number>, packages: Set<number>, wishlist?: Set<number> } | null
  // packageApps: app ids inside a sub, or null/undefined when unknown
  function ownershipStatus(link, owned, packageApps) {
    if (!owned || !link) return 'unknown';
    if (link.kind === 'app') {
      if (owned.apps.has(link.id)) return 'owned';
      return owned.wishlist && owned.wishlist.has(link.id) ? 'wishlisted' : 'not-owned';
    }
    if (link.kind === 'sub') {
      if (owned.packages.has(link.id)) return 'owned';
      if (!Array.isArray(packageApps) || packageApps.length === 0) return 'unknown';
      return packageApps.every((id) => owned.apps.has(id)) ? 'owned' : 'not-owned';
    }
    return 'unknown';
  }

  root.SLC = Object.assign(root.SLC || {}, { ownershipStatus });
  if (typeof module !== 'undefined') module.exports = { ownershipStatus };
})(typeof globalThis !== 'undefined' ? globalThis : this);
