// Steam review summaries, read from store pages. Cached a week; at most 2 pages load at once.
(function (root) {
  const REVIEW_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
  const NO_SCORE_MAX_AGE_MS = 24 * 60 * 60 * 1000; // too few reviews, age gate, etc.
  const CONCURRENCY = 2;
  const lib = () => (root.SLC && root.SLC.parseReviewSummary ? root.SLC : require('./steam.js'));

  function createReviewStore({ fetchPage, storage, now }) {
    const inflight = new Map(); // id -> Promise<Review|null>, shared by overlapping requests
    let active = 0;
    const waiting = [];
    const acquire = () => (active < CONCURRENCY ? (active++, Promise.resolve()) : new Promise((r) => waiting.push(r)));
    const release = () => (waiting.length ? waiting.shift()() : active--);

    async function load(id) {
      let html;
      await acquire();
      try {
        html = await fetchPage(id);
      } catch {
        return null; // network error / timeout: try again next time
      } finally {
        release();
      }
      const review = lib().parseReviewSummary(html);
      await storage.set('review:' + id, { review, at: now() }); // a page with no score is remembered too
      return review;
    }

    function one(id) {
      if (!inflight.has(id)) inflight.set(id, load(id).finally(() => inflight.delete(id)));
      return inflight.get(id);
    }

    async function getReviews(ids) {
      const out = {};
      const missing = [];
      for (const id of [...new Set(ids.map(Number).filter(Number.isInteger))]) {
        const e = await storage.get('review:' + id);
        if (e && now() - e.at < (e.review ? REVIEW_MAX_AGE_MS : NO_SCORE_MAX_AGE_MS)) out[id] = e.review;
        else missing.push(id);
      }
      const got = await Promise.all(missing.map(one));
      missing.forEach((id, i) => { out[id] = got[i]; });
      return out;
    }

    return { getReviews };
  }

  root.SLC = Object.assign(root.SLC || {}, { createReviewStore, REVIEW_MAX_AGE_MS });
  if (typeof module !== 'undefined') module.exports = { createReviewStore, REVIEW_MAX_AGE_MS };
})(typeof globalThis !== 'undefined' ? globalThis : this);
