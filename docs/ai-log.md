# AI log

Every time you give an AI tool a significant prompt, add an entry. Three lines each.
"Nothing was wrong" is allowed, but it is rarely true. Your instructor will read this.

## Build 2

### Prompt 1: Build 2 prompt (docs/build-2.md)
- **What I asked:** Implement custom stable `mergeSort` in `src/domain/sorting.js`, pure search/filter/sort functions in `src/domain/eventSearch.js`, `publishEvent` and `listEventSummaries` in `src/domain/inventory.js`, and `node:test` coverage for S02, S03, S05, and S06.
- **What came back:** `src/domain/sorting.js`, `src/domain/eventSearch.js`, `publishEvent`/`listEventSummaries` in `src/domain/inventory.js`, and tests in `test/sorting.test.js` and `test/eventSearch.test.js`.
- **What was wrong (or "nothing"):** S04 in `docs/build-2.md` still had a placeholder for its three acceptance criteria, and `unpublishEvent` was missing from `src/domain/inventory.js` and `test/inventory.test.js`.

### Prompt 2: Complete S04 (publish and unpublish)
- **What I asked:** Add S04's three Given/When/Then acceptance criteria to `docs/build-2.md`, add `unpublishEvent` to `src/domain/inventory.js`, and add S04 tests to `test/inventory.test.js`.
- **What came back:** Updated `docs/build-2.md`, `unpublishEvent(store, eventId)` in `src/domain/inventory.js`, and S04 publish/unpublish tests in `test/inventory.test.js` (195/195 tests passing).
- **What was wrong (or "nothing"):** Nothing — verified `publishEvent` rejects events with no tiers (`INVALID_STATE`), `unpublishEvent` hides published events from `listEventSummaries`, and missing event ids throw `NOT_FOUND`.

## Build 3

### Prompt 1: Build 3 prompt (docs/build-3.md)
- **What I asked:** Add the architecture diagrams, booking state machine, Node HTTP router/server, configuration, startup script, and tests.
- **What came back:** A layered architecture document, explicit booking transitions, static-file HTTP server, `/health` route, startup configuration, and `node:test` coverage.
- **What was wrong (or "nothing"):** The first server draft relied on an implicit response/request property for HEAD handling and had redundant error-status logic; both were simplified. Added a regression test proving static requests cannot escape `public/`.

## Build 4

### Prompt 1: Build 4 prompt (docs/build-4.md)
- **What I asked:** The Build 4 prompt: an in-memory repository, event and booking services, a mock payment gateway, the API routes, `docs/api-examples.md` and API tests that start the real server.
- **What came back:** `src/repositories/memory.js`, `src/services/eventService.js`, `src/services/bookingService.js`, `src/lib/mockPaymentGateway.js`, `src/http/routes.js`, wiring in `src/server.js`, an error-code-to-status map in `src/http/app.js`, `docs/api-examples.md` and `test/api.test.js`.
- **What was wrong (or "nothing"):** In the Build 3 code, every DomainError came back as 400, so `SOLD_OUT` and `NOT_FOUND` would have had the wrong status; added one code-to-status map in `app.js`. The validation helpers lived privately inside `inventory.js`, so reusing them meant moving them to `src/domain/validation.js` rather than copying. Known gap left on purpose: two bookings at the same moment can both take the last seat (Build 5). *(My own review: add what you find when you read the code.)*
- **Rules I was unsure about:** whether `venue` is required (kept optional, as in Build 2); whether a stranger paying someone else's booking should get 403 or 404 (chose 403 `FORBIDDEN`); added `unpublish`, `GET /api/events/:id` and `GET /api/bookings/:reference`, which the prompt did not list but S04 and the curl examples need.

## Build 5

### Prompt 1: move to SQLite and reproduce the problem (docs/build-5.md)
- **What I asked:** `src/db/schema.sql` and `src/db/connection.js` on `node:sqlite`, a SQLite repository with the same methods as `memory.js`, `scripts/seed.js`, and `scripts/oversell-demo.js` firing 50 bookings at the last seat with `Promise.all`.
- **What came back:** The schema (users, events, ticket_tiers, bookings with PRIMARY KEY, FOREIGN KEY, UNIQUE and CHECK, including `CHECK (sold >= 0 AND sold <= capacity)`), `src/repositories/sqlite.js` with prepared `?` statements, the seed and oversell scripts, and `seed`/`oversell` in `package.json`.
- **What was wrong (or "nothing"):** The CHECK on `sold` did **not** catch the bug: every racing request saved `sold = 9 + 1 = 10`, so the column looked right while 50 bookings existed for 1 seat (a lost update). The demo had to count rows in `bookings`, not just read `sold`. SQLite also ignores FOREIGN KEY unless `PRAGMA foreign_keys = ON` is set on every connection. There is no signup yet, so bookings would fail their FOREIGN KEY on `users`; the repository inserts a bare user row the first time an id is seen (`INSERT OR IGNORE`).
- **Rules I was unsure about:** whether `users` should exist before Build 7 (kept it, with name, email and role empty for now).

