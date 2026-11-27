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

  const money = (cents, currency) => {
    try {
      return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cents / 100);
    } catch {
      return null;
    }
  };

  // Price = {final, initial, discount, finalFormatted, initialFormatted} (amounts in cents)
  function toPrice(final, initial, discount, finalFormatted, initialFormatted) {
    if (![final, initial, discount].every(Number.isFinite) || !finalFormatted || !initialFormatted) return null;
    return { final, initial, discount, finalFormatted, initialFormatted };
  }

  function parseAppPrices(json) {
    const out = {};
    if (!json || typeof json !== 'object') return out;
    for (const [id, entry] of Object.entries(json)) {
      const p = entry && entry.success && entry.data && entry.data.price_overview;
      out[Number(id)] = p
        ? toPrice(p.final, p.initial, p.discount_percent, p.final_formatted, p.initial_formatted)
        : null;
    }
    return out;
  }

  function parsePackageDetails(json, id) {
    if (!json || typeof json !== 'object') return null;
    const entry = json[String(id)];
    if (!entry || !entry.success || !entry.data || !Array.isArray(entry.data.apps)) return null;
    const apps = entry.data.apps.map((a) => a.id).filter(Number.isInteger);
    const p = entry.data.price;
    const price = p
      ? toPrice(p.final, p.initial, p.discount_percent, money(p.final, p.currency), money(p.initial, p.currency))
      : null;
    return { apps, price };
  }

  function parsePackageApps(json, id) {
    const d = parsePackageDetails(json, id);
    return d ? d.apps : null;
  }

  function formatPrice(price) {
    if (!price) return null;
    if (price.discount > 0) return { text: '-' + price.discount + '% ' + price.finalFormatted, title: 'Was ' + price.initialFormatted };
    return { text: price.finalFormatted, title: '' };
  }

  root.SLC = Object.assign(root.SLC || {}, { parseUserdata, parsePackageApps, parsePackageDetails, parseAppPrices, formatPrice });
  if (typeof module !== 'undefined') module.exports = { parseUserdata, parsePackageApps, parsePackageDetails, parseAppPrices, formatPrice };
})(typeof globalThis !== 'undefined' ? globalThis : this);
