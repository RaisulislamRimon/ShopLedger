# ShopLedger

## Stack
- Node.js application using Express 4 and body-parser for JSON requests.
- Browser UI is static HTML, CSS, and JavaScript served from `public/`.
- App data is stored in `data/db.json` through `lib/store.js`.

## Module map
- `routes/customers.js` — lists customers and settlements; records Khata settlements.
- `routes/orders.js` — lists, fetches, places, and cancels orders.
- `routes/products.js` — lists products and active coupons.
- `routes/reports.js` — dashboard, GST reconciliation, pricing preview, and admin export endpoints.
- `lib/coupons.js` — normalizes, validates, calculates, and lists coupons.
- `lib/dates.js` — formats today’s date, normalizes date keys, and derives fiscal years.
- `lib/inventory.js` — finds products, checks/deducts/releases stock, and summarizes inventory.
- `lib/invoice.js` — computes invoice figures and renders printable invoice HTML.
- `lib/ledger.js` — finds customers, computes balances, charges/reverses Khata orders, and records settlements.
- `lib/orders.js` — adds, fetches, cancels, and filters orders.
- `lib/pricing.js` — computes subtotals, discounts, GST totals, and line breakdowns.
- `lib/reports.js` — builds dashboard summaries and compares invoice figures to stored orders.
- `lib/store.js` — reads and writes `data/db.json` and appends audit entries.
- `lib/tax.js` — resolves item GST rates/slabs and splits tax into CGST and SGST.

## Commands
- Start the app: `node server.js` (or `npm start`).
- Run tests: `node --test` (the `npm test` script is a placeholder that exits with an error).

## Rules
1. Write characterization tests before changing behaviour.
2. Change only the module(s) the ticket is about.
3. Tests never read or write `data/db.json`; they use in-memory data.
4. Add no dependencies.
5. Make the smallest fix that works.

## Current ticket
- Invoice total and GST breakdown do not match what the customer was billed.
- Allowed files: `lib/invoice.js` (`lib/tax.js` only if truly needed).
