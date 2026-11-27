const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseReviewSummary, formatReview } = require('../src/lib/steam.js');
const { createReviewStore, REVIEW_MAX_AGE_MS } = require('../src/lib/reviews.js');

const fixture = (id) => fs.readFileSync(path.join(__dirname, 'fixtures', `store-${id}.html`), 'utf8');
const row = (tooltip, cls, desc, label = 'All Reviews') =>
  `<a class="user_reviews_summary_row" href="#app_reviews_hash" data-tooltip-html="${tooltip}" itemprop="aggregateRating" itemscope>
   <div class="subtitle column all">\n${label}:\t\t</div><div class="summary column">
   <span class="game_review_summary ${cls}" itemprop="description">${desc}</span></div></a>`;

test('parses the summary row from real store pages', () => {
  assert.deepEqual(parseReviewSummary(fixture(365360)), { label: 'English Reviews', desc: 'Very Positive', tone: 'positive', percent: 89, total: 15732 });
  const howl = parseReviewSummary(fixture(2172180));
  assert.equal(howl.percent, 96);
  assert.equal(howl.total, 78);
});
test('mixed and negative tones', () => {
  assert.equal(parseReviewSummary(row('55% of the 1,234 user reviews for this game are positive.', 'mixed', 'Mixed')).tone, 'mixed');
  assert.deepEqual(parseReviewSummary(row('12% of the 50 user reviews for this game are positive.', 'negative', 'Overwhelmingly Negative')),
    { label: 'All Reviews', desc: 'Overwhelmingly Negative', tone: 'negative', percent: 12, total: 50 });
});
test('no score when there is none', () => {
  assert.equal(parseReviewSummary('<html>Please enter your birth date</html>'), null);
  assert.equal(parseReviewSummary(row('Need more user reviews to generate a score', 'not_enough_reviews', '3 user reviews')), null);
  assert.equal(parseReviewSummary(null), null);
});
test('formatReview', () => {
  assert.deepEqual(formatReview({ label: 'All Reviews', desc: 'Very Positive', tone: 'positive', percent: 95, total: 19413 }),
    { text: '👍 95%', title: 'Very Positive · 95% of 19,413 reviews (All Reviews)', tone: 'positive' });
  assert.equal(formatReview(null), null);
});

function setup(page) {
  const data = {};
  let t = 0;
  let inFlight = 0;
  let maxInFlight = 0;
  const calls = [];
  const store = createReviewStore({
    fetchPage: async (id) => {
      calls.push(id);
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      return page(id);
    },
    storage: { get: async (k) => data[k], set: async (k, v) => { data[k] = v; } },
    now: () => t,
  });
  return { store, calls, max: () => maxInFlight, advance: (ms) => { t += ms; } };
}
const OK = () => row('90% of the 1,000 user reviews for this game are positive.', 'positive', 'Very Positive');

test('REVIEW_MAX_AGE_MS is 7 days', () => assert.equal(REVIEW_MAX_AGE_MS, 7 * 24 * 60 * 60 * 1000));
test('caches for 7 days', async () => {
  const s = setup(OK);
  const r = await s.store.getReviews([5]);
  assert.equal(r[5].percent, 90);
  s.advance(REVIEW_MAX_AGE_MS - 1);
  await s.store.getReviews([5]);
  assert.equal(s.calls.length, 1);
  s.advance(2);
  await s.store.getReviews([5]);
  assert.equal(s.calls.length, 2);
});
test('fetch failures are not cached', async () => {
  let n = 0;
  const s = setup(() => { n++; if (n <= 2) throw new Error('down'); return OK(); });
  assert.equal((await s.store.getReviews([5]))[5], null);
  assert.equal((await s.store.getReviews([5]))[5], null);
  assert.equal((await s.store.getReviews([5]))[5].percent, 90);
  assert.equal(s.calls.length, 3);
});
test('limits concurrency to 2', async () => {
  const s = setup(OK);
  const ids = Array.from({ length: 40 }, (_, i) => i + 1);
  const r = await s.store.getReviews(ids);
  assert.equal(Object.keys(r).length, 40);
  assert.equal(s.max(), 2);
});
test('concurrency limit is shared across overlapping callers (e.g. two tabs)', async () => {
  const s = setup(OK);
  await Promise.all([s.store.getReviews([1, 2, 3, 4, 5]), s.store.getReviews([6, 7, 8, 9, 10])]);
  assert.equal(s.max(), 2);
});

test('parses non-English tooltips (number formats vary)', () => {
  const de = parseReviewSummary(row('89 % der 15.732 Nutzerreviews für dieses Spiel sind positiv.', 'positive', 'Sehr positiv', 'Alle Rezensionen'));
  assert.equal(de.percent, 89);
  assert.equal(de.total, 15732);
  assert.equal(de.label, 'Alle Rezensionen');
  const fr = parseReviewSummary(row('89 % des 15 732 évaluations sont positives.', 'positive', 'Très positives'));
  assert.equal(fr.total, 15732);
});

test('a page with no score is remembered for a day, not refetched every scan', async () => {
  const s = setup(() => row('Need more user reviews to generate a score', 'not_enough_reviews', '3 user reviews'));
  assert.equal((await s.store.getReviews([5]))[5], null);
  await s.store.getReviews([5]);
  assert.equal(s.calls.length, 1);
  s.advance(24 * 60 * 60 * 1000 + 1);
  await s.store.getReviews([5]);
  assert.equal(s.calls.length, 2);
});
