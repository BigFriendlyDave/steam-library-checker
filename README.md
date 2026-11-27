# Steam Library Checker

A Chrome extension that marks Steam links in YouTube video descriptions:

- ✅ — already in your Steam library
- 💙 — on your Steam wishlist
- ⚠️ — not in your library
- grey **?** — couldn't check (not logged in to the Steam store, a bundle link, or the extension
  was just updated — reload the tab)

Games you don't own also show Steam's current price, e.g. `-70% $8.99` (hover for the original
price). Prices are in your Steam account's currency and refresh every hour. Free or unavailable
games show no price.

They also show Steam's review score, e.g. `👍 95%`, coloured like Steam (blue positive, orange
mixed, red negative); hover for the full verdict, such as "Very Positive · 95% of 19,413 reviews
(All Reviews)". It matches what Steam shows you, including your review-language setting. Scores are
read from each game's store page (two at a time) and remembered for a week. Games with too few
reviews show no score.

## Humble Bundle

On Humble Bundle **bundle pages** and the **Humble Choice** page, each game delivered as a Steam key gets
the same markers next to its title:

- ✅ — already in your Steam library, so you can gift that key
- 💙 — on your Steam wishlist
- ⚠️ — not in your Steam library
- grey **?** — couldn't match the title to a Steam game (check it yourself), or not logged in to Steam

Humble doesn't say which Steam game each item is, so titles are matched to Steam by exact name using
Steam's store search, then double-checked by comparing the developer/publisher on both sides
(remembered for 30 days). If there isn't exactly one exact match, or the developers don't match, it
shows **?** rather than guessing. If either side lists no developer, a ✅ says "matched by name only —
double-check before gifting". Items that aren't Steam keys (e.g. Battle.net) get no marker.

Choice carousel tiles get the marker in their top-left corner.

On **Your Library** (`/home/library`), each Steam row in the Purchased list gets a marker after its
title — so you can see which unrevealed keys are for games you already own and can gift — and so does
the Choice carousel at the top. Rows for other stores (no Steam icon) are left alone.

Only bundle pages (`/games/…`), the Choice page (`/membership…`) and Your Library are checked.

## Install (Chrome, Edge, Brave)

1. Unzip `steam-library-checker.zip` somewhere you'll keep it (Chrome loads it from that folder).
2. Open `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and choose the unzipped folder (the one containing `manifest.json`).
5. Make sure you're logged in at <https://store.steampowered.com> in the same browser.
6. Open any YouTube video with Steam links in the description.

Click the extension's toolbar icon to see how many games it knows about, and press
**Refresh library** after buying something or changing your wishlist (it also refreshes on its own every 6 hours).

After updating the extension, reload any YouTube tabs that were already open.

## How it works

The extension reads your owned games from the Steam store using your existing login in Chrome
(the same data that makes the store show "In Library"). Nothing is sent anywhere else, and no
API key is needed. If you get logged out, it keeps using the last list it saved.

## Development

```bash
npm test          # unit tests
npm run e2e       # loads the extension in Chromium against a sample page (needs Playwright)
bash scripts/package.sh
```

## License

MIT — see [LICENSE](LICENSE).
