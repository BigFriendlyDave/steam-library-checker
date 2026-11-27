// Background service worker: owns all requests to Steam and the cache.
importScripts('lib/steam.js', 'lib/cache.js', 'lib/prices.js', 'lib/reviews.js', 'lib/humble.js');

const STORE = 'https://store.steampowered.com';
const FETCH_TIMEOUT_MS = 8000; // Steam is slow during big sales; never hang forever
const storage = {
  get: async (k) => (await chrome.storage.local.get(k))[k],
  set: async (k, v) => chrome.storage.local.set({ [k]: v }),
};

async function fetchText(url) {
  const res = await fetch(url, { credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.text();
}

async function fetchJson(url) {
  const res = await fetch(url, { credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return text; // e.g. a login page; parsers reject it
  }
}

const owned = SLC.createOwnedStore({
  fetchUserdata: () => fetchJson(STORE + '/dynamicstore/userdata/?t=' + Date.now()),
  storage,
  now: () => Date.now(),
});

const PKG_MAX_AGE_MS = 24 * 60 * 60 * 1000;

const titles = SLC.createTitleMatcher({
  search: (title) => fetchJson(STORE + '/api/storesearch/?l=english&cc=us&term=' + encodeURIComponent(title)),
  details: (appid) => fetchJson(STORE + '/api/appdetails?appids=' + appid + '&filters=developers,publishers'),
  storage,
  now: () => Date.now(),
});

const reviews = SLC.createReviewStore({
  fetchPage: (id) => fetchText(STORE + '/app/' + id + '/'),
  storage,
  now: () => Date.now(),
});
const packageUrl = (id) => STORE + '/api/packagedetails?packageids=' + id;

const prices = SLC.createPriceStore({
  fetchAppPrices: (ids) => fetchJson(STORE + '/api/appdetails?appids=' + ids.join(',') + '&filters=price_overview'),
  fetchPackage: (id) => fetchJson(packageUrl(id)),
  storage,
  now: () => Date.now(),
});

async function getPackageApps(id) {
  const key = 'pkg:' + id;
  const cached = await storage.get(key);
  if (cached && Date.now() - cached.at < PKG_MAX_AGE_MS) return cached.apps;
  try {
    const d = SLC.parsePackageDetails(await fetchJson(packageUrl(id)), id);
    if (!d) return cached ? cached.apps : null;
    const at = Date.now();
    await storage.set(key, { apps: d.apps, at });
    await storage.set('price:sub:' + id, { price: d.price, at });
    return d.apps;
  } catch {
    return cached ? cached.apps : null;
  }
}

// Evict old package/price entries so storage doesn't grow forever.
(async () => {
  const all = await chrome.storage.local.get(null);
  const now = Date.now();
  const old = [...SLC.staleKeys(all, 'pkg:', now, PKG_MAX_AGE_MS), ...SLC.staleKeys(all, 'price:', now, SLC.PRICE_MAX_AGE_MS), ...SLC.staleKeys(all, 'review:', now, SLC.REVIEW_MAX_AGE_MS), ...SLC.staleKeys(all, 'match:', now, SLC.MATCH_MAX_AGE_MS)];
  if (old.length) await chrome.storage.local.remove(old);
})();

self.slcMessageCount = 0; // read by the end-to-end tests

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  self.slcMessageCount++;
  const handlers = {
    getOwned: () => owned.get(),
    refresh: () => owned.refresh(),
    getPackageApps: () => getPackageApps(Number(msg.id)),
    getPrices: () => prices.getPrices({ apps: msg.apps || [], subs: msg.subs || [] }),
    getReviews: () => reviews.getReviews(msg.apps || []),
    findSteamApps: () => titles.find((msg.items || []).slice(0, 60)),
  };
  const h = msg && handlers[msg.type];
  if (!h) return false;
  h().then(sendResponse, (e) => sendResponse({ error: String(e) }));
  return true;
});