### Prompt 2: fix it
- **What I asked:** Reserve seats with one atomic UPDATE and use the changed-row count; add `test/oversell.test.js`; show the demo before and after.
- **What came back:** `reserveSeats` and `releaseSeats` in both repositories, `bookingService.book` using `reserveSeats` instead of read-check-write, `cancel` using `releaseSeats`, and the oversell test. Demo before: 50 succeeded, 59 bookings for 10 seats. After: 1 succeeded, 49 `SOLD_OUT`, 10 bookings for 10 seats.
- **Why a lock variable or a second check does not work:** A second check reads the same stale number, because every request can read before any of them writes; checking twice only makes the gap smaller, not gone. A lock variable lives in one Node process, so a second server process (or a script writing to the same database) never sees it, and a forgotten unlock after an error blocks every later booking.
- **What was wrong (or "nothing"):** If saving the booking failed after the seat was taken, the seat stayed taken forever; added a `releaseSeats` in a `catch`. I checked that the test fails without the fix by putting the Build 4 lines back: all 4 oversell tests failed, then passed again with the fix. Known gap for Build 8: two cancel requests at the same moment could both pass the status check (refunds must release seats exactly once).

## Build 6

### Prompt 1: Build 6 prompt (docs/build-6.md)
- **What I asked:** Build the plain HTML/CSS/JS frontend on mock data: `public/index.html`, `public/event.html`, `public/js/ui.js`, `public/js/mockData.js`, `public/js/api.js`, `public/js/pages/home.js`, `public/js/pages/event.js`, and `public/css/styles.css`.
- **What came back:** A complete static-data frontend with `el()` DOM helpers (`textContent` only), `formatMoney()` (`250000 -> ₦2,500`), sold-out tier badges/disabled controls, quantity bounds (`1..min(10, seatsLeft)`), checkout hold countdown, and mock payment decline/retry handling.
- **What was wrong (or "nothing"):** Links in `public/js/pages/home.js` and `public/js/pages/event.js` pointed to `/event?id=...` without `.html`, which works on `src/server.js` but fails with `Cannot GET /event` on standard static servers; updated both to `/event.html?id=...`.

## Build 7

### Prompt 1: Build 7 prompt (docs/build-7.md)
- **What I asked:** Connect `public/` to the real Build 7 API (`src/lib/password.js`, `src/lib/token.js`, `src/services/authService.js`, `src/http/guards.js`) with `public/js/session.js`, a `fetch`-based `public/js/api.js`, `login.html`, `tickets.html`, and `organizer.html`.
- **What came back:** Added `public/js/session.js`, replaced mock data in `public/js/api.js` with `fetch` + `Authorization: Bearer <token>`, added `login.html`, `tickets.html`, `organizer.html` and their page scripts, and updated `index.html`, `event.html`, `home.js`, `event.js`, and `styles.css`.
- **What was wrong (or "nothing"):** `home.js` originally expected `event.tiers` (from mock data) instead of `minPriceCents` and `seatsLeft` returned by `GET /api/events`, and `event.js` expected `booking.holdUntil` which `POST /api/bookings` does not return; updated both to match the real API shapes and added a clearer empty-state message in `home.js` when no filters are active.

## Build 8

### Prompt 1: Build 8 prompt (docs/build-8.md)
- **What I asked:** Implement `src/lib/clock.js`, `src/domain/refundPolicy.js`, `mockPaymentGateway.refund()`, CAS-safe booking cancellation/refunds, `seatService.js`, `waitlistService.js`, `src/jobs/maintenance.js`, HTTP routes/OpenAPI, frontend waitlist/refund-preview UI, and unit/integration tests for S09–S12.
- **What came back:** Added the controllable clock, refund policy (`100%` >= 7d, `50%` >= 2d, `0%` < 2d, `EVENT_STARTED`), `waitlist_entries` table and repository CAS methods, `seatService`, `waitlistService`, `maintenance.js`, API routes + OpenAPI, UI updates in `event.js` and `tickets.js`, and tests in `refundPolicy.test.js`, `waitlist.test.js`, and `maintenance.test.js`.
- **What was wrong (or "nothing"):** An existing Build 4 test in `test/api.test.js` expected cancelling a paid booking to fail with `409 INVALID_STATE` ("for now"), and failed with `200` once paid refunds were enabled; updated it to verify paid cancellation + double-cancel rejection (`409 INVALID_TRANSITION`). Also noted `test/api.test.js` uses a fixed `2026-12-05` event date, so the refund status depends on the current date (`refunded` vs `cancelled` at 0%). All 204/204 tests pass.

## Build 9

### Prompt 1: Build 9 prompt (docs/build-9.md)
- **What I asked:** Implement HMAC-signed QR ticket tokens (`src/lib/ticketToken.js` with separate `TICKET_SECRET`), `public/js/qr.js`, QR display on `tickets.html`, atomic `checkinService.js` + `POST /api/checkin` + `public/checkin.html`, `securityHeaders.js`, `rateLimit.js`, `.github/workflows/ci.yml`, `docs/security-checklist.md`, `.env.example`, and tests.
- **What came back:** Added signed `{ ref, iat }` ticket tokens, SVG QR rendering in `tickets.js`, atomic CAS check-in (`WHERE reference = ? AND status = 'paid'`), CSP/security headers, per-IP rate limiting on login and check-in, GitHub Actions CI, security docs, and `checkin.test.js` + `security.test.js` (211/211 tests passing).
- **What was wrong (or "nothing"):** `public/js/session.js` still had relative `./tickets.html` and `./organizer.html` paths that broke the `staff` nav edit until aligned to `/tickets.html`, `/organizer.html`, and `/checkin.html`; also updated `login.js` so `staff` accounts redirect to `/checkin.html`.

