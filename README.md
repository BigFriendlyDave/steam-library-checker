# Steam Library Checker

A Chrome extension that marks Steam links in YouTube video descriptions:

- ✅ — already in your Steam library
- ⚠️ — not in your library
- grey **?** — couldn't check (not logged in to Steam yet, or a bundle link)

Hover a marker to see what it means.

## Install (Chrome, Edge, Brave)

1. Unzip `steam-library-checker.zip` somewhere you'll keep it (Chrome loads it from that folder).
2. Open `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and choose the unzipped folder (the one containing `manifest.json`).
5. Make sure you're logged in at <https://store.steampowered.com> in the same browser.
6. Open any YouTube video with Steam links in the description.

Click the extension's toolbar icon to see how many games it knows about, and press
**Refresh library** after buying something (it also refreshes on its own every 6 hours).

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
