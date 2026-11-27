// Background service worker: owns all requests to Steam and the cache.
importScripts('lib/steam.js', 'lib/cache.js');

const STORE = 'https://store.steampowered.com';
const storage = {
  get: async (k) => (await chrome.storage.local.get(k))[k],
  set: async (k, v) => chrome.storage.local.set({ [k]: v }),
};

async function fetchJson(url) {
  const res = await fetch(url, { credentials: 'include', cache: 'no-store' });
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

async function getPackageApps(id) {
  const key = 'pkg:' + id;
  const cached = await storage.get(key);
  if (cached && Date.now() - cached.at < SLC.MAX_AGE_MS * 4) return cached.apps;
  try {
    const apps = SLC.parsePackageApps(await fetchJson(STORE + '/api/packagedetails?packageids=' + id), id);
    if (apps) await storage.set(key, { apps, at: Date.now() });
    return apps;
  } catch {
    return cached ? cached.apps : null;
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const handlers = {
    getOwned: () => owned.get(),
    refresh: () => owned.refresh(),
    getPackageApps: () => getPackageApps(Number(msg.id)),
  };
  const h = msg && handlers[msg.type];
  if (!h) return false;
  h().then(sendResponse, (e) => sendResponse({ error: String(e) }));
  return true;
});
