# Security Checklist

- **Passwords:** Hashed with `crypto.scrypt` using a random per-user salt and verified with `crypto.timingSafeEqual` (`src/lib/password.js`). Passwords are never stored in plaintext, logged, or returned in responses.
- **Auth tokens:** Signed with HMAC-SHA256 (`HS256`) and verified in constant time (`src/lib/token.js`). Tokens with `alg !== 'HS256'` or expired `exp` claims are rejected.
- **QR ticket tokens:** Signed with HMAC-SHA256 using a separate `TICKET_SECRET` (`src/lib/ticketToken.js`) and contain only `{ ref, iat }` (no personal data).
- **Authorization:** Role checks (`attendee`, `organizer`, `staff`) and resource ownership checks are enforced on the server (`src/http/guards.js`, services).
- **SQL injection:** All SQLite queries use prepared `?` placeholders (`src/repositories/sqlite.js`), never string concatenation.
- **Concurrency:** Seat reservations (`reserveSeats`) and check-in (`transitionBookingStatus`) use single atomic `UPDATE` statements.
- **HTTP security headers:** Every response sets `Content-Security-Policy` (no inline scripts), `X-Content-Type-Options: nosniff`, and `Referrer-Policy: no-referrer` (`src/http/securityHeaders.js`).
- **Rate limiting:** Login and check-in endpoints are rate-limited per IP (`src/lib/rateLimit.js`).
- **DOM XSS:** Frontend rendering uses `textContent` and DOM APIs, never `innerHTML` for untrusted data (`public/js/ui.js`).
- **Secrets:** No secrets in Git; `.env` is ignored and `.env.example` lists required variables without real values.
