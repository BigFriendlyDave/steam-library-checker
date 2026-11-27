// Content script for Humble Bundle: marks Steam games on bundle and Choice pages
// ✅ already in your Steam library (gift the key) · 💙 wishlisted · ⚠️ not owned · ? couldn't tell.
(function () {
  const { extractHumbleItems, ownershipStatus, isHumbleGamePage, withMakers } = globalThis.SLC;
  const BADGES = {
    owned: { text: '✅', title: 'Already in your Steam library — you can gift this key' },
    wishlisted: { text: '💙', title: 'On your Steam wishlist — not owned yet' },
    'not-owned': { text: '⚠️', title: 'Not in your Steam library' },
    unknown: { text: '?', title: "Couldn't check — log in to Steam in Chrome" },
  };
  const OWNED_NAME_ONLY = 'Already in your Steam library (matched by name only — double-check before gifting)';
  const REASONS = {
    'no-match': "Couldn't find this game on Steam by name — check it yourself",
    'different-developer': 'A Steam game has this name but a different developer — check it yourself',
  };
  const LOOKUP_FAILED = "Couldn't reach Steam to identify this game — try reloading later";
  const ORPHAN_TITLE = 'Extension was updated — reload this tab';
  const SKIP = 'p, script, style, textarea, input, [contenteditable], .slc-badge';
  const MAX_TITLES = 60; // a bundle or Choice month never has more; protects Steam from bursts
  const PAGE_TTL_MS = 5 * 60 * 1000;
  const RETRY_MS = 5000;

  let orphaned = false;
  const alive = () => {
    try {
      return !!(chrome.runtime && chrome.runtime.id);
    } catch {
      return false;
    }
  };
  const send = (msg) =>
    new Promise((resolve) => {
      if (!alive()) { orphaned = true; resolve(null); return; }
      try {
        chrome.runtime.sendMessage(msg, (res) => resolve(chrome.runtime.lastError ? null : res));
      } catch {
        orphaned = !alive();
        resolve(null);
      }
    });

  // Steam games on the current page: [{title, makers}]. The first page's data is in the document;
  // after Humble's client-side navigation it isn't, so the new URL's HTML is fetched and read.
  const firstUrl = location.href.split('#')[0];
  const pages = new Map(); // url -> {items, at} (only successful, non-empty reads are kept)
  const lastTry = new Map(); // url -> time of last failed read
  const tries = new Map(); // url -> failed reads so far (bundles with no Steam keys stop after 3)
  const MAX_TRIES = 3;
  async function steamItems() {
    const url = location.href.split('#')[0];
    const hit = pages.get(url);
    if (hit && Date.now() - hit.at < PAGE_TTL_MS) return hit.items;
    if (Date.now() - (lastTry.get(url) || 0) < RETRY_MS || (!hit && (tries.get(url) || 0) >= MAX_TRIES)) return hit ? hit.items : [];
    let html = '';
    if (url === firstUrl && !hit) html = document.documentElement.innerHTML;
    else {
      try {
        const res = await fetch(url, { credentials: 'include' });
        html = res.ok ? await res.text() : '';
      } catch {
        html = '';
      }
    }
    const items = extractHumbleItems(html).filter((i) => i.steam);
    if (items.length) pages.set(url, { items, at: Date.now() });
    else {
      lastTry.set(url, Date.now());
      tries.set(url, (tries.get(url) || 0) + 1);
      if (tries.get(url) < MAX_TRIES) setTimeout(schedule, RETRY_MS + 100); // try again even if the page stays quiet
    }
    return items.length ? items : hit ? hit.items : [];
  }

  // Remembered in this tab so busy pages (countdowns, carousels) don't keep asking the background.
  let ownedState = null; // last getOwned answer
  const matches = new Map(); // title -> matcher verdict

  function toOwned(state) {
    if (!state || state.updatedAt == null) return null;
    return { apps: new Set(state.apps), packages: new Set(state.packages), wishlist: new Set(state.wishlist || []) };
  }

  // Library "Purchased" rows: a link to the item with a platform icon, then the title.
  const ROW = 'a[href*="/home/library/content/"]';
  const STEAM_ICON = '[role="img"][aria-label="Steam"]';
  function libraryRowTitles() {
    const titles = [];
    for (const row of document.querySelectorAll(ROW)) {
      if (!row.querySelector(STEAM_ICON)) continue;
      const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = walker.nextNode())) {
        const t = n.nodeValue.trim();
        if (t && !n.parentElement.closest('.slc-badge')) { titles.push(t); break; } // first text = title
      }
    }
    return [...new Set(titles)];
  }

  // Exact title text (cards, headings; not mentions inside descriptions) and image tiles labelled with a title.
  function titleSpots(want) {
    const found = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      const t = n.nodeValue.trim();
      if (!t || !want.has(t)) continue;
      const el = n.parentElement;
      if (!el || el.closest(SKIP)) continue;
      const row = el.closest(ROW);
      if (row && !row.querySelector(STEAM_ICON)) continue; // a Library row for another store (GOG, Epic…)
      found.push({ el, node: n, title: t });
    }
    for (const el of document.querySelectorAll('button[aria-label], a[aria-label]')) {
      const t = el.getAttribute('aria-label').trim();
      if (!want.has(t) || el.closest(SKIP)) continue;
      const ownText = [...el.childNodes].some((x) => (x.nodeType === 3 ? x.nodeValue.trim() : x.nodeType === 1 && !x.matches('.slc-badge') && x.textContent.trim()));
      if (!ownText) found.push({ el, node: null, title: t });
    }
    return found;
  }

  const existing = (el, node) => {
    const b = node ? node.nextSibling : el.querySelector(':scope > .slc-badge.slc-overlay');
    return b && b.nodeType === 1 && b.classList.contains('slc-badge') ? b : null;
  };

  // node: the title's text node (badge right after it), or null for an image tile (badge in its corner).
  function place(el, node, title, status, tip) {
    const old = existing(el, node);
    if (old && old.dataset.slcFor === title && old.dataset.slcStatus === status && old.title === tip) return;
    if (old) old.remove();
    const b = document.createElement('span');
    b.className = 'slc-badge slc-' + status + (node ? '' : ' slc-overlay');
    b.title = tip;
    b.dataset.slcFor = title;
    b.dataset.slcStatus = status;
    const mark = document.createElement('span');
    mark.className = 'slc-mark';
    mark.textContent = BADGES[status].text;
    b.append(mark);
    if (node) node.after(b);
    else el.append(b);
  }

  function judge(title, owned) {
    if (orphaned) return ['unknown', ORPHAN_TITLE];
    if (!owned) return ['unknown', BADGES.unknown.title];
    const m = matches.get(title);
    if (!m) return ['unknown', LOOKUP_FAILED];
    if (!m.appid) return ['unknown', REASONS[m.reason] || REASONS['no-match']];
    const status = ownershipStatus({ kind: 'app', id: m.appid }, owned);
    return [status, status === 'owned' && !m.verified ? OWNED_NAME_ONLY : BADGES[status].title];
  }

  let pageTitles = new Set();
  let scanning = false;
  let again = false;
  async function scan() {
    if (scanning) { again = true; return; }
    scanning = true;
    try {
      do {
        again = false;
        if (!isHumbleGamePage(location.pathname)) { pageTitles = new Set(); break; }
        const dataItems = await steamItems();
        const rowTitles = libraryRowTitles();
        const items = [
          ...dataItems,
          ...withMakers(rowTitles.filter((t) => !dataItems.some((i) => i.title === t)), dataItems),
        ].slice(0, MAX_TITLES);
        pageTitles = new Set(items.map((i) => i.title));
        if (!items.length) break;
        const spots = titleSpots(pageTitles);
        if (!spots.length) break;
        const onPage = new Set(spots.map((s) => s.title));
        // Ask the background only for what this tab doesn't know yet.
        if (!ownedState) ownedState = await send({ type: 'getOwned' });
        const unknown = items.filter((i) => onPage.has(i.title) && !matches.has(i.title));
        if (unknown.length) {
          const got = await send({ type: 'findSteamApps', items: unknown });
          for (const i of unknown) if (got && got[i.title]) matches.set(i.title, got[i.title]);
        }
        const owned = toOwned(ownedState);
        for (const { el, node, title } of spots) {
          if (!(node || el).isConnected) continue;
          const [status, tip] = judge(title, owned);
          place(el, node, title, status, tip);
        }
        if (orphaned) observer.disconnect();
      } while (again);
    } finally {
      scanning = false;
    }
  }

  const DEBOUNCE_MS = 300;
  const MAX_WAIT_MS = 1000;
  let timer = null;
  let firstPending = null;
  let lastPath = location.pathname;
  const run = () => { clearTimeout(timer); timer = null; firstPending = null; scan(); };
  const schedule = () => {
    const now = Date.now();
    if (firstPending === null) firstPending = now;
    clearTimeout(timer);
    timer = setTimeout(run, Math.max(0, Math.min(DEBOUNCE_MS, firstPending + MAX_WAIT_MS - now)));
  };
  const ours = (x) => x.nodeType === 1 && (x.classList.contains('slc-badge') || !!x.closest('.slc-badge'));
  const relevant = (m) => {
    if (m.type === 'characterData') return pageTitles.has((m.target.nodeValue || '').trim());
    const nodes = [...m.addedNodes, ...m.removedNodes];
    return nodes.length > 0 && !nodes.every(ours);
  };
  const observer = new MutationObserver((muts) => {
    if (location.pathname !== lastPath) { lastPath = location.pathname; schedule(); return; }
    if (muts.some(relevant)) schedule();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });

  if (alive()) chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.owned) return;
    ownedState = changes.owned.newValue || null;
    schedule();
  });
  schedule();
})();
