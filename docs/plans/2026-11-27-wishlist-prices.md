# Wishlist, Sale Prices & Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a 💙 wishlist state and current sale prices to the badges, plus five small fixes from the v1 review.

**Architecture:** Builds on v1's split: pure logic in `src/lib/*.js` (classic scripts exporting to `globalThis.SLC` and `module.exports`, unit-tested with `node --test`), the background worker owns all Steam requests and caching, the content script draws badges. Prices get their own testable store (`src/lib/prices.js`) with injected fetch/storage like `cache.js`. Each badge becomes one span holding the marker and an optional price, so v1's one-badge-per-link logic is unchanged.

**Tech Stack:** Plain JS, Chrome MV3, Node test runner, Playwright e2e.

**Spec:** `docs/design-wishlist-prices.md` (v1 spec: `docs/design.md`)

## Global Constraints
- States and copy: ✅ "In your library" · 💙 "On your wishlist" · ⚠️ "Not in your library" · grey ? (titles below).
- Unknown titles: logged out/no data → "Couldn't check — log in to Steam in Chrome"; bundle → "Bundle — not checked"; sub with no contents → "Couldn't look up what's in this package"; orphaned script → "Extension was updated — reload this tab".
- Price shown only for not-owned and wishlisted (never owned, never unknown). Discounted: `-70% $8.99`, title `Was $29.99`; not discounted: `$8.99`, no title; no price data → nothing.
- Prices: `appdetails?appids=<ids>&filters=price_overview` (no `cc`), ≤50 ids per request; package price from `packagedetails` `price`. Price cache 1 hour (`PRICE_MAX_AGE_MS = 60*60*1000`). Package contents cache 24 h, evicted on worker start.
- Store-page links only: path matches `^/(agecheck/)?(app|sub|bundle)/(\d+)`.
- Popup: "N items in library"; no answer → "Extension is starting — try again".
- Version `1.1.0`.

## Review Focus
1. Steam price request fails or returns HTML → badges still appear, without prices; nothing cached. (Task 2 test `fetch failure gives nulls and is not cached`.)
2. Game both owned and wishlisted (Steam can lag) → ✅, no price. (Task 1 test.)
3. Large description (>50 not-owned links) → batched, all priced. (Task 2 test `batches 120 ids into 3 requests`.)
4. Free/delisted game (`data: []` or `success:false`) → no price, no error. (Task 2 tests.)
5. Wishlisted sub/bundle link → sub uses package rule (no wishlist for packages); bundle stays ?. (Task 1 test.)

---

### Task 1: Link anchoring, wishlist state, userdata wishlist

**Files:** Modify `src/lib/links.js`, `src/lib/ownership.js`, `src/lib/steam.js`, `src/lib/cache.js`; Test `tests/links.test.js`, `tests/ownership.test.js`, `tests/steam.test.js`, `tests/cache.test.js`

**Interfaces:**
- `ownershipStatus(link, owned, packageApps)`; `owned` gains `wishlist: Set<number>` (optional; missing = empty). Returns adds `'wishlisted'` (app not owned but in wishlist).
- `parseUserdata(json) -> {loggedIn, apps, packages, wishlist: number[]} | null` (`rgWishlist` missing or not an id list → `[]`).
- `OwnedState` gains `wishlist: number[]` (kept like apps on logged-out/failure).

- [ ] **Step 1: Failing tests**
```js
parseSteamLink('https://store.steampowered.com/news/app/1488200/view/1') === null
parseSteamLink('https://store.steampowered.com/recommended/morelike/app/1488200/') === null
// existing app/agecheck/sub/bundle/redirect cases still pass
const o = {apps:new Set([1]), packages:new Set(), wishlist:new Set([1,5])};
ownershipStatus({kind:'app',id:5}, o) === 'wishlisted'
ownershipStatus({kind:'app',id:1}, o) === 'owned'          // owned beats wishlist
ownershipStatus({kind:'app',id:6}, o) === 'not-owned'
ownershipStatus({kind:'app',id:5}, {apps:new Set(),packages:new Set()}) === 'not-owned' // no wishlist field
ownershipStatus({kind:'bundle',id:5}, o) === 'unknown'
parseUserdata({rgOwnedApps:[1],rgOwnedPackages:[],rgWishlist:[7,8]}).wishlist // [7,8]
parseUserdata({rgOwnedApps:[1],rgOwnedPackages:[]}).wishlist // []
// cache: 'first get fetches and caches' also asserts st.wishlist deepEqual [..]; 'logged out keeps previous lists' asserts wishlist kept
```
- [ ] **Step 2:** `npm test` → FAIL on the new assertions.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat: wishlist state and store-page-only links`.

### Task 2: Price parsing, formatting and price store

**Files:** Modify `src/lib/steam.js`; Create `src/lib/prices.js`; Test `tests/prices.test.js`, `tests/steam.test.js`

**Interfaces:**
- `Price = {final:number, initial:number, discount:number, finalFormatted:string, initialFormatted:string}`
- `parseAppPrices(json) -> {[appId:number]: Price|null}` (entries with no `price_overview` → null; non-object → `{}`)
- `parsePackageDetails(json, id) -> {apps:number[], price: Price|null} | null` (`price` from `data.price`: `final`, `initial`, `discount_percent`; formatted strings built with `Intl.NumberFormat('en-US',{style:'currency',currency})` from cents). `parsePackageApps` stays, implemented via this.
- `formatPrice(price: Price|null) -> {text:string, title:string} | null`
- `createPriceStore({fetchAppPrices:(ids:number[])=>Promise<any>, fetchPackage:(id:number)=>Promise<any>, storage:{get,set}, now}) -> {getPrices({apps:number[], subs:number[]}) -> Promise<{apps:{[id]:Price|null}, subs:{[id]:Price|null}}>}`; cache keys `price:app:<id>` / `price:sub:<id>` = `{price, at}`; `PRICE_MAX_AGE_MS` exported.
- `staleKeys(all:{[key]:{at:number}}, prefix:string, now:number, maxAgeMs:number) -> string[]` in `prices.js`.

- [ ] **Step 1: Failing tests**
```js
formatPrice({final:899,initial:2999,discount:70,finalFormatted:'$8.99',initialFormatted:'$29.99'}) // {text:'-70% $8.99', title:'Was $29.99'}
formatPrice({final:899,initial:899,discount:0,finalFormatted:'$8.99',initialFormatted:'$8.99'})   // {text:'$8.99', title:''}
formatPrice(null) === null
parseAppPrices({"2292800":{success:true,data:{price_overview:{currency:'USD',initial:1999,final:999,discount_percent:50,initial_formatted:'$19.99',final_formatted:'$9.99'}}},"570":{success:true,data:[]},"1":{success:false}})
  // {2292800:{final:999,initial:1999,discount:50,finalFormatted:'$9.99',initialFormatted:'$19.99'}, 570:null, 1:null}
