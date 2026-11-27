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
    wishlisted: document.querySelectorAll('.slc-badge.slc-wishlisted').length,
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
      r.fulfill({ contentType: 'application/json', body: JSON.stringify({ rgOwnedApps: [1488200], rgOwnedPackages: [], rgWishlist: [365360] }) }));
    await ctx.route('https://store.steampowered.com/api/packagedetails**', (r) =>
      r.fulfill({ contentType: 'application/json', body: JSON.stringify({ 45615: { success: true, data: { apps: [{ id: 1488200 }], price: { currency: 'USD', initial: 1999, final: 499, discount_percent: 75 } } } }) }));
    await ctx.route('https://store.steampowered.com/api/appdetails**', (r) => {
      const po = (initial, final, d) => ({ success: true, data: { price_overview: { currency: 'USD', initial, final, discount_percent: d, initial_formatted: '$' + (initial / 100).toFixed(2), final_formatted: '$' + (final / 100).toFixed(2) } } });
      r.fulfill({ contentType: 'application/json', body: JSON.stringify({ 2292800: po(1999, 999, 50), 365360: po(2999, 899, 70), 1488200: po(1999, 699, 65) }) });
    });
    const STORE_PAGE = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'store-365360.html'), 'utf8');
    const pageRequests = [];
    await ctx.route('https://store.steampowered.com/app/**', (r) => {
      pageRequests.push(new URL(r.request().url()).pathname);
      r.fulfill({ contentType: 'text/html', body: STORE_PAGE });
    });
    await ctx.route('https://www.youtube.com/watch**', (r) => r.fulfill({ contentType: 'text/html', body: FIXTURE }));

    let [sw] = ctx.serviceWorkers();
    if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 10000 });

    const page = await ctx.newPage();
    await page.goto('https://www.youtube.com/watch?v=a');
    await page.waitForFunction(() => document.querySelectorAll('.slc-badge').length >= 6, null, { timeout: 10000 });
    await page.waitForTimeout(1000); // let any duplicate scans happen
    let c = await counts(page);
    console.log('first page', c);
    assert.deepEqual(c, { owned: 3, notOwned: 1, wishlisted: 1, unknown: 1, total: 6, doubled: 0 });
    const tip = await page.getAttribute('.slc-badge.slc-owned', 'title');
    assert.equal(tip, 'In your library');
    assert.equal(await page.getAttribute('.slc-badge.slc-wishlisted', 'title'), 'On your wishlist');
    assert.equal(await page.textContent('.slc-badge.slc-not-owned .slc-price'), '-50% $9.99');
    assert.equal(await page.textContent('.slc-badge.slc-wishlisted .slc-price'), '-70% $8.99');
    assert.equal(await page.getAttribute('.slc-badge.slc-wishlisted .slc-price', 'title'), 'Was $29.99');
    assert.equal(await page.locator('.slc-badge.slc-owned .slc-price').count(), 0);
    assert.equal(await page.locator('.slc-badge.slc-unknown .slc-price').count(), 0);
    assert.equal(await page.textContent('.slc-badge.slc-not-owned .slc-mark'), '⚠️');
    await page.waitForSelector('.slc-not-owned .slc-review', { timeout: 8000 });
    assert.equal(await page.textContent('.slc-not-owned .slc-review'), '👍 89%');
    assert.match(await page.getAttribute('.slc-not-owned .slc-review', 'title'), /^Very Positive · 89% of 15,732 reviews/);
    assert.ok(await page.$('.slc-not-owned .slc-review.slc-review-positive'));
    await page.waitForSelector('.slc-wishlisted .slc-review', { timeout: 8000 });
    assert.equal(await page.locator('.slc-owned .slc-review').count(), 0);
    assert.equal(await page.locator('.slc-unknown .slc-review').count(), 0);
    assert.ok(!pageRequests.some((p) => p.startsWith('/app/1488200')), 'no store page fetched for an owned game');
    // review comes after the price
    assert.deepEqual(await page.evaluate(() => [...document.querySelector('.slc-not-owned').children].map((c) => c.className.split(' ')[0])), ['slc-mark', 'slc-price', 'slc-review']);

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
    assert.deepEqual(c, { owned: 1, notOwned: 1, wishlisted: 0, unknown: 0, total: 2, doubled: 0 });

    // YouTube reuses the same <a> element with a new address.
    await page.evaluate(() => {
      document.querySelectorAll('#description-inline-expander a')[1].href = 'https://store.steampowered.com/app/2292800/';
    });
    await page.waitForFunction(() => document.querySelectorAll('.slc-badge.slc-not-owned').length === 2, null, { timeout: 10000 });
    await page.waitForTimeout(1000);
    c = await counts(page);
    console.log('after href reuse', c);
    assert.deepEqual(c, { owned: 0, notOwned: 2, wishlisted: 0, unknown: 0, total: 2, doubled: 0 });

    // Popup wording.
    const extId = new URL(sw.url()).host;
    const popup = await ctx.newPage();
    await popup.goto(`chrome-extension://${extId}/src/popup.html`);
    await popup.waitForFunction(() => !document.getElementById('status').textContent.includes('Checking'), null, { timeout: 5000 });
    const status = await popup.textContent('#status');
    console.log('popup', status);
    assert.match(status, /1 item in library|items in library/);
    console.log('E2E PASS');
  } finally {
    await ctx.close();
  }
})().catch((e) => { console.error('E2E FAIL', e.message); process.exit(1); });
