# Restaurant Management

Private pilot for Beans & Barrels. Built to test POS, kitchen tickets, stock/recipes, purchases, expenses, reports, and multi-outlet staff permissions.

## Current status

- HTML/CSS/JS interface and Cloudflare Worker API.
- D1 schema and migrations; branch data uses version-checked writes and polls approximately every three seconds.
- Owner, manager, waiter, kitchen and cashier views; staff identity is provided by **private ChatGPT Sites authentication**. Individual employee access and branch roles are enforced on the server.
- QR table menu is a private owner-led pilot. Payment recording is manual; it does not transfer money. Receipts are demo receipts, not approved tax invoices.
- Staff device tests, public customer ordering, payment integration, offline mode, printer hardware testing, and production readiness remain pending.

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

## Remaining Phase 1 backlog

- Live testing for pending edits, additional KOTs and manager cancellation.
- Merge/transfer tables, split individual invoices and discounts.
- Cashier shift opening/closing and reconciliation.
- Printer/hardware tests, backups, recovery, offline resilience.
- Test actual staff sign-in and multiple devices during a controlled restaurant pilot.

All rights reserved. Commercial distribution is not authorized by this source repository alone.
