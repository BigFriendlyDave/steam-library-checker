// Humble Bundle pages: Steam games get ✅ / 💙 / ⚠️ / ? next to their titles.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { launch } = require('./helpers.js');

const data = (n) => fs.readFileSync(path.join(__dirname, '..', 'fixtures', n), 'utf8').replace(/<\/?(html|body)>|<!doctype html>/g, '');
const card = (t) => `<div data-testid="bundle-item-card"><div class="p-3"><div class="line-clamp-2 font-extrabold">${t}</div></div></div>`;
const BUNDLE = `<!doctype html><html><body>
  <div id="cards">${['Zoominoes', 'Into The Grid', 'Panzer Deck', 'Lost For Swords', 'Hungry Horrors'].map(card).join('')}</div>
  <div class="html-text"><p>Build a zoo in <em>Zoominoes</em>!</p></div>
  ${data('humble-bundle.html')}</body></html>`;
const CHOICE = `<!doctype html><html><body>${data('humble-choice.html')}</body></html>`;

const APPS = { Zoominoes: 3282420, 'Into The Grid': 2576200, 'Panzer Deck': 3872650, 'Space Haven': 979110, 'The Outer Worlds 2': 1449110, 'Hungry Horrors': 3048840 };
// Steam-side developers; Hungry Horrors deliberately differs from Humble's "Clumsy Bear Studio".
const DEVS = { 3282420: ['Starlight Games inc.'], 2576200: ['Flatline Studios'], 3872650: ['Smash Wall'], 979110: ['Bugbyte Ltd.'], 3048840: ['Some Other Company'] };

