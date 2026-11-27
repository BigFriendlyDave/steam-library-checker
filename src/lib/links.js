// Parses Steam store links (direct or wrapped in a YouTube redirect).
(function (root) {
  const STEAM_HOST = 'store.steampowered.com';
  const PATH_RE = /^\/(?:agecheck\/)?(app|sub|bundle)\/(\d+)/;

  function parseSteamLink(href) {
    let url;
    try {
      url = new URL(href);
    } catch {
      return null;
    }
    if (/(^|\.)youtube\.com$/.test(url.hostname) && url.pathname === '/redirect') {
      const target = url.searchParams.get('q');
      return target ? parseSteamLink(target) : null;
    }
    if (url.hostname !== STEAM_HOST) return null;
    const m = url.pathname.match(PATH_RE);
    return m ? { kind: m[1], id: Number(m[2]) } : null;
  }

  root.SLC = Object.assign(root.SLC || {}, { parseSteamLink });
  if (typeof module !== 'undefined') module.exports = { parseSteamLink };
})(typeof globalThis !== 'undefined' ? globalThis : this);
