// Owned-games cache. Fetching/storage are injected so this is testable in Node.
(function (root) {
  const MAX_AGE_MS = 6 * 60 * 60 * 1000;
  const RETRY_MS = 60 * 1000; // when we have no data yet, don't hammer Steam
  const KEY = 'owned';
  const EMPTY = { apps: [], packages: [], wishlist: [], updatedAt: null, loggedIn: false, error: null, checkedAt: null };

  function createOwnedStore({ fetchUserdata, storage, now }) {
    const parseUserdata = (root.SLC && root.SLC.parseUserdata) || require('./steam.js').parseUserdata;
    let inflight = null;

    async function load() {
      return Object.assign({}, EMPTY, (await storage.get(KEY)) || {});
    }

    async function doRefresh() {
      const prev = await load();
      const next = Object.assign({}, prev, { checkedAt: now() });
      let parsed = null;
      try {
        parsed = parseUserdata(await fetchUserdata());
        if (!parsed) next.error = 'Steam returned something unexpected';
      } catch (e) {
        next.error = 'Could not reach Steam: ' + (e && e.message ? e.message : e);
      }
      if (parsed && parsed.loggedIn) {
        Object.assign(next, { apps: parsed.apps, packages: parsed.packages, wishlist: parsed.wishlist, updatedAt: now(), loggedIn: true, error: null });
      } else if (parsed) {
        Object.assign(next, { loggedIn: false, error: null });
      }
      await storage.set(KEY, next);
      return next;
    }

    function refresh() {
      if (!inflight) inflight = doRefresh().finally(() => { inflight = null; });
      return inflight;
    }

    async function get() {
      const st = await load();
      const t = now();
      const hasData = st.updatedAt !== null;
      const recentlyChecked = st.checkedAt !== null && t - st.checkedAt < RETRY_MS;
      if (hasData && t - st.updatedAt < MAX_AGE_MS) return st;
      if (recentlyChecked) return st;
      return refresh();
    }

    return { get, refresh };
  }

  root.SLC = Object.assign(root.SLC || {}, { createOwnedStore, MAX_AGE_MS });
  if (typeof module !== 'undefined') module.exports = { createOwnedStore, MAX_AGE_MS };
})(typeof globalThis !== 'undefined' ? globalThis : this);
