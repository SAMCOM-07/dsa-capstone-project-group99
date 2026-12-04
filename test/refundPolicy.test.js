import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { calculateRefund } from '../src/domain/refundPolicy.js';
import { DomainError } from '../src/domain/errors.js';
import { createClock } from '../src/lib/clock.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createEventService } from '../src/services/eventService.js';
import { createBookingService } from '../src/services/bookingService.js';

const throwsCode = async (promiseOrFn, code) => {
  await assert.rejects(
    typeof promiseOrFn === 'function' ? promiseOrFn : () => promiseOrFn,
    (err) => err instanceof DomainError && err.code === code,
  );
};

describe('refundPolicy (S09)', () => {
  const startsAt = '2026-12-10T12:00:00.000Z';
  const startMs = new Date(startsAt).getTime();
  const HOUR = 60 * 60 * 1000;
  const DAY = 24 * HOUR;

  it('gives 100% at exactly 7 days before start', () => {
    const res = calculateRefund({ amountCents: 5000, startsAt, now: new Date(startMs - 7 * DAY) });
    assert.deepEqual(res, { refundCents: 5000, percent: 100 });
  });

  it('gives 50% at 6 days 23 hours before start', () => {
    const res = calculateRefund({ amountCents: 5000, startsAt, now: new Date(startMs - (6 * DAY + 23 * HOUR)) });
    assert.deepEqual(res, { refundCents: 2500, percent: 50 });
  });

  it('gives 50% at exactly 2 days before start and floors odd cents', () => {
    const res = calculateRefund({ amountCents: 5001, startsAt, now: new Date(startMs - 2 * DAY) });
    assert.deepEqual(res, { refundCents: 2500, percent: 50 });
  });

  it('gives 0% at 1 day 23 hours before start', () => {
    const res = calculateRefund({ amountCents: 5000, startsAt, now: new Date(startMs - (1 * DAY + 23 * HOUR)) });
    assert.deepEqual(res, { refundCents: 0, percent: 0 });
  });

  it('rejects with EVENT_STARTED when the event has started', () => {
    assert.throws(
      () => calculateRefund({ amountCents: 5000, startsAt, now: new Date(startMs) }),
      (err) => err instanceof DomainError && err.code === 'EVENT_STARTED',
    );
  });

  it('cancels paid bookings with policy refunds, releases seats once, and rejects double cancel', async () => {
    const clock = createClock('2026-12-01T12:00:00.000Z');
    const repository = createMemoryRepository();
    const paymentGateway = createMockPaymentGateway();
    const eventService = createEventService({ repository });
    const bookingService = createBookingService({ repository, paymentGateway, now: clock });

    const event = await eventService.createEvent('org-1', {
      title: 'Concert',
      city: 'Lagos',
      startsAt: '2026-12-11T12:00:00.000Z', // 10 days away
    });
    const tier = await eventService.addTier('org-1', event.id, { name: 'VIP', priceCents: 10000, capacity: 2 });
    await eventService.publishEvent('org-1', event.id);

    const b1 = await bookingService.book('att-1', { tierId: tier.id, quantity: 1 });
    await bookingService.pay('att-1', b1.reference, { paymentToken: 'tok_success' });

    const refunded = await bookingService.cancel('att-1', b1.reference);
    assert.equal(refunded.status, 'refunded');
    assert.equal(refunded.refundCents, 10000);
    assert.equal(paymentGateway.refundCount, 1);
    assert.equal((await repository.findTier(tier.id)).sold, 0);

    // Cancelling twice must fail and not release seats or refund again
    await throwsCode(bookingService.cancel('att-1', b1.reference), 'INVALID_TRANSITION');
    assert.equal(paymentGateway.refundCount, 1);
    assert.equal((await repository.findTier(tier.id)).sold, 0);

    // 1 day away -> 0% refund, status cancelled, seats released
    const b2 = await bookingService.book('att-2', { tierId: tier.id, quantity: 1 });
    await bookingService.pay('att-2', b2.reference, { paymentToken: 'tok_success' });
    clock.set('2026-12-10T12:00:00.000Z'); // 1 day away
    const zeroRefund = await bookingService.cancel('att-2', b2.reference);
    assert.equal(zeroRefund.status, 'cancelled');
    assert.equal(zeroRefund.refundCents, 0);
    assert.equal(paymentGateway.refundCount, 1);
    assert.equal((await repository.findTier(tier.id)).sold, 0);
  });
});
