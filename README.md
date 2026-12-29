# Restaurant Management

Private pilot for Beans & Barrels. Built to test POS, kitchen tickets, stock/recipes, purchases, expenses, reports, and multi-outlet staff permissions.

## Current status

- HTML/CSS/JS interface and Cloudflare Worker API.
- D1 schema and migrations; branch data uses version-checked writes and polls approximately every three seconds.
- Owner, manager, waiter, kitchen and cashier views; staff identity is provided by **private ChatGPT Sites authentication**. Individual employee access and branch roles are enforced on the server.
- QR table menu supports invited signed-in guests using a separate scoped API and staff review queue. Payment recording is manual; it does not transfer money. Receipts are demo receipts, not approved tax invoices.
- Staff device tests, unauthenticated/public customer ordering, payment integration, offline mode, printer hardware testing, and production readiness remain pending.

## Repository layout

- `web/index.html` — application UI and sample menu.
- `worker/api.mjs` — API with branch/role authorization and ordering logic.
- `drizzle/` — ordered SQL migrations.
- `scripts/` — configurable QR generator and worker build.
- `tests/roles.mjs` — automated SQLite-based permission and workflow tests.

## Build and test

Node.js 24+ and Python 3 are required. Run `npm test` for the role tests.
Install the QR generator dependencies using `python3 -m pip install -r requirements.txt`.
Set the environment variables in `.env.example` to match your private Site. For the owner hash, calculate SHA-256 of the owner's sign-in email after trimming and converting it to lowercase. Do not commit the actual email, hash, project identity, generated QR codes, or deployment artifacts. Run `npm run build`.

The build creates `dist/server/index.js`, `dist/.openai/hosting.json`, and the migration files. This code expects the trusted identity headers injected by the private ChatGPT Sites hosting layer. **Do not deploy the Worker directly on a public internet endpoint trusting client-supplied identity headers.** A standalone deployment must implement independent authentication, verified sessions, authorization, and proper production deployment configuration first.

GitHub is for version control; commits here do not automatically deploy the existing private Site. The current pilot deployment and live database remain separate. No live data, credentials, owner hash, cloud project ID, or generated deployment assets are stored in this source export.

## Phase 1 development (0.5.0)

- Existing unpaid table bill: append new items as a separate kitchen ticket, preserving prior preparation status.
- Edit quantities before any preparation or payment; revisions supersede the earlier pending ticket.
- Owner or manager cancellation requires a reason; pending inventory is restored, prepared ingredients are retained as estimated wastage. Changes are locked after payment starts.
- Split payments by amount and payment method; receipts are generated only after full settlement. Reports count each actual recorded payment. Separate per-person invoices are not yet implemented.

## Phase 2 development (0.6.0)

- Transfer an unpaid dine-in order to a free table; server rejects occupied destinations.
- Owner/manager can merge two unpaid, undiscounted bills. All kitchen ticket states and item/stock costs are preserved, with source order cross-references; no stock is deducted again.
- Manager-controlled fixed or percentage discounts with a reason and an audit entry. Discounts must be less than subtotal; remove before editing or adding items. Payment locks further changes.
- Cashiers must open a shift (opening float) before recording payments. Close with physically counted cash; expected cash equals opening float plus assigned cash payments. Digital payments are reported separately, and variance is counted minus expected. Managers/owners may record unassigned payments, which appear in a separate section. No cash payouts/refunds yet.
- Data remains backward-compatible with previous snapshots; no SQL schema migration is required.

## Phase 3 development (0.7.0)

- Owner/manager-only stock counts and adjustments record quantities, reasons, staff and estimated cost variance.
- Optional expiry dates per batch, earliest-expiry-first recipe usage, expiry-aware cancellation restoration and expired-stock blocking. Opening legacy stock is explicitly unknown expiry; it must be physically verified.
- Supplier contacts, one-ingredient purchase orders, partial delivery receipts, cancellation of undelivered remainder, weighted-average costing and partial/manual supplier payment recording. No money is sent by this application.
- Owner-only outlet transfer atomically updates both branch snapshots with revision checks, batch expiry and matched transfer logs. A destination ingredient is matched by name and unit or created if absent.
- Reports include recorded stock wastage and physical count losses; count gains do not inflate estimated surplus. No SQL migration is required.
- Snapshot-based pilot storage and existing privileged full-state editing remain limitations; production requires a normalized transaction ledger, audited access controls, backups and deployment verification. The build/test suite validates SQLite behavior; production D1 and physical workflows have not been tested.

## Phase 4 development (0.8.0)

- Table QR links open an invited guest menu with availability indicators and server-validated prices. Guests only see their own request history; the API uses the trusted hosting identity, never a client-provided customer ID.
- Staff confirm or decline pending requests. Acceptance creates an order or appends a distinct KOT to the current table bill using existing stock/price/payment safeguards. A copied QR is not proof of physical presence; staff must verify the table before confirmation. Pending requests do not reserve stock.
- Guest-scoped status tracking, waiter and preferred payment-method bill requests, duplicate protection and staff handling indicators. Payment recording and settlement remain with restaurant staff.
- Reservation requests use Nepal local time and staff confirmation; a 90-minute overlap check prevents double booking the same table. Capacity and operating hours must be checked manually.
- Private ratings/comments after service; owner/manager can see feedback summaries. Settled visits count distinct paid bills with a served guest ticket, not spend or redeemable points. Customer photos, rewards/redemption, direct payment, public access, and on-site customer trials are deferred.
- No SQL migration needed; existing branch snapshots remain compatible. Local SQLite integration tests cover guest isolation and request workflows, but hosted identity, real devices, D1, and live operations need pilot verification.

## Remaining pilot backlog

- Live testing for pending edits, additional KOTs and manager cancellation.
- Test table transfer/merge, discounts and cashier shifts on real devices; separate per-guest invoices.
- Refunds, cash drawer payouts and manager override for abandoned shifts.
- Printer/hardware tests, backups, recovery, offline resilience.
- Test actual staff sign-in and multiple devices during a controlled restaurant pilot.

All rights reserved. Commercial distribution is not authorized by this source repository alone.
