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

  const unjson = (raw) => {
    try {
      return JSON.parse('"' + raw + '"').trim();
    } catch {
      return '';
    }
  };

  // [{title, steam, makers}] in page order. An item counts as Steam if it is delivered as a Steam key;
  // makers = its developers and publishers, used to double-check name matches.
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
      const seg = text.slice(h.at, end);
      const dm = seg.match(/"deliveryMethods":\[([^\]]*)\]/);
      if (!dm || !h.title) return; // not a product
      const makers = [];
      for (const list of seg.matchAll(/"(?:developers|publishers)":\[([^\]]*)\]/g)) {
        for (const n of list[1].matchAll(/"name":"((?:[^"\\]|\\.)*)"/g)) {
          const name = unjson(n[1]);
          if (name && !makers.includes(name)) makers.push(name);
        }
      }
      const prev = items.get(h.title) || { steam: false, makers: [] };
      items.set(h.title, {
        steam: prev.steam || /"steam"/.test(dm[1]),
        makers: [...prev.makers, ...makers.filter((m) => !prev.makers.includes(m))],
      });
    });
    return [...items].map(([title, v]) => ({ title, steam: v.steam, makers: v.makers }));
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

  // Company names differ slightly between Humble and Steam ("Starlight Games" / "Starlight Games inc.").
  const SUFFIXES = new Set(['inc', 'llc', 'ltd', 'limited', 'co', 'corp', 'corporation', 'gmbh', 'sa', 'srl', 'ab', 'oy', 'kk', 'pty', 'plc', 'sas', 'bv']);
  const company = (n) => normalizeTitle(n).split(' ').filter((w) => !SUFFIXES.has(w)).join(' ');
  // Generic words ignored when comparing initials ("Ryu Ga Gotoku Studio" ↔ "RGG Studio").
  const GENERIC = new Set(['studio', 'studios', 'games', 'game', 'entertainment', 'interactive', 'software', 'productions', 'team']);
  const core = (n) => n.split(' ').filter((w) => !GENERIC.has(w));
  const initials = (words) => words.map((w) => w[0]).join('');
  function sameCompany(x, y) {
    if (x === y) return true;
    const [short, long] = x.length <= y.length ? [x, y] : [y, x];
    if (short.length >= 4 && long.startsWith(short + ' ')) return true;
    const cx = core(x);
    const cy = core(y);
    const abbrev = (one, many) => one.length === 1 && many.length >= 3 && one[0] === initials(many);
    return abbrev(cx, cy) || abbrev(cy, cx);
  }
  function makersOverlap(a, b) {
    const A = (a || []).map(company).filter(Boolean);
    const B = (b || []).map(company).filter(Boolean);
    return A.some((x) => B.some((y) => sameCompany(x, y)));
  }

  // Only bundle pages, the Humble Choice page and your Library are checked (not the store, search…).
  const isHumbleGamePage = (path) => /^\/(games|membership|home\/library)(\/|$)/.test(path || '');

  // Titles shown on the page (e.g. Library rows) → [{title, makers}], borrowing developers from the
  // page data when the same game (by normalized name) is in it.
  function withMakers(titles, pageItems) {
    const byName = new Map((pageItems || []).map((i) => [normalizeTitle(i.title), i.makers || []]));
    return titles.map((title) => ({ title, makers: byName.get(normalizeTitle(title)) || [] }));
  }

  // Steam storesearch JSON → app id only when exactly one result has the same normalized name.
  function pickSteamMatch(title, json) {
    if (!json || typeof json !== 'object' || !Array.isArray(json.items)) return null;
    const want = normalizeTitle(title);
    const exact = json.items.filter((i) => Number.isInteger(i.id) && normalizeTitle(i.name) === want);
    return exact.length === 1 ? exact[0].id : null;
  }

  // find([{title, makers}]) → {title: {appid, verified} | {appid:null, reason} | null (couldn't check)}
  function createTitleMatcher({ search, details, storage, now }) {
    let active = 0;
    const waiting = [];
    const acquire = () => (active < CONCURRENCY ? (active++, Promise.resolve()) : new Promise((r) => waiting.push(r)));
    const release = () => (waiting.length ? waiting.shift()() : active--);
    const inflight = new Map();

    async function limited(fn) {
      await acquire();
      try {
        return await fn();
      } finally {
        release();
      }
    }

    // → {appid, steamMakers} (appid null = no exact match), or null when Steam couldn't be reached.
    async function lookup(title) {
      const key = 'match:' + normalizeTitle(title);
      const e = await storage.get(key);
      if (e && now() - e.at < (e.appid ? MATCH_MAX_AGE_MS : MISS_MAX_AGE_MS)) return e;
      let json;
      try {
        json = await limited(() => search(title));
      } catch {
        return null;
      }
      if (!json || typeof json !== 'object' || !Array.isArray(json.items)) return null;
      const appid = pickSteamMatch(title, json);
      let steamMakers = [];
      if (appid) {
        let d;
        try {
          d = await limited(() => details(appid));
        } catch {
          return null;
        }
        const data = d && d[appid] && d[appid].success && d[appid].data;
        if (!d || typeof d !== 'object') return null;
        steamMakers = data ? [...(data.developers || []), ...(data.publishers || [])].filter((x) => typeof x === 'string') : [];
      }
      const entry = { appid, steamMakers, at: now() };
      await storage.set(key, entry);
      return entry;
    }

    function one(title) {
      const k = normalizeTitle(title);
      if (!inflight.has(k)) inflight.set(k, lookup(title).finally(() => inflight.delete(k)));
      return inflight.get(k);
    }

    function verdict(entry, makers) {
      if (!entry) return null;
      if (!entry.appid) return { appid: null, reason: 'no-match' };
      if (!makers || !makers.length || !entry.steamMakers.length) return { appid: entry.appid, verified: false };
      return makersOverlap(makers, entry.steamMakers)
        ? { appid: entry.appid, verified: true }
        : { appid: null, reason: 'different-developer' };
    }

    async function find(items) {
      const byTitle = new Map();
      for (const it of items || []) {
        if (it && typeof it.title === 'string' && it.title.trim() && !byTitle.has(it.title)) byTitle.set(it.title, it.makers || []);
      }
      const titles = [...byTitle.keys()];
      const got = await Promise.all(titles.map(one));
      return Object.fromEntries(titles.map((t, i) => [t, verdict(got[i], byTitle.get(t))]));
    }

    return { find };
  }

  const api = { extractHumbleItems, normalizeTitle, pickSteamMatch, createTitleMatcher, MATCH_MAX_AGE_MS, makersOverlap, isHumbleGamePage, withMakers };
  root.SLC = Object.assign(root.SLC || {}, api);
  if (typeof module !== 'undefined') module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
