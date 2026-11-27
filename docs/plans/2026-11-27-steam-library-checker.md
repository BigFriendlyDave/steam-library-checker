# Steam Library Checker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Chrome MV3 extension that marks Steam links in YouTube video descriptions as owned (✅), not owned (⚠️) or unknown (grey ?).

**Architecture:** Pure logic (link parsing, ownership rules, Steam response parsing) lives in classic-script files that attach to `globalThis.SLC` and also `module.exports`, so the same files run in the extension and in `node --test`. A background service worker owns all Steam fetches and caching; the content script asks it via `chrome.runtime.sendMessage` and draws badges. A popup shows status and a Refresh button.

**Tech Stack:** Plain JavaScript (no build step), Chrome Manifest V3, Node built-in test runner, Playwright (pre-installed Chromium) for one end-to-end test.

**Spec:** `docs/design.md`

## Global Constraints
- Manifest V3; permissions exactly `storage`; host permissions `https://store.steampowered.com/*`, `https://www.youtube.com/*`.
- No build step; folder must load as-is via chrome://extensions → Load unpacked.
- Owned data source: `https://store.steampowered.com/dynamicstore/userdata/` (fields `rgOwnedApps`, `rgOwnedPackages`), fetched with `credentials: 'include'`.
- Package contents: `https://store.steampowered.com/api/packagedetails?packageids=<id>`.
- Cache in `chrome.storage.local`; stale after 6 hours (`MAX_AGE_MS = 6*60*60*1000`).
- Badges: owned `✅` tooltip "In your library"; not owned `⚠️` tooltip "Not in your library"; unknown grey `?` tooltip "Couldn't check — log in to Steam in Chrome" (bundle: "Bundle — not checked").
- Never guess: any uncertainty → unknown.

## Review Focus
1. Steam returns a login page/HTML or the fetch fails → keep the previous cache; never mark everything ⚠️. (Task 2 test `parseUserdata rejects non-JSON-shaped data`, Task 3 test `refresh failure keeps cache`.)
2. Logged out (empty `rgOwnedApps`) with an existing cache → keep using cache; with no cache → all unknown. (Task 2, Task 3 tests.)
3. Same description rescanned (expand, mutation, SPA navigation) → exactly one badge per link. (Task 4 e2e assertion.)
4. Store URLs with slugs/query strings (`/app/123/Name/?snr=…`, `/agecheck/app/123`) and YouTube `redirect?q=` wrapping → correct id. (Task 1 tests.)
5. Navigating to a second video → its links get badged too. (Task 4 e2e.)

---

### Task 1: Link parsing and ownership rules

**Files:**
- Create: `src/lib/links.js`, `src/lib/ownership.js`, `package.json` (`"scripts": {"test": "node --test tests/"}`), `.gitignore`
- Test: `tests/links.test.js`, `tests/ownership.test.js`

**Interfaces:**
- Produces: `parseSteamLink(href: string) -> {kind: 'app'|'sub'|'bundle', id: number} | null`
- Produces: `ownershipStatus(link, owned: {apps: Set<number>, packages: Set<number>} | null, packageApps?: number[] | null) -> 'owned'|'not-owned'|'unknown'`
- Both exported on `globalThis.SLC` and `module.exports`.

- [ ] **Step 1: Write failing tests**
```js
parseSteamLink('https://store.steampowered.com/app/1488200/Symphony_of_War/?snr=1') // {kind:'app',id:1488200}
parseSteamLink('https://www.youtube.com/redirect?event=video_description&q=https%3A%2F%2Fstore.steampowered.com%2Fsub%2F45615') // {kind:'sub',id:45615}
parseSteamLink('https://store.steampowered.com/bundle/232/') // {kind:'bundle',id:232}
parseSteamLink('https://store.steampowered.com/agecheck/app/990080/') // {kind:'app',id:990080}
parseSteamLink('https://example.com/app/5') // null
parseSteamLink('https://www.youtube.com/@nookrium') // null
const owned = {apps:new Set([1,2]), packages:new Set([9])};
ownershipStatus({kind:'app',id:1}, owned) === 'owned'
ownershipStatus({kind:'app',id:3}, owned) === 'not-owned'
ownershipStatus({kind:'app',id:1}, null) === 'unknown'
ownershipStatus({kind:'sub',id:9}, owned) === 'owned'
ownershipStatus({kind:'sub',id:8}, owned, [1,2]) === 'owned'
ownershipStatus({kind:'sub',id:8}, owned, [1,3]) === 'not-owned'
ownershipStatus({kind:'sub',id:8}, owned, null) === 'unknown'
ownershipStatus({kind:'sub',id:8}, owned, []) === 'unknown'
ownershipStatus({kind:'bundle',id:1}, owned) === 'unknown'
```
- [ ] **Step 2:** `npm test` → FAIL (modules missing).
- [ ] **Step 3:** Implement. Unwrap `youtube.com/redirect` via the `q` param; accept only hosts `store.steampowered.com`; match `/(app|sub|bundle)/(\d+)` anywhere in the path.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** `git init` (if needed), commit `feat: link parsing and ownership rules`.

### Task 2: Steam response parsing

**Files:**
- Create: `src/lib/steam.js`
- Test: `tests/steam.test.js`

**Interfaces:**
- Produces: `parseUserdata(json: any) -> {loggedIn: boolean, apps: number[], packages: number[]} | null` (null = not a userdata response)
- Produces: `parsePackageApps(json: any, id: number) -> number[] | null`

