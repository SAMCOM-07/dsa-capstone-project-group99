import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DomainError } from '../src/domain/errors.js';
import { createClock } from '../src/lib/clock.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createEventService } from '../src/services/eventService.js';
import { createWaitlistService } from '../src/services/waitlistService.js';
import { createSeatService } from '../src/services/seatService.js';
import { createBookingService } from '../src/services/bookingService.js';

const throwsCode = async (promise, code) => {
  await assert.rejects(() => promise, (err) => err instanceof DomainError && err.code === code);
};

describe('waitlist & timed offers (S11, S12)', () => {
  it('rejects NOT_SOLD_OUT when seats remain and ALREADY_ON_WAITLIST on duplicate join', async () => {
    const clock = createClock('2026-12-01T10:00:00.000Z');
    const repository = createSqliteRepository();
    const eventService = createEventService({ repository });
    const waitlistService = createWaitlistService({ repository, now: clock });
    const bookingService = createBookingService({ repository, paymentGateway: createMockPaymentGateway(), now: clock });

    const event = await eventService.createEvent('org-1', {
      title: 'Tech Night',
      city: 'Lagos',
      startsAt: '2026-12-20T18:00:00.000Z',
    });
    const tier = await eventService.addTier('org-1', event.id, { name: 'General', priceCents: 2000, capacity: 1 });
    await eventService.publishEvent('org-1', event.id);

    await throwsCode(waitlistService.join('att-1', { tierId: tier.id, quantity: 1 }), 'NOT_SOLD_OUT');

    await bookingService.book('buyer-1', { tierId: tier.id, quantity: 1 });
    await waitlistService.join('att-1', { tierId: tier.id, quantity: 1 });
    await throwsCode(waitlistService.join('att-1', { tierId: tier.id, quantity: 1 }), 'ALREADY_ON_WAITLIST');

    repository.close();
  });

  it('offers in FIFO order A -> B -> C, holds the seat, passes on expiry, and rejects OFFER_EXPIRED', async () => {
    const clock = createClock('2026-12-01T10:00:00.000Z');
    const repository = createSqliteRepository();
    const eventService = createEventService({ repository });
    const waitlistService = createWaitlistService({ repository, now: clock, offerHoldMs: 5 * 60 * 1000 });
    const seatService = createSeatService({
      repository,
      onSeatsFreed: (tierId) => waitlistService.offerNext(tierId),
    });
    const bookingService = createBookingService({
      repository,
      paymentGateway: createMockPaymentGateway(),
      seatService,
      now: clock,
    });

    const event = await eventService.createEvent('org-1', {
      title: 'Jazz',
      city: 'Abuja',
      startsAt: '2026-12-20T18:00:00.000Z',
    });
    const tier = await eventService.addTier('org-1', event.id, { name: 'Standard', priceCents: 3000, capacity: 1 });
    await eventService.publishEvent('org-1', event.id);

    const initialBooking = await bookingService.book('buyer-1', { tierId: tier.id, quantity: 1 });

    const entryA = await waitlistService.join('user-a', { tierId: tier.id, quantity: 1 });
    clock.advance(1000);
    const entryB = await waitlistService.join('user-b', { tierId: tier.id, quantity: 1 });
    clock.advance(1000);
    const entryC = await waitlistService.join('user-c', { tierId: tier.id, quantity: 1 });

    // Buyer cancels -> seat is freed and offered to A (and held so sold stays 1)
    await bookingService.cancel('buyer-1', initialBooking.reference);

    const aState = await repository.findWaitlistEntry(entryA.id);
    const bState = await repository.findWaitlistEntry(entryB.id);
    const cState = await repository.findWaitlistEntry(entryC.id);
    assert.equal(aState.status, 'offered');
    assert.equal(bState.status, 'waiting');
    assert.equal(cState.status, 'waiting');
    assert.equal((await repository.findTier(tier.id)).sold, 1);

    // Advance past 5-minute offer window -> offer passes to B, and A gets OFFER_EXPIRED
    clock.advance(6 * 60 * 1000);
    await throwsCode(waitlistService.acceptOffer('user-a', entryA.id), 'OFFER_EXPIRED');

    assert.equal((await repository.findWaitlistEntry(entryA.id)).status, 'expired');
    assert.equal((await repository.findWaitlistEntry(entryB.id)).status, 'offered');
    assert.equal((await repository.findWaitlistEntry(entryC.id)).status, 'waiting');

    // B accepts in time and receives a pending booking
    const accepted = await waitlistService.acceptOffer('user-b', entryB.id);
    assert.equal(accepted.entry.status, 'accepted');
    assert.equal(accepted.booking.status, 'pending');

    repository.close();
  });
});
