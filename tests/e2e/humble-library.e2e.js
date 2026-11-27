// Humble "Your Library" page: Steam rows in the Purchased list and the Choice carousel get markers.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { launch } = require('./helpers.js');

const PAGE = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'humble-library.html'), 'utf8');
// What Steam's search returns for each title (name as Steam spells it).
const SEARCH = {
  'Space Haven': [979110, 'Space Haven'], Dysmantle: [846770, 'DYSMANTLE'], DYSMANTLE: [846770, 'DYSMANTLE'],
  'Squeakross: Home Squeak Home': [2871440, 'Squeakross: Home Squeak Home'],
  'Crisol: Theatre of Idols': [1790930, 'Crisol: Theater of Idols'], 'Crisol: Theater of Idols': [1790930, 'Crisol: Theater of Idols'],
  'Mafia: The Old Country': [1941540, 'Mafia: The Old Country'], 'SHINOBI: Art of Vengeance': [2361770, 'SHINOBI: Art of Vengeance'],
  'Yakuza 6: The Song of Life': [1388590, 'Yakuza 6: The Song of Life'],
};
const DEVS = { 979110: ['Bugbyte Ltd.'], 846770: ['10tons'], 2871440: ['Alblune'], 1790930: ['Vermila Studios'], 1941540: ['Hangar 13'], 2361770: ['Lizardcube'], 1388590: ['RGG Studio'] };

(async () => {
  const { ctx } = await launch();
  try {
    await ctx.route('https://store.steampowered.com/dynamicstore/userdata/**', (r) =>
      r.fulfill({ contentType: 'application/json', body: JSON.stringify({ rgOwnedApps: [979110, 846770], rgOwnedPackages: [], rgWishlist: [] }) }));
    await ctx.route('https://store.steampowered.com/api/storesearch/**', (r) => {
      const hit = SEARCH[new URL(r.request().url()).searchParams.get('term')];
      r.fulfill({ contentType: 'application/json', body: JSON.stringify({ total: hit ? 1 : 0, items: hit ? [{ type: 'app', id: hit[0], name: hit[1] }] : [] }) });
    });
    await ctx.route('https://store.steampowered.com/api/appdetails**', (r) => {
      const id = Number(new URL(r.request().url()).searchParams.get('appids'));
      r.fulfill({ contentType: 'application/json', body: JSON.stringify({ [id]: { success: true, data: { developers: DEVS[id] || [], publishers: [] } } }) });
    });
    await ctx.route('https://www.humblebundle.com/home/library', (r) => r.fulfill({ contentType: 'text/html', body: PAGE }));

    const page = await ctx.newPage();
    await page.goto('https://www.humblebundle.com/home/library');
    await page.waitForFunction(() => document.querySelectorAll('#purchased .slc-badge').length === 5, null, { timeout: 15000 });
    const rows = await page.evaluate(() => [...document.querySelectorAll('#purchased a[href*="/home/library/content/"]')].map((a) => {
      const b = a.querySelector('.slc-badge');
      return [a.textContent.replace(/[✅💙⚠️?]/gu, '').trim().split('November')[0].trim(), b ? b.dataset.slcStatus : 'none', b ? b.title : ''];
    }));
    console.log(rows);
    const by = Object.fromEntries(rows.map(([t, s, tip]) => [t, [s, tip]]));
    assert.equal(by['Space Haven'][0], 'owned');
    assert.match(by['Space Haven'][1], /you can gift this key/);
    assert.equal(by['Dysmantle'][0], 'owned', 'Humble spells it "Dysmantle", Steam "DYSMANTLE"');
    assert.equal(by['Squeakross: Home Squeak Home'][0], 'not-owned');
    assert.equal(by['Crisol: Theatre of Idols'][0], 'unknown', 'Theatre vs Theater is not an exact match');
    assert.equal(by['Check In, Please Playtest'][0], 'unknown');
    assert.equal(await page.locator('#purchased .slc-badge').count(), 5, 'one marker per row');

    // The Choice carousel at the top: Steam games marked, the Battle.net one isn't.
    await page.waitForFunction(() => document.querySelectorAll('#carousel .slc-badge').length >= 7, null, { timeout: 15000 });
    const cards = await page.evaluate(() => [...document.querySelectorAll('#carousel [data-testid="product-card-footer"]')].map((f) => {
      const b = f.querySelector('.slc-badge');
      return [f.textContent.replace(/[✅💙⚠️?]/gu, '').trim(), b ? b.dataset.slcStatus : 'none'];
    }));
    console.log(cards);
    const card = Object.fromEntries(cards);
    assert.equal(card['Space Haven'], 'owned');
    assert.equal(card['The Outer Worlds 2'], 'none');
    assert.equal(card['Mafia: The Old Country'], 'not-owned');

    // A non-Steam row (no Steam icon) gets nothing.
    await page.evaluate(() => document.querySelector('#purchased').insertAdjacentHTML('beforeend',
      '<a id="gog" href="https://www.humblebundle.com/home/library/content/x"><div><div><div aria-label="GOG" role="img"></div></div><div><div>Space Haven</div><div>Some Bundle</div></div></div></a>'));
    await page.waitForTimeout(1500);
    assert.equal(await page.locator('#gog .slc-badge').count(), 0, 'non-Steam rows are not marked');
    console.log('E2E PASS');
  } finally {
    await ctx.close();
  }
})().catch((e) => { console.error('E2E FAIL', e.message); process.exit(1); });
