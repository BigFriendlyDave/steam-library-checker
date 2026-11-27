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

(async () => {
  let failed = 0;
  for (const t of [libraryChangeUpdatesBadges, busyPageStillGetsBadged]) {
    try { await t(); } catch (e) { failed++; console.error('FAIL', t.name, e.message.split('\n')[0]); }
  }
  if (failed) process.exit(1);
  console.log('E2E PASS');
})();