(async () => {
  const { ctx, sw } = await launch();
  try {
    const searches = [];
    await ctx.route('https://store.steampowered.com/dynamicstore/userdata/**', (r) =>
      r.fulfill({ contentType: 'application/json', body: JSON.stringify({ rgOwnedApps: [3282420, 979110], rgOwnedPackages: [], rgWishlist: [3872650] }) }));
    await ctx.route('https://store.steampowered.com/api/storesearch/**', (r) => {
      const term = new URL(r.request().url()).searchParams.get('term');
      searches.push(term);
      const id = APPS[term];
      r.fulfill({ contentType: 'application/json', body: JSON.stringify({ total: id ? 1 : 0, items: id ? [{ type: 'app', id, name: term }] : [] }) });
    });
    await ctx.route('https://store.steampowered.com/api/appdetails**', (r) => {
      const id = Number(new URL(r.request().url()).searchParams.get('appids'));
      r.fulfill({ contentType: 'application/json', body: JSON.stringify({ [id]: { success: true, data: { developers: DEVS[id] || [], publishers: [] } } }) });
    });
    await ctx.route('https://www.humblebundle.com/games/test', (r) => r.fulfill({ contentType: 'text/html', body: BUNDLE }));
    await ctx.route('https://www.humblebundle.com/store', (r) => r.fulfill({ contentType: 'text/html', body: BUNDLE }));
    let flaky = 0;
    await ctx.route('https://www.humblebundle.com/games/flaky', (r) => {
      flaky++;
      if (flaky === 1) r.fulfill({ status: 503, contentType: 'text/html', body: '<html>busy</html>' });
      else r.fulfill({ contentType: 'text/html', body: BUNDLE });
    });
    await ctx.route('https://www.humblebundle.com/membership', (r) => r.fulfill({ contentType: 'text/html', body: CHOICE }));

    const page = await ctx.newPage();
    await page.goto('https://www.humblebundle.com/games/test');
    await page.waitForFunction(() => document.querySelectorAll('#cards .slc-badge').length === 5, null, { timeout: 10000 });
    const marks = await page.evaluate(() => [...document.querySelectorAll('#cards .line-clamp-2')].map((e) => {
      const b = e.querySelector('.slc-badge');
      return b && [e.firstChild.textContent, b.className.replace('slc-badge ', ''), b.title];
    }));
    console.log(marks);
    assert.deepEqual(marks.map((m) => m[1]), ['slc-owned', 'slc-not-owned', 'slc-wishlisted', 'slc-unknown', 'slc-unknown']);
    assert.match(marks[4][2], /different developer/i, 'same name, different developer → not trusted');
    assert.match(marks[0][2], /gift/i);
    assert.match(marks[3][2], /couldn't find/i);
    assert.equal(await page.locator('.html-text .slc-badge').count(), 0, 'no badge inside description text');
    await page.waitForTimeout(800);
    assert.equal(await page.locator('.slc-badge').count(), 5, 'one badge per title');

    // A ticking countdown must not cause constant re-checking.
    // Count messages reaching the background from here on, with a listener added by the test itself.
    await sw.evaluate(() => {
      self.testMessageCount = 0;
      chrome.runtime.onMessage.addListener(() => { self.testMessageCount++; });
    });
    const before = 0;
    await page.evaluate(() => {
      const c = document.createElement('div'); c.id = 'countdown'; document.body.prepend(c);
      let n = 0; setInterval(() => { c.textContent = 'Offer ends in ' + (n++) + 's'; }, 100);
    });
    await page.waitForTimeout(3000);
    const during = (await sw.evaluate(() => self.testMessageCount)) - before;
    console.log('messages during 3s of countdown:', during);
    assert.ok(during <= 2, 'countdown ticks should not trigger lookups');
    // Sanity check that the counter works: a fresh page load does message the background.
    await page.reload();
    await page.waitForFunction(() => document.querySelectorAll('#cards .slc-badge').length === 5, null, { timeout: 10000 });
    assert.ok((await sw.evaluate(() => self.testMessageCount)) > during, 'message counter should see the reload');

    // Client-side navigation to the Choice page: the extension re-reads the new page's data.
    await page.evaluate(() => {
      history.pushState({}, '', '/membership');
      document.body.insertAdjacentHTML('beforeend', '<section id="choice"><h3>Space Haven</h3><h3>The Outer Worlds 2</h3>' +
        '<button id="tile1" aria-label="Space Haven" style="position:relative"><img alt=""></button>' +
        '<button id="tile2" aria-label="The Outer Worlds 2" style="position:relative"><img alt=""></button></section>');
    });
    await page.waitForFunction(() => document.querySelectorAll('#choice .slc-badge').length >= 1, null, { timeout: 10000 });
    await page.waitForTimeout(800);
    const choice = await page.evaluate(() => [...document.querySelectorAll('#choice h3')].map((h) => (h.querySelector('.slc-badge') || {}).className || 'none'));
    console.log(choice);
    assert.deepEqual(choice, ['slc-badge slc-owned', 'none'], 'Outer Worlds 2 is not a Steam key, so no badge');
    assert.ok(!searches.includes('The Outer Worlds 2'), 'non-Steam items are not looked up');
    // Carousel tiles are image buttons labelled with the title: marker goes in the tile's corner.
    await page.waitForSelector('#tile1 .slc-badge.slc-overlay', { timeout: 5000 });
    assert.equal(await page.getAttribute('#tile1 .slc-badge', 'class'), 'slc-badge slc-owned slc-overlay');
    assert.equal(await page.locator('#tile2 .slc-badge').count(), 0);

    // Other Humble pages (store, search, …) are left alone.
    const searchesBefore = searches.length;
    const store = await ctx.newPage();
    await store.goto('https://www.humblebundle.com/store');
    await store.waitForTimeout(2000);
    assert.equal(await store.locator('.slc-badge').count(), 0, 'no markers on store pages');
    assert.equal(searches.length, searchesBefore, 'no Steam lookups from store pages');

    // A failed page load during client-side navigation is retried, not remembered.
    await store.evaluate(() => {
      history.pushState({}, '', '/games/flaky');
      document.body.insertAdjacentHTML('beforeend', '<div id="flaky"><div class="font-extrabold">Zoominoes</div></div>');
    });
    await store.waitForTimeout(1500);
    await store.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<div class="font-extrabold">Into The Grid</div>'));
    await store.waitForSelector('#flaky .slc-badge', { timeout: 15000 });
    console.log('E2E PASS');
  } finally {
    await ctx.close();
  }
})().catch((e) => { console.error('E2E FAIL', e.message); process.exit(1); });
