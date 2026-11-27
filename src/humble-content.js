// Content script for Humble Bundle: marks Steam games on bundle and Choice pages
// ✅ already in your Steam library (gift the key) · 💙 wishlisted · ⚠️ not owned · ? couldn't tell.
(function () {
  const { extractHumbleItems, ownershipStatus } = globalThis.SLC;
  const BADGES = {
    owned: { text: '✅', title: 'Already in your Steam library — you can gift this key' },
    wishlisted: { text: '💙', title: 'On your Steam wishlist — not owned yet' },
    'not-owned': { text: '⚠️', title: 'Not in your Steam library' },
    unknown: { text: '?', title: "Couldn't check — log in to Steam in Chrome" },
  };
  const NO_MATCH_TITLE = "Couldn't find this game on Steam by name — check it yourself";
  const ORPHAN_TITLE = 'Extension was updated — reload this tab';
  const SKIP = 'p, script, style, textarea, input, [contenteditable], .slc-badge';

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

  // Steam games on the current page. The first page's data is in the document; after Humble's
  // client-side navigation it isn't, so fetch the new URL's HTML once and read it from there.
  const firstUrl = location.href;
  const itemsByUrl = new Map();
  async function steamTitles() {
    const url = location.href.split('#')[0];
    if (!itemsByUrl.has(url)) {
      itemsByUrl.set(url, (async () => {
        let html = '';
        if (url === firstUrl.split('#')[0]) html = document.documentElement.innerHTML;
        else {
          try {
            html = await (await fetch(url, { credentials: 'include' })).text();
          } catch {
            html = '';
          }
        }
        return extractHumbleItems(html).filter((i) => i.steam).map((i) => i.title);
      })());
    }
    return itemsByUrl.get(url);
  }

  function toOwned(state) {
    if (!state || state.updatedAt == null) return null;
    return { apps: new Set(state.apps), packages: new Set(state.packages), wishlist: new Set(state.wishlist || []) };
  }

  // Text nodes that are exactly a game title (cards, headings), not mentions inside descriptions.
  function titleNodes(titles) {
    const want = new Set(titles);
    const found = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      const t = n.nodeValue.trim();
      if (!t || !want.has(t)) continue;
      const el = n.parentElement;
      if (!el || el.closest(SKIP)) continue;
      found.push({ el, node: n, title: t });
    }
    // Image tiles (e.g. the Choice carousel) are buttons/links labelled with the title.
    for (const el of document.querySelectorAll('button[aria-label], a[aria-label]')) {
      const t = el.getAttribute('aria-label').trim();
      if (!want.has(t) || el.closest(SKIP)) continue;
      const ownText = [...el.childNodes].some((x) => x.nodeType === 3 ? x.nodeValue.trim() : x.nodeType === 1 && !x.matches('.slc-badge') && x.textContent.trim());
      if (!ownText) found.push({ el, node: null, title: t });
    }
    return found;
  }

  // node: the title's text node (badge goes right after it), or null for an image tile (badge in its corner).
  function place(el, node, title, status, tip) {
    const old = el.querySelector(':scope > .slc-badge');
    if (old && old.dataset.slcFor === title && old.dataset.slcStatus === status) return;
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

  let scanning = false;
  let again = false;
  async function scan() {
    if (scanning) { again = true; return; }
    scanning = true;
    try {
      do {
        again = false;
        const titles = await steamTitles();
        if (!titles.length) break;
        const spots = titleNodes(titles);
        if (!spots.length) break;
        const [state, apps] = await Promise.all([
          send({ type: 'getOwned' }),
          send({ type: 'findSteamApps', titles: [...new Set(spots.map((s) => s.title))] }),
        ]);
        const owned = toOwned(state);
        for (const { el, node, title } of spots) {
          if (!(node || el).isConnected) continue;
          const appid = apps ? apps[title] : null;
          let status;
          let tip;
          if (orphaned) { status = 'unknown'; tip = ORPHAN_TITLE; }
          else if (!owned) { status = 'unknown'; tip = BADGES.unknown.title; }
          else if (!appid) { status = 'unknown'; tip = NO_MATCH_TITLE; }
          else { status = ownershipStatus({ kind: 'app', id: appid }, owned); tip = BADGES[status].title; }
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
  const run = () => { clearTimeout(timer); timer = null; firstPending = null; scan(); };
  const schedule = () => {
    const now = Date.now();
    if (firstPending === null) firstPending = now;
    clearTimeout(timer);
    timer = setTimeout(run, Math.max(0, Math.min(DEBOUNCE_MS, firstPending + MAX_WAIT_MS - now)));
  };
  const ours = (x) => x.nodeType === 1 && (x.classList.contains('slc-badge') || x.closest('.slc-badge'));
  const observer = new MutationObserver((muts) => {
    if (muts.every((m) => [...m.addedNodes, ...m.removedNodes].length && [...m.addedNodes, ...m.removedNodes].every(ours))) return;
    schedule();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });

  if (alive()) chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.owned) schedule();
  });
  schedule();
})();
