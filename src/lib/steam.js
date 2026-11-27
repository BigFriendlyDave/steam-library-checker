// Parses responses from the Steam store. Returns null for anything unexpected
// (e.g. a login page) so callers can keep their previous data.
(function (root) {
  const isIdList = (v) => Array.isArray(v) && v.every((x) => Number.isInteger(x));

  function parseUserdata(json) {
    if (!json || typeof json !== 'object') return null;
    const apps = json.rgOwnedApps;
    const packages = json.rgOwnedPackages;
    if (!isIdList(apps) || !isIdList(packages)) return null;
    const wishlist = isIdList(json.rgWishlist) ? json.rgWishlist : [];
    return { loggedIn: apps.length > 0 || packages.length > 0, apps, packages, wishlist };
  }

  function parsePackageApps(json, id) {
    if (!json || typeof json !== 'object') return null;
    const entry = json[String(id)];
    if (!entry || !entry.success || !entry.data || !Array.isArray(entry.data.apps)) return null;
    return entry.data.apps.map((a) => a.id).filter(Number.isInteger);
  }

  root.SLC = Object.assign(root.SLC || {}, { parseUserdata, parsePackageApps });
  if (typeof module !== 'undefined') module.exports = { parseUserdata, parsePackageApps };
})(typeof globalThis !== 'undefined' ? globalThis : this);
