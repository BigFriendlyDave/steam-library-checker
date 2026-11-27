// End-to-end: loads the unpacked extension in Chromium against a fake YouTube page and fake Steam.
process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = '1';
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const EXT = path.resolve(__dirname, '../..');
const FIXTURE = fs.readFileSync(path.join(__dirname, 'fixture.html'), 'utf8');

async function counts(page) {
  return page.evaluate(() => ({
    owned: document.querySelectorAll('.slc-badge.slc-owned').length,
    notOwned: document.querySelectorAll('.slc-badge.slc-not-owned').length,
    unknown: document.querySelectorAll('.slc-badge.slc-unknown').length,
    total: document.querySelectorAll('.slc-badge').length,
    doubled: [...document.querySelectorAll('a')].filter((a) => a.nextElementSibling && a.nextElementSibling.matches('.slc-badge') && a.nextElementSibling.nextElementSibling && a.nextElementSibling.nextElementSibling.matches('.slc-badge')).length,
  }));
}

(async () => {
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slc-'));
  const ctx = await chromium.launchPersistentContext(userDir, {
    headless: true,
    channel: 'chromium',
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  try {
    await ctx.route('https://store.steampowered.com/dynamicstore/userdata/**', (r) =>
      r.fulfill({ contentType: 'application/json', body: JSON.stringify({ rgOwnedApps: [1488200], rgOwnedPackages: [], rgWishlist: [] }) }));
    await ctx.route('https://store.steampowered.com/api/packagedetails**', (r) =>
      r.fulfill({ contentType: 'application/json', body: JSON.stringify({ 45615: { success: true, data: { apps: [{ id: 1488200 }] } } }) }));
    await ctx.route('https://www.youtube.com/watch**', (r) => r.fulfill({ contentType: 'text/html', body: FIXTURE }));

    let [sw] = ctx.serviceWorkers();
    if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 10000 });

    const page = await ctx.newPage();
    await page.goto('https://www.youtube.com/watch?v=a');
    await page.waitForFunction(() => document.querySelectorAll('.slc-badge').length >= 5, null, { timeout: 10000 });
    await page.waitForTimeout(1000); // let any duplicate scans happen
    let c = await counts(page);
    console.log('first page', c);
    assert.deepEqual(c, { owned: 3, notOwned: 1, unknown: 1, total: 5, doubled: 0 });
    const tip = await page.getAttribute('.slc-badge.slc-owned', 'title');
    assert.equal(tip, 'In your library');

    // Simulate YouTube SPA navigation: description replaced in place.
    await page.evaluate(() => {
      document.querySelector('#description-inline-expander').innerHTML =
        '<span>Next video <a href="https://www.youtube.com/redirect?q=https%3A%2F%2Fstore.steampowered.com%2Fapp%2F2292800">x</a> ' +
        '<a href="https://store.steampowered.com/app/1488200/">y</a></span>';
      document.dispatchEvent(new Event('yt-navigate-finish'));
    });
    await page.waitForFunction(() => document.querySelectorAll('.slc-badge').length === 2, null, { timeout: 10000 });
    await page.waitForTimeout(1000);
    c = await counts(page);
    console.log('after navigation', c);
    assert.deepEqual(c, { owned: 1, notOwned: 1, unknown: 0, total: 2, doubled: 0 });

    // YouTube reuses the same <a> element with a new address.
    await page.evaluate(() => {
      document.querySelectorAll('#description-inline-expander a')[1].href = 'https://store.steampowered.com/app/2292800/';
    });
    await page.waitForFunction(() => document.querySelectorAll('.slc-badge.slc-not-owned').length === 2, null, { timeout: 10000 });
    await page.waitForTimeout(1000);
    c = await counts(page);
    console.log('after href reuse', c);
    assert.deepEqual(c, { owned: 0, notOwned: 2, unknown: 0, total: 2, doubled: 0 });
    console.log('E2E PASS');
  } finally {
    await ctx.close();
  }
})().catch((e) => { console.error('E2E FAIL', e.message); process.exit(1); });
