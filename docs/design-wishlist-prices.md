# Steam Library Checker v1.1 — wishlist, sale prices, fixes (design)

## Why
Dave uses the extension while watching Steam-sale videos. Knowing a game is already on his
wishlist, and what it costs right now, lets him decide from the description without opening Steam.

## Goals
- **Wishlist marker 💙** for games on his Steam wishlist that he doesn't own. Replaces ⚠️.
  States: ✅ owned · 💙 wishlisted · ⚠️ not owned · grey ? unknown.
- **Sale price** after the marker for anything not owned (⚠️, 💙, and not-owned packages):
  `-70% $8.99` when discounted, `$8.99` when not; hover shows the original price.
  No price on owned games (Dave's call). No price when Steam gives none (free, unreleased,
  delisted — Steam reports these identically, so we never print "Free").
  Prices in the account's currency (request sent with his Steam session, no `cc` override);
  cached 1 hour.
- **Smaller fixes** (from the v1 review):
  1. Orphaned content script (extension updated/reloaded while tab open): stop observing;
     badges say "Extension was updated — reload this tab".
  2. Unknown package tooltip when logged in: "Couldn't look up what's in this package".
  3. Popup: "N items in library" (count includes DLC/soundtracks); handle no answer from the
     background ("Extension is starting — try again") instead of claiming logged out.
  4. Only store-page links get a badge: path must start with `/app/`, `/sub/`, `/bundle/`
     or `/agecheck/app/` (no `/news/app/…`, `/recommended/morelike/app/…`).
  5. Package-contents cache entries older than 24h are evicted (on worker start-up).

## Non-goals
Price history/lowest price, prices for owned games, currency override, Firefox.

## Anti-goals
A wrong price is worse than no price: anything unexpected → show nothing.
Never slow the page: one batched price request per scan, not one per link.

## Approaches
- **Batch store `appdetails?filters=price_overview` for apps + `packagedetails` for subs (chosen).**
  Works with the existing session/host permissions; batching keeps it to ~1 request per video.
- Scrape store pages per game: slow and fragile. Rejected.
- Third-party price APIs (e.g. IsThereAnyDeal): needs a key and another host; doesn't show
  Steam's own price in his currency. Rejected.

## Builder's calls
- Wishlist comes from the same `userdata` response (`rgWishlist`, list of app ids).
- Packages: price from `packagedetails` `price` field (same request already used for contents).
- Price chunk size 50 app ids per request.
