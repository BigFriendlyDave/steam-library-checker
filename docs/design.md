# Steam Library Checker — Chrome extension (design)

## Why
Dave watches Steam-sale recommendation videos on YouTube (e.g. Nookrium) and owns 4,000+ games.
He wants to see, right in the video description, which recommended games he already owns.

## Goals
- On YouTube watch pages, find every Steam store link in the description.
- Put a green tick ✅ next to owned games and a yellow ⚠️ next to games not owned.
- Works as you click from video to video (YouTube doesn't reload pages) and when the description expands.

## Non-goals (v1)
- Firefox / other browsers (Chrome-family only; loaded via "Load unpacked").
- Wishlist marker, prices/discounts, links outside the description (comments etc.).

## Anti-goals
- Wrong ticks. If ownership can't be determined, show a grey "?" — never guess.
- Slowing YouTube down or breaking its layout.

## Approaches considered
- **A. Use Steam login in the browser (chosen).** Reads owned apps/packages from the Steam store's
  own "userdata" endpoint using the browser's Steam session. No key; handles bundle (sub) links;
  needs you logged into Steam in Chrome.
- B. Steam Web API key in settings. Works logged out, but stores a key, no package ownership,
  extra lookups for bundles. Rejected: more setup, less accurate.

## How it works
- **Manifest V3.** Permissions: `storage`; host access to `store.steampowered.com` and `www.youtube.com`.
- **Background worker** fetches `https://store.steampowered.com/dynamicstore/userdata/` with
  cookies (owned app IDs + owned package IDs). Empty lists = logged out. Result cached in
  `chrome.storage.local`; refreshed when older than 6 hours or on demand.
- **Content script** (youtube.com) watches the description for links. YouTube wraps links as
  `youtube.com/redirect?...&q=<real url>`; unwrap, then parse `/app/<id>`, `/sub/<id>`, `/bundle/<id>`.
  - app → owned if the ID is in owned apps.
  - sub (package) → owned if the package is owned, or every app inside it is owned
    (package contents looked up once via the store's `packagedetails` API, cached).
  - bundle → grey "?" in v1.
  - Badge goes right after the link, with a hover tooltip ("In your library" / "Not in your library").
    Each link is marked once; re-scanned on YouTube navigation and description changes.
- **Toolbar popup:** shows "Logged in · N games · updated X ago", or "Log in to Steam", plus a Refresh button.

## Delivery & testing (builder's calls)
- Plain JavaScript, no build step, so the folder loads directly with "Load unpacked".
- Unit tests for link parsing and ownership rules; a browser test that loads the extension on a
  sample description page with a faked Steam response.
- Delivered as a zip for Dave to unzip and load in chrome://extensions (Developer mode → Load unpacked).