- [ ] **Step 1: Write failing tests**
```js
parseUserdata({rgOwnedApps:[10,20], rgOwnedPackages:[5], rgWishlist:[]}) // {loggedIn:true, apps:[10,20], packages:[5]}
parseUserdata({rgOwnedApps:[], rgOwnedPackages:[]}) // {loggedIn:false, apps:[], packages:[]}
parseUserdata('<html>login</html>') === null   // "rejects non-JSON-shaped data"
parseUserdata({}) === null
parsePackageApps({"45615":{success:true,data:{apps:[{id:38400},{id:38410}]}}}, 45615) // [38400,38410]
parsePackageApps({"45615":{success:false}}, 45615) === null
```
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat: parse Steam userdata and package details`.

### Task 3: Background worker (fetch + cache)

**Files:**
- Create: `src/background.js`, `src/lib/cache.js`
- Test: `tests/cache.test.js`

**Interfaces:**
- Consumes: `parseUserdata`, `parsePackageApps` (Task 2).
- Produces (in `cache.js`, testable with injected deps): `createOwnedStore({fetchUserdata: () => Promise<any>, storage: {get(key)->Promise<any>, set(key,val)->Promise<void>}, now: () => number}) -> {get(): Promise<OwnedState>, refresh(): Promise<OwnedState>}` where `OwnedState = {apps:number[], packages:number[], updatedAt:number|null, loggedIn:boolean, error:string|null}`.
  - `get()` returns cache, calling `refresh()` first if cache missing or older than `MAX_AGE_MS`.
  - `refresh()`: on parse null/throw → keep previous apps/packages/updatedAt, set `error`; on `loggedIn:false` → keep previous lists, set `loggedIn:false`; on success → replace and set `updatedAt=now()`.
- Produces (messages handled in `background.js`): `{type:'getOwned'} -> OwnedState`, `{type:'refresh'} -> OwnedState`, `{type:'getPackageApps', id} -> number[]|null` (cached under `pkg:<id>`).
- `background.js` loads libs with `importScripts('lib/steam.js','lib/cache.js')`.

- [ ] **Step 1: Write failing tests** — `first get fetches and caches`; `fresh cache does not refetch` (fetch call count stays 1 at now+1h); `stale cache refetches` (now+7h → 2); `refresh failure keeps cache` (fetch returns `'<html>'` → apps unchanged, `error` set); `logged out keeps previous lists` (`loggedIn:false`, apps unchanged); `logged out with no cache` → `apps:[]`, `loggedIn:false`, `updatedAt:null`.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implement `cache.js` and `background.js` (fetch with `credentials:'include'`, `chrome.storage.local` adapter, `return true` for async `sendResponse`).
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat: background fetch and cache`.

### Task 4: Content script, badges, manifest, popup, e2e

**Files:**
- Create: `manifest.json`, `src/content.js`, `src/badge.css`, `src/popup.html`, `src/popup.js`, `icons/icon128.png` (simple generated icon)
- Test: `tests/e2e/extension.e2e.js` (run separately: `node tests/e2e/extension.e2e.js`; not part of `npm test`), `tests/e2e/fixture.html`

**Interfaces:**
- Consumes: `parseSteamLink`, `ownershipStatus` (Task 1); messages from Task 3.
- `OwnedState` with `updatedAt === null` → treated as `owned = null` (all unknown).
- Badge: `<span class="slc-badge slc-owned|slc-not-owned|slc-unknown" title="…">` inserted after the `<a>`; the `<a>` gets `data-slc-done="1"`.

- [ ] **Step 1: Write failing e2e test.** Launch Chromium via `chromium.launchPersistentContext('', {headless: true, args:['--headless=new','--disable-extensions-except=<ext>','--load-extension=<ext>']})`. Route `https://store.steampowered.com/dynamicstore/userdata/**` → `{rgOwnedApps:[1488200], rgOwnedPackages:[]}`; route `**/api/packagedetails**` → package 45615 with apps `[1488200]`; route `https://www.youtube.com/watch?v=a` → fixture with links to app 1488200, app 2292800, sub 45615, bundle 232, and the 1488200 link twice. Assert: 2 `.slc-owned` (duplicated owned link), 1 `.slc-not-owned`, sub → `.slc-owned`, bundle → `.slc-unknown`; total badges equals number of Steam links (5 badges incl. sub → 3 owned). Then append a new description node via `page.evaluate` (simulating YouTube SPA navigation) with a link to app 2292800 and assert it gets badged and no link has two badges.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement content script: run on `https://www.youtube.com/*`; `MutationObserver` on `document.body` (debounced ~300 ms) plus `yt-navigate-finish` listener; scan `a[href]` inside `#description, ytd-text-inline-expander, ytd-video-secondary-info-renderer` lacking `data-slc-done`; fetch owned once per scan via `getOwned`; `getPackageApps` for subs. Manifest per Global Constraints, `content_scripts.js = ['src/lib/links.js','src/lib/ownership.js','src/content.js']`, `css = ['src/badge.css']`, `action.default_popup = 'src/popup.html'`. Popup shows "Logged in · N games · updated X ago" / "Log in to Steam in Chrome" / last error, and a Refresh button sending `{type:'refresh'}`.
- [ ] **Step 4:** Run e2e and `npm test` → PASS.
- [ ] **Step 5:** Commit `feat: content script, popup and manifest`.

### Task 5: Package for install

**Files:**
- Create: `scripts/package.sh` (zips `manifest.json src icons` into `dist/steam-library-checker.zip`), `README.md` (install: unzip → chrome://extensions → Developer mode → Load unpacked → pick folder; must be logged into Steam in Chrome).

- [ ] **Step 1:** Run `bash scripts/package.sh`; `unzip -l dist/steam-library-checker.zip` lists `manifest.json` at root.
- [ ] **Step 2:** Commit `chore: packaging and README`.
