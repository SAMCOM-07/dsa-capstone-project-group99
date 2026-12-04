import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createTicketingServer } from '../src/server.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { signTicketToken, verifyTicketToken } from '../src/lib/ticketToken.js';

const AUTH_SECRET = 'test-auth-secret-long-enough';
const TICKET_SECRET = 'test-ticket-secret-different';

describe('QR check-in (S14, S15)', () => {
  let server;
  let baseUrl;
  let repository;

  async function api(method, path, { token, body } = {}) {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  }

  beforeEach(async () => {
    repository = createSqliteRepository();
    server = createTicketingServer({ repository, authSecret: AUTH_SECRET, ticketSecret: TICKET_SECRET });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
    repository.close();
  });

  async function setupPaidTicket() {
    const org = (await api('POST', '/api/auth/signup', {
      body: { name: 'Org', email: 'org@example.com', password: 'password123', role: 'organizer' },
    })).body;
    const att = (await api('POST', '/api/auth/signup', {
      body: { name: 'Att', email: 'att@example.com', password: 'password123', role: 'attendee' },
    })).body;
    const staff = (await api('POST', '/api/auth/signup', {
      body: { name: 'Staff', email: 'staff@example.com', password: 'password123', role: 'staff' },
    })).body;

    const event = (await api('POST', '/api/events', {
      token: org.token,
      body: { title: 'Demo Conf', city: 'Lagos', startsAt: '2026-12-20T18:00:00.000Z' },
    })).body;
    const tier = (await api('POST', `/api/events/${event.id}/tiers`, {
      token: org.token,
      body: { name: 'General', priceCents: 5000, capacity: 10 },
    })).body;
    await api('POST', `/api/events/${event.id}/publish`, { token: org.token });

    const booking = (await api('POST', '/api/bookings', {
      token: att.token,
      body: { tierId: tier.id, quantity: 2 },
    })).body;
    const paid = (await api('POST', `/api/bookings/${booking.reference}/pay`, {
      token: att.token,
      body: { paymentToken: 'tok_success' },
    })).body;

    return { org, att, staff, event, paid };
  }

  it('signs only reference and iat (no personal data)', () => {
    const token = signTicketToken({ reference: 'ABC12345', iat: 1700000000 }, TICKET_SECRET);
    const decoded = JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString('utf8'));
    assert.deepEqual(Object.keys(decoded).sort(), ['iat', 'ref']);
    assert.deepEqual(verifyTicketToken(token, TICKET_SECRET), { reference: 'ABC12345', iat: 1700000000 });
  });

  it('admits a paid ticket, rejects duplicate scan with timestamp, and enforces staff role', async () => {
    const { att, staff, event, paid } = await setupPaidTicket();
    assert.ok(paid.qrToken);

    // Attendee cannot scan
    const forbidden = await api('POST', '/api/checkin', {
      token: att.token,
      body: { token: paid.qrToken },
    });
    assert.equal(forbidden.status, 403);
    assert.equal(forbidden.body.error.code, 'FORBIDDEN');

    // Wrong event is rejected
    const wrongEvent = await api('POST', '/api/checkin', {
      token: staff.token,
      body: { token: paid.qrToken, eventId: 'other-event' },
    });
    assert.equal(wrongEvent.status, 409);
    assert.equal(wrongEvent.body.error.code, 'WRONG_EVENT');

    // Valid staff scan succeeds
    const ok = await api('POST', '/api/checkin', {
      token: staff.token,
      body: { token: paid.qrToken, eventId: event.id },
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.status, 'checked_in');
    assert.ok(ok.body.checkedInAt);

    // Duplicate scan is rejected and shows first check-in time
    const dup = await api('POST', '/api/checkin', {
      token: staff.token,
      body: { token: paid.qrToken },
    });
    assert.equal(dup.status, 409);
    assert.equal(dup.body.error.code, 'ALREADY_CHECKED_IN');
    assert.ok(dup.body.error.message.includes(ok.body.checkedInAt));
  });

  it('rejects a forged or edited ticket token', async () => {
    const { staff, paid } = await setupPaidTicket();
    const tampered = `${paid.qrToken.slice(0, -1)}${paid.qrToken.endsWith('a') ? 'b' : 'a'}`;

    const res = await api('POST', '/api/checkin', {
      token: staff.token,
      body: { token: tampered },
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'INVALID_TICKET');
  });

  it('rejects a cancelled/refunded booking code', async () => {
    const { att, staff, paid } = await setupPaidTicket();
    await api('POST', `/api/bookings/${paid.reference}/cancel`, { token: att.token });

    const res = await api('POST', '/api/checkin', {
      token: staff.token,
      body: { token: paid.qrToken },
    });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'INVALID_TRANSITION');
  });

  it('admits exactly one when two staff scan the same ticket simultaneously', async () => {
    const { staff, paid } = await setupPaidTicket();
    const [r1, r2] = await Promise.all([
      api('POST', '/api/checkin', { token: staff.token, body: { token: paid.qrToken } }),
      api('POST', '/api/checkin', { token: staff.token, body: { token: paid.qrToken } }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    assert.deepEqual(statuses, [200, 409]);
  });
});
