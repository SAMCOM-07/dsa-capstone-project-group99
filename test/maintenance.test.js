import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DomainError } from '../src/domain/errors.js';
import { createClock } from '../src/lib/clock.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createEventService } from '../src/services/eventService.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createWaitlistService } from '../src/services/waitlistService.js';
import { createSeatService } from '../src/services/seatService.js';
import { runMaintenance } from '../src/jobs/maintenance.js';

describe('maintenance & unpaid hold expiry (S10)', () => {
  it('expires unpaid holds, releases seats once, offers to waitlist, and leaves paid bookings untouched', async () => {
    const clock = createClock('2026-12-01T10:00:00.000Z');
    const repository = createMemoryRepository();
    const paymentGateway = createMockPaymentGateway();
    const eventService = createEventService({ repository });
    const waitlistService = createWaitlistService({ repository, now: clock });
    const seatService = createSeatService({
      repository,
      onSeatsFreed: (tierId) => waitlistService.offerNext(tierId),
    });
    const holdMs = 10 * 60 * 1000;
    const bookingService = createBookingService({ repository, paymentGateway, seatService, now: clock, holdMs });

    const event = await eventService.createEvent('org-1', {
      title: 'Summit',
      city: 'Lagos',
      startsAt: '2026-12-20T10:00:00.000Z',
    });
    const tier = await eventService.addTier('org-1', event.id, { name: 'Pass', priceCents: 4000, capacity: 2 });
    await eventService.publishEvent('org-1', event.id);

    const unpaid = await bookingService.book('att-1', { tierId: tier.id, quantity: 1 });
    const paid = await bookingService.book('att-2', { tierId: tier.id, quantity: 1 });
    await bookingService.pay('att-2', paid.reference, { paymentToken: 'tok_success' });

    const waiter = await waitlistService.join('att-3', { tierId: tier.id, quantity: 1 });

    // Advance past the 10-minute hold window
    clock.advance(11 * 60 * 1000);

    // Trying to pay the expired unpaid booking before maintenance runs -> BOOKING_EXPIRED
    await assert.rejects(
      () => bookingService.pay('att-1', unpaid.reference, { paymentToken: 'tok_success' }),
      (err) => err instanceof DomainError && err.code === 'BOOKING_EXPIRED',
    );

    const result = await runMaintenance({ repository, seatService, waitlistService, now: clock, holdMs });
    assert.equal(result.expiredBookings, 1);

    assert.equal((await repository.findBookingByReference(unpaid.reference)).status, 'cancelled');
    assert.equal((await repository.findBookingByReference(paid.reference)).status, 'paid');

    // Freed seat was offered to att-3 and held
    assert.equal((await repository.findWaitlistEntry(waiter.id)).status, 'offered');
    assert.equal((await repository.findTier(tier.id)).sold, 2);

    // Running maintenance again does nothing extra
    const second = await runMaintenance({ repository, seatService, waitlistService, now: clock, holdMs });
    assert.equal(second.expiredBookings, 0);
  });
});
