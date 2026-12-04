# Flip alerts and resale arbitrage
Find underpriced products or local listings to resell, verify real eBay sold comps and net profit after all fees, and set up automated background price/sniping alerts so the user gets notified when a target margin appears.
When: flip, flipping, flip alert, resell, reselling, resale, arbitrage, underpriced, clearance flip, buy and resell, profit margin, sold comps, craigslist, buy it now, snipe, watch product price, price drop alert

1. Clarify the item and rules (from the request or memory): exact brand/model/edition/condition (`new`, `open_box`, `used`, `refurbished`), target selling platform (`ebay`, `mercari`, `poshmark`, `facebook_shipped`, `stockx`, or `local`), local sales tax rate if buying retail, shipping/packing costs, local Craigslist city if sniping locally, and minimum net profit or ROI threshold.
2. Verify real resale value (sold comps) FIRST using `deal_search` with `kind: "comps"` (`query`, optional `condition`):
   - Reads live eBay Sold/Completed listings, strips broken/parts/accessories/bundles/outliers, and returns the conservative 25th-percentile comp, median sold total, average shipping, and sell-through pace (`Fast` / `Steady` / `Slow`).
   - Use the **conservative P25 comp** (not the highest outlier) as `sell_price` unless the user specifies otherwise.
3. Scan live buy prices on real pages — never guess or use old snippets:
   - For Craigslist and/or eBay Newly-Listed Buy-It-Now flips, run `deal_search` with `kind: "listing"` (`query`, `source`: `craigslist` | `ebay_bin` | `both`, `city`, optional `max_price` and `condition`).
   - For major retail stores (Walmart, Target, Best Buy, Amazon, Costco, Home Depot, Lowe's), run `deal_search` with `kind: "product"`.
   - Never bypass CAPTCHAs or sign-in walls; if a site blocks the browser, state that clearly and skip it.
4. Compute exact net profit, ROI, and max buy price with `money` (`action: "flip"`) — never do fee math in your head:
   - Pass `buy_price`, `sell_price` (from P25/median comp), `platform` (or custom `fee_percent` + `fixed_fee`), `buy_tax_percent`, `buy_shipping`, `sell_shipping`, and `min_profit`.
   - Report the exact breakdown: total buy cost, platform fee, shipping, net payout, net profit, ROI %, sell-through pace, and PASS/SKIP against the user's target.
5. Set up ongoing background Snipe / Flip Alerts when the user asks to monitor an item (ask before creating a new watch or schedule if they didn't ask to monitor it):
   - For local/secondary sniping (Craigslist / eBay Newly-Listed BIN): call `watch_price` with `action: "add"`, `kind: "listing"`, `query`, `source`, `city`, `every_hours` (default `0.5`, down to `0.25` = every 15 min), and either `below` or `resale_price` + `min_profit` + `platform`. Only **new** qualifying listings trigger a push alert (existing listings are baselined so you aren't spammed).
   - For retail store monitoring: call `watch_price` with `action: "add"`, `kind: "product"`, `query`, optional `stores`, `every_hours`, and `below` or flip parameters.
6. Never buy, bid, reserve, or check out automatically. Always give the direct listing link, exact numbers, and any condition or variant caveats so the user makes the final purchase decision.
