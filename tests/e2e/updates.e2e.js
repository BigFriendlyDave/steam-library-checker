// Regression tests from the final review: badges update when the library changes,
// and a constantly-changing page doesn't starve the scan.
const assert = require('node:assert/strict');
const { launch, badgeClasses } = require('./helpers.js');

const PAGE = `<!doctype html><body><div id="busy"></div><div id="description"><ytd-text-inline-expander id="exp"><span>
  A <a href="https://store.steampowered.com/app/1488200/">a</a>
  B <a href="https://store.steampowered.com/app/2292800/">b</a>
</span></ytd-text-inline-expander></div></body>`;

async function libraryChangeUpdatesBadges() {
  const { ctx, sw } = await launch();
  try {
    let userdata = { rgOwnedApps: [], rgOwnedPackages: [] }; // logged out
    await ctx.route('https://store.steampowered.com/dynamicstore/userdata/**', (r) =>
      r.fulfill({ contentType: 'application/json', body: JSON.stringify(userdata) }));
    await ctx.route('https://www.youtube.com/watch**', (r) => r.fulfill({ contentType: 'text/html', body: PAGE }));
    const page = await ctx.newPage();
    await page.goto('https://www.youtube.com/watch?v=a');
    await page.waitForFunction(() => document.querySelectorAll('.slc-badge').length === 2, null, { timeout: 10000 });
    assert.deepEqual(await badgeClasses(page), ['slc-unknown', 'slc-unknown']);

    userdata = { rgOwnedApps: [1488200], rgOwnedPackages: [] }; // user logs in, presses Refresh
    await sw.evaluate(() => owned.refresh());
    await page.waitForFunction(() => document.querySelectorAll('.slc-badge.slc-unknown').length === 0, null, { timeout: 5000 })
      .catch(() => {});
    assert.deepEqual(await badgeClasses(page), ['slc-owned', 'slc-not-owned']);
    console.log('PASS library change updates badges');
  } finally {
    await ctx.close();
  }
}

async function busyPageStillGetsBadged() {
  const { ctx } = await launch();
  try {
    await ctx.route('https://store.steampowered.com/dynamicstore/userdata/**', (r) =>
      r.fulfill({ contentType: 'application/json', body: JSON.stringify({ rgOwnedApps: [1488200], rgOwnedPackages: [] }) }));
    await ctx.route('https://www.youtube.com/watch**', (r) =>
      r.fulfill({ contentType: 'text/html', body: PAGE.replace('<div id="description">', '<script>setInterval(()=>{const b=document.getElementById("busy");b.textContent=Date.now();},100)</script><div id="description">') }));
    const page = await ctx.newPage();
    await page.goto('https://www.youtube.com/watch?v=a');
    await page.waitForFunction(() => document.querySelectorAll('.slc-badge').length === 2, null, { timeout: 4000 })
      .catch(() => {});
    assert.deepEqual(await badgeClasses(page), ['slc-owned', 'slc-not-owned']);
    console.log('PASS busy page still gets badged');
  } finally {
    await ctx.close();
  }
}

async function slowPrices(ctx, ms) {
  await ctx.route('https://store.steampowered.com/dynamicstore/userdata/**', (r) =>
    r.fulfill({ contentType: 'application/json', body: JSON.stringify({ rgOwnedApps: [1488200], rgOwnedPackages: [] }) }));
  await ctx.route('https://store.steampowered.com/api/appdetails**', async (r) => {
    await new Promise((res) => setTimeout(res, ms));
    r.fulfill({ contentType: 'application/json', body: JSON.stringify({ 2292800: { success: true, data: { price_overview: { currency: 'USD', initial: 1999, final: 999, discount_percent: 50, initial_formatted: '$19.99', final_formatted: '$9.99' } } } }) }).catch(() => {});
  });
  await ctx.route('https://www.youtube.com/watch**', (r) => r.fulfill({ contentType: 'text/html', body: PAGE }));
}