parsePackageDetails({"45615":{success:true,data:{apps:[{id:38400}],price:{currency:'USD',initial:1999,final:499,discount_percent:75}}}},45615)
  // {apps:[38400], price:{final:499,initial:1999,discount:75,finalFormatted:'$4.99',initialFormatted:'$19.99'}}
// price store (fake fetch counting calls, fake clock):
'batches 120 ids into 3 requests'            // ≤50 ids each, all 120 present in result
'cached prices are not refetched within 1 hour', 'refetched after 1 hour'
'fetch failure gives nulls and is not cached' // fetch throws / returns '<html>' → apps:{id:null}; next call fetches again
'sub prices come from fetchPackage'
staleKeys({'pkg:1':{at:0},'pkg:2':{at:90},'price:app:1':{at:0}}, 'pkg:', 100, 50) // ['pkg:1']
```
- [ ] **Step 2:** `npm test` → FAIL (missing exports/module).
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat: price parsing and batched price store`.

### Task 3: Background wiring, badges, popup, e2e

**Files:** Modify `src/background.js`, `src/content.js`, `src/badge.css`, `src/popup.js`, `manifest.json`; Test `tests/e2e/extension.e2e.js`, `tests/e2e/fixture.html`

**Interfaces:**
- Consumes Task 1–2 exports. New message `{type:'getPrices', apps, subs}` → price store result. `getPackageApps` now caches `pkg:<id>` = `{apps, at}` via `parsePackageDetails` and also seeds `price:sub:<id>`.
- On worker start: remove `staleKeys(all,'pkg:',now,24h)` and `staleKeys(all,'price:',now,1h)`.
- Badge DOM: `<span class="slc-badge slc-<status>" title="…"><span class="slc-mark">✅|💙|⚠️|?</span><span class="slc-price" title="Was …">-70% $8.99</span></span>` (price span only when priced).
- Content script: after statuses, one `getPrices` for all not-owned/wishlisted apps and not-owned subs, then place badges. `chrome.storage.onChanged` keeps v1 behaviour (only `owned`/`pkg:` keys). Orphan: `send` detects `!chrome.runtime?.id` → disconnect observer, unknown badges with orphan title.
- `manifest.json` version `1.1.0`, `importScripts` adds `lib/prices.js`.

- [ ] **Step 1: Update e2e (failing).** userdata route adds `rgWishlist:[365360]`; fixture adds Battle Brothers (365360); price route `**/api/appdetails**` returns prices for 2292800 (`-50% $9.99`) and 365360 (`-70% $8.99`, Was `$29.99`); packagedetails includes `price`. Assert: 1 `.slc-wishlisted`; Blacksmith badge `.slc-price` text `-50% $9.99`; Battle Brothers price title `Was $29.99`; zero `.slc-owned .slc-price`; bundle has no price. Open `chrome-extension://<id>/src/popup.html` → text contains `items in library`. Existing navigation/href-reuse/updates e2e still pass.
- [ ] **Step 2:** `npm run e2e` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test && npm run e2e` → PASS.
- [ ] **Step 5:** Commit `feat: wishlist and price badges, popup fixes`.

### Task 4: Docs and package

**Files:** Modify `README.md` (states, prices, "reload tab after updating the extension")

- [ ] **Step 1:** `bash scripts/package.sh && unzip -l dist/steam-library-checker.zip | grep -q prices.js && echo ZIP_OK` → `ZIP_OK`.
- [ ] **Step 2:** Commit `docs: v1.1 README`.
