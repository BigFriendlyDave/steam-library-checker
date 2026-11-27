// Content script: finds Steam links in YouTube descriptions and adds ownership badges.
(function () {
  const { parseSteamLink, ownershipStatus } = globalThis.SLC;
  const SCOPE = '#description, #description-inline-expander, ytd-text-inline-expander, ytd-video-secondary-info-renderer';
  const BADGES = {
    owned: { text: '✅', title: 'In your library' },
    'not-owned': { text: '⚠️', title: 'Not in your library' },
    unknown: { text: '?', title: "Couldn't check — log in to Steam in Chrome" },
  };
  const BUNDLE_TITLE = 'Bundle — not checked';

  const send = (msg) =>
    new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(msg, (res) => resolve(chrome.runtime.lastError ? null : res));
      } catch {
        resolve(null); // extension was reloaded; this page's script is orphaned
      }
    });

  function toOwned(state) {
    if (!state || state.updatedAt == null) return null; // no library data yet → everything unknown
    return { apps: new Set(state.apps), packages: new Set(state.packages) };
  }

  function badgeFor(a) {
    const next = a.nextElementSibling;
    return next && next.classList.contains('slc-badge') ? next : null;
  }

  function placeBadge(a, status, link) {
    const old = badgeFor(a);
    if (old) old.remove();
    const b = document.createElement('span');
    const info = BADGES[status];
    b.className = 'slc-badge slc-' + status;
    b.textContent = info.text;
    b.title = link.kind === 'bundle' ? BUNDLE_TITLE : info.title;
    b.dataset.slcFor = a.href;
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
        for (const { a, link } of todo) {
          let pkgApps;
          if (owned && link.kind === 'sub' && !owned.packages.has(link.id)) {
            pkgApps = await send({ type: 'getPackageApps', id: link.id });
          }
          if (!a.isConnected) continue;
          placeBadge(a, ownershipStatus(link, owned, pkgApps), link);
          a.dataset.slcHref = a.href;
        }
      } while (again);
    } finally {
      scanning = false;
    }
  }

  let timer = null;
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(scan, 300);
  };

  new MutationObserver((muts) => {
    // Ignore mutations that are only our own badges being added/removed.
    const ours = (n) => n.nodeType === 1 && n.classList.contains('slc-badge');
    if (muts.every((m) => m.type === 'childList' && [...m.addedNodes, ...m.removedNodes].every(ours))) return;
    schedule();
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] });
  document.addEventListener('yt-navigate-finish', schedule);
  schedule();
})();