async function badgesDoNotWaitForPrices() {
  const { ctx } = await launch();
  try {
    await slowPrices(ctx, 4000);
    const page = await ctx.newPage();
    await page.goto('https://www.youtube.com/watch?v=a');
    await page.waitForFunction(() => document.querySelectorAll('.slc-badge').length === 2, null, { timeout: 2000 }).catch(() => {});
    assert.deepEqual(await badgeClasses(page), ['slc-owned', 'slc-not-owned'], 'badges should appear before prices arrive');
    await page.waitForSelector('.slc-not-owned .slc-price', { timeout: 8000 });
    assert.equal(await page.textContent('.slc-not-owned .slc-price'), '-50% $9.99');
    console.log('PASS badges do not wait for prices');
  } finally {
    await ctx.close();
  }
}

async function recycledLinkDuringPriceRequest() {
  const { ctx } = await launch();
  try {
    await slowPrices(ctx, 3000);
    const page = await ctx.newPage();
    await page.goto('https://www.youtube.com/watch?v=a');
    // While the first scan's price request is out, YouTube points the not-owned link at an owned game.
    await page.waitForTimeout(800);
    await page.evaluate(() => { document.querySelectorAll('#exp a')[1].href = 'https://store.steampowered.com/app/1488200/'; });
    await page.waitForTimeout(5000);
    const final = await page.evaluate(() => [...document.querySelectorAll('#exp a')].map((a) => {
      const b = a.nextElementSibling;
      return b && b.matches('.slc-badge') ? b.className.replace('slc-badge ', '') : 'none';
    }));
    assert.deepEqual(final, ['slc-owned', 'slc-owned'], 'link now pointing at an owned game must show ✅');
    console.log('PASS recycled link during price request');
  } finally {
    await ctx.close();
  }
}

async function reviewsArriveOneByOne() {
  const { ctx } = await launch();
  try {
    const fixture = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'fixtures', 'store-365360.html'), 'utf8');
    await ctx.route('https://store.steampowered.com/dynamicstore/userdata/**', (r) =>
      r.fulfill({ contentType: 'application/json', body: JSON.stringify({ rgOwnedApps: [1488200], rgOwnedPackages: [] }) }));
    await ctx.route('https://store.steampowered.com/app/**', async (r) => {
      if (r.request().url().includes('/app/365360/')) await new Promise((res) => setTimeout(res, 6000));
      r.fulfill({ contentType: 'text/html', body: fixture }).catch(() => {});
    });
    await ctx.route('https://www.youtube.com/watch**', (r) => r.fulfill({ contentType: 'text/html', body:
      '<!doctype html><body><div id="description"><ytd-text-inline-expander><span>' +
      'Slow <a href="https://store.steampowered.com/app/365360/">s</a> Fast <a href="https://store.steampowered.com/app/2292800/">f</a>' +
      '</span></ytd-text-inline-expander></div></body>' }));
    const page = await ctx.newPage();
    await page.goto('https://www.youtube.com/watch?v=a');
    const t0 = Date.now();
    await page.waitForSelector('a[href*="2292800"] + .slc-badge .slc-review', { timeout: 4000 }).catch(() => {});
    const fastShown = await page.$('a[href*="2292800"] + .slc-badge .slc-review');
    assert.ok(fastShown, 'fast game score should not wait for the slow page');
    console.log('PASS reviews arrive one by one (' + (Date.now() - t0) + 'ms)');
  } finally {
    await ctx.close();
  }
}

(async () => {
  let failed = 0;
  for (const t of [libraryChangeUpdatesBadges, busyPageStillGetsBadged, badgesDoNotWaitForPrices, recycledLinkDuringPriceRequest, reviewsArriveOneByOne]) {
    try { await t(); } catch (e) { failed++; console.error('FAIL', t.name, e.message.split('\n')[0]); }
  }
  if (failed) process.exit(1);
  console.log('E2E PASS');
})();
