// Content script: finds Steam links in YouTube descriptions and adds ownership badges.
(function () {
  const { parseSteamLink, ownershipStatus, formatPrice } = globalThis.SLC;
  const SCOPE = '#description, #description-inline-expander, ytd-text-inline-expander, ytd-video-secondary-info-renderer';
  const BADGES = {
    owned: { text: '✅', title: 'In your library' },
    wishlisted: { text: '💙', title: 'On your wishlist' },
    'not-owned': { text: '⚠️', title: 'Not in your library' },
    unknown: { text: '?', title: "Couldn't check — log in to Steam in Chrome" },
  };
  const BUNDLE_TITLE = 'Bundle — not checked';
  const PACKAGE_TITLE = "Couldn't look up what's in this package";
  const ORPHAN_TITLE = 'Extension was updated — reload this tab';
  const PRICED = new Set(['not-owned', 'wishlisted']);

  // After the extension is updated/reloaded, scripts already in open tabs lose their connection.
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

  function toOwned(state) {
    if (!state || state.updatedAt == null) return null; // no library data yet → everything unknown
    return { apps: new Set(state.apps), packages: new Set(state.packages), wishlist: new Set(state.wishlist || []) };
  }

  function badgeFor(a) {
    const next = a.nextElementSibling;
    return next && next.classList.contains('slc-badge') ? next : null;
  }

  function placeBadge(a, status, title, price) {
    const old = badgeFor(a);
    if (old) old.remove();
    const b = document.createElement('span');
    b.className = 'slc-badge slc-' + status;
    b.title = title;
    b.dataset.slcFor = a.href;
    const mark = document.createElement('span');
    mark.className = 'slc-mark';
    mark.textContent = BADGES[status].text;
    b.append(mark);
    if (price) {
      const ps = document.createElement('span');
      ps.className = 'slc-price';
      ps.textContent = price.text;
      if (price.title) ps.title = price.title;
      b.append(ps);
    }
    a.after(b);
  }

  // Remove badges whose link changed or vanished (YouTube reuses DOM nodes between videos).
  function cleanup(root) {
    root.querySelectorAll('.slc-badge').forEach((b) => {
      const a = b.previousElementSibling;
      if (!a || a.tagName !== 'A' || a.href !== b.dataset.slcFor) b.remove();
    });
  }

  let scanning = false;
  let again = false;

  async function scan() {
    if (scanning) { again = true; return; }
    scanning = true;
    try {
      do {
        again = false;
        const roots = [...document.querySelectorAll(SCOPE)].filter((r) => !r.parentElement || !r.parentElement.closest(SCOPE));
        if (!roots.length) break;
        roots.forEach(cleanup);
        const todo = [];
        roots.forEach((r) =>
          r.querySelectorAll('a[href]').forEach((a) => {
            if (a.dataset.slcHref === a.href && badgeFor(a)) return;
            const link = parseSteamLink(a.href);
            if (link) todo.push({ a, link });
          }));
        if (!todo.length) break;
        const owned = toOwned(await send({ type: 'getOwned' }));
        const results = [];
        for (const { a, link } of todo) {
          let pkgApps;
          if (owned && link.kind === 'sub' && !owned.packages.has(link.id)) {
            pkgApps = await send({ type: 'getPackageApps', id: link.id });
          }
          const status = ownershipStatus(link, owned, pkgApps);
          let title = BADGES[status].title;
          if (orphaned) title = ORPHAN_TITLE;
          else if (link.kind === 'bundle') title = BUNDLE_TITLE;
          else if (status === 'unknown' && owned && link.kind === 'sub') title = PACKAGE_TITLE;
          results.push({ a, link, status, title });
        }
        const want = results.filter((r) => PRICED.has(r.status));
        const priceMsg = {
          type: 'getPrices',
          apps: want.filter((r) => r.link.kind === 'app').map((r) => r.link.id),
          subs: want.filter((r) => r.link.kind === 'sub').map((r) => r.link.id),
        };
        const prices = want.length ? (await send(priceMsg)) || { apps: {}, subs: {} } : { apps: {}, subs: {} };
        for (const { a, link, status, title } of results) {
          if (!a.isConnected) continue;
          const table = link.kind === 'app' ? prices.apps : prices.subs;
          const price = PRICED.has(status) && table ? formatPrice(table[link.id]) : null;
          placeBadge(a, status, title, price);
          a.dataset.slcHref = a.href;
        }
        if (orphaned) observer.disconnect();
      } while (again);
    } finally {
      scanning = false;
    }
  }

  // Debounce, but never wait more than MAX_WAIT_MS: a busy page must not starve the scan.
  const DEBOUNCE_MS = 300;
  const MAX_WAIT_MS = 1000;
  let timer = null;
  let firstPending = null;
  const run = () => {
    clearTimeout(timer);
    timer = null;
    firstPending = null;
    scan();
  };
  const schedule = () => {
    const now = Date.now();
    if (firstPending === null) firstPending = now;
    clearTimeout(timer);
    timer = setTimeout(run, Math.max(0, Math.min(DEBOUNCE_MS, firstPending + MAX_WAIT_MS - now)));
  };

  const ours = (n) => n.nodeType === 1 && n.classList.contains('slc-badge');
  const touchesDescription = (n) =>
    n.nodeType === 1 && (n.closest(SCOPE) || n.querySelector(SCOPE));
  const relevant = (m) => {
    if (m.type === 'childList') {
      const nodes = [...m.addedNodes, ...m.removedNodes];
      if (nodes.length && nodes.every(ours)) return false; // only our own badges
      const target = m.target.nodeType === 1 ? m.target : m.target.parentElement;
      return !!(target && target.closest(SCOPE)) || [...m.addedNodes].some(touchesDescription);
    }
    return !!(m.target.closest && m.target.closest(SCOPE)); // href change
  };

  const observer = new MutationObserver((muts) => {
    if (muts.some(relevant)) schedule();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] });
  document.addEventListener('yt-navigate-finish', schedule);

  // Library data changed (login, Refresh, background update): re-check every link.
  if (alive()) chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (!Object.keys(changes).some((k) => k === 'owned' || k.startsWith('pkg:'))) return;
    document.querySelectorAll('a[data-slc-href]').forEach((a) => delete a.dataset.slcHref);
    schedule();
  });
  schedule();
})();
