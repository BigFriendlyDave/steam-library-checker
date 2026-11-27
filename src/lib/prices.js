// Current Steam prices, batched and cached for an hour. Fetching/storage are injected for tests.
(function (root) {
  const PRICE_MAX_AGE_MS = 60 * 60 * 1000;
  const BATCH = 50;
  const lib = () => (root.SLC && root.SLC.parseAppPrices ? root.SLC : require('./steam.js'));

  // Keys with the given prefix whose entry is older than maxAgeMs.
  function staleKeys(all, prefix, now, maxAgeMs) {
    return Object.keys(all).filter((k) => k.startsWith(prefix) && all[k] && typeof all[k].at === 'number' && now - all[k].at > maxAgeMs);
  }

  function createPriceStore({ fetchAppPrices, fetchPackage, storage, now }) {
    async function cached(key) {
      const e = await storage.get(key);
      return e && now() - e.at < PRICE_MAX_AGE_MS ? e : null;
    }

    async function appPrices(ids) {
      const out = {};
      const missing = [];
      for (const id of ids) {
        const e = await cached('price:app:' + id);
        if (e) out[id] = e.price;
        else missing.push(id);
      }
      for (let i = 0; i < missing.length; i += BATCH) {
        const chunk = missing.slice(i, i + BATCH);
        let parsed = {};
        try {
          parsed = lib().parseAppPrices(await fetchAppPrices(chunk));
        } catch {
          parsed = {};
        }
        for (const id of chunk) {
          if (id in parsed) {
            out[id] = parsed[id];
            await storage.set('price:app:' + id, { price: parsed[id], at: now() });
          } else {
            out[id] = null; // request failed: show no price, try again next time
          }
        }
      }
      return out;
    }

    async function subPrices(ids) {
      const out = {};
      for (const id of ids) {
        const e = await cached('price:sub:' + id);
        if (e) { out[id] = e.price; continue; }
        let d = null;
        try {
          d = lib().parsePackageDetails(await fetchPackage(id), id);
        } catch {
          d = null;
        }
        out[id] = d ? d.price : null;
        if (d) await storage.set('price:sub:' + id, { price: d.price, at: now() });
      }
      return out;
    }

    async function getPrices({ apps = [], subs = [] } = {}) {
      const uniq = (a) => [...new Set(a.map(Number).filter(Number.isInteger))];
      return { apps: await appPrices(uniq(apps)), subs: await subPrices(uniq(subs)) };
    }

    return { getPrices };
  }

  root.SLC = Object.assign(root.SLC || {}, { createPriceStore, staleKeys, PRICE_MAX_AGE_MS });
  if (typeof module !== 'undefined') module.exports = { createPriceStore, staleKeys, PRICE_MAX_AGE_MS };
})(typeof globalThis !== 'undefined' ? globalThis : this);
