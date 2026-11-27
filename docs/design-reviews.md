# Steam Library Checker v1.2 — review scores (design)

## Why
While deciding what to buy from a sale video, Dave wants Steam's review verdict next to the price.

## What
- For games that get a price (⚠️ not owned, 💙 wishlisted; apps only), append `👍 95%` after the price,
  coloured like Steam: positive blue, mixed orange, negative red. Hover: `Very Positive · 95% of 19,413 reviews`
  plus the row's own label (e.g. "All Reviews" / "English Reviews").
- No review score on owned games (Dave's call), unknown, bundles or packages.
- Source: the game's store page, fetched with Dave's Steam session so it matches what Steam shows him
  (his review-language preference applies). Read the `itemprop="aggregateRating"` summary row:
  label, `game_review_summary <tone>` text, and `NN% of the N,NNN user reviews` from the tooltip.
- Too few reviews / no reviews / age-gated or unexpected page → no score (never guess).
- Cached 7 days per game (`review:<id>`), failures not cached; at most 2 page fetches at once;
  scores appear after prices; old entries evicted on worker start.

## Approaches
- **Store page (chosen):** exact Steam figure and wording; ~250 KB per game, once a week.
- Review-history data (`appreviewhistogram`): 12 KB, but its totals don't match Steam's displayed figure
  (e.g. 94% of 34,551 vs 95% of 19,413) and has no verdict wording. Rejected.
- `appreviews` JSON: redirected to the store home page for Dave and for us. Unavailable.
