// Humble Bundle support: read game titles from a Humble page's embedded data, and match them
// to Steam apps by exact (normalized) name using Steam's store search.
(function (root) {
  const MATCH_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
  const MISS_MAX_AGE_MS = 24 * 60 * 60 * 1000;
  const CONCURRENCY = 2;

  // Humble pages (Next.js) embed their data as self.__next_f.push([1,"<json string>"]) chunks.
  function flightText(html) {
    if (typeof html !== 'string') return '';
    const out = [];
    for (const m of html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)) {
      try {
        out.push(JSON.parse(m[1]));
      } catch {
        /* skip malformed chunk */
      }
    }
    return out.join('');
  }

  // [{title, steam}] in page order; an item counts as Steam if it is delivered as a Steam key.
  function extractHumbleItems(html) {
    const text = flightText(html);
    const hits = [];
    const re = /"title":"((?:[^"\\]|\\.)*)"/g;
    let m;
    while ((m = re.exec(text))) {
      try {
        hits.push({ at: m.index, title: JSON.parse('"' + m[1] + '"').trim() });
      } catch {
        /* skip */
      }
    }
    const items = new Map();
    hits.forEach((h, k) => {
      const end = k + 1 < hits.length ? hits[k + 1].at : h.at + 4000;
      const dm = text.slice(h.at, end).match(/"deliveryMethods":\[([^\]]*)\]/);
      if (!dm || !h.title) return; // not a product
      const steam = /"steam"/.test(dm[1]);
      items.set(h.title, items.get(h.title) || steam);
    });
    return [...items].map(([title, steam]) => ({ title, steam }));
  }

  function normalizeTitle(t) {
    return String(t)
      .replace(/[™®©]/g, '') // before NFKD, which would turn ™ into "TM"
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '') // drop accents
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  // Steam storesearch JSON → app id only when exactly one result has the same normalized name.
  function pickSteamMatch(title, json) {
    if (!json || typeof json !== 'object' || !Array.isArray(json.items)) return null;
    const want = normalizeTitle(title);
    const exact = json.items.filter((i) => Number.isInteger(i.id) && normalizeTitle(i.name) === want);
    return exact.length === 1 ? exact[0].id : null;
  }

  function createTitleMatcher({ search, storage, now }) {
    let active = 0;
    const waiting = [];
    const acquire = () => (active < CONCURRENCY ? (active++, Promise.resolve()) : new Promise((r) => waiting.push(r)));
    const release = () => (waiting.length ? waiting.shift()() : active--);
    const inflight = new Map();

    async function lookup(title) {
      const key = 'match:' + normalizeTitle(title);
      const e = await storage.get(key);
      if (e && now() - e.at < (e.appid ? MATCH_MAX_AGE_MS : MISS_MAX_AGE_MS)) return e.appid;
      let json;
      await acquire();
      try {
        json = await search(title);
      } catch {
        return null; // network trouble: don't remember
      } finally {
        release();
      }
      const appid = pickSteamMatch(title, json);
      if (json && typeof json === 'object' && Array.isArray(json.items)) await storage.set(key, { appid, at: now() });
      return appid;
    }

    function one(title) {
      const k = normalizeTitle(title);
      if (!inflight.has(k)) inflight.set(k, lookup(title).finally(() => inflight.delete(k)));
      return inflight.get(k);
    }

    async function find(titles) {
      const uniq = [...new Set(titles.filter((t) => typeof t === 'string' && t.trim()))];
      const got = await Promise.all(uniq.map(one));
      return Object.fromEntries(uniq.map((t, i) => [t, got[i]]));
    }

    return { find };
  }

  const api = { extractHumbleItems, normalizeTitle, pickSteamMatch, createTitleMatcher, MATCH_MAX_AGE_MS };
  root.SLC = Object.assign(root.SLC || {}, api);
  if (typeof module !== 'undefined') module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
