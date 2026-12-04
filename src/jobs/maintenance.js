import { systemClock } from '../lib/clock.js';

export const DEFAULT_HOLD_MS = 10 * 60 * 1000;

// Expires unpaid pending bookings older than holdMs, releases their seats,
// offers freed seats to the waitlist, and expires timed-out waitlist offers.
export async function runMaintenance({
  repository,
  seatService,
  waitlistService,
  now = systemClock,
  holdMs = DEFAULT_HOLD_MS,
}) {
  const current = now();
  const cutoffIso = new Date(current.getTime() - holdMs).toISOString();
  const stale = await repository.listPendingBookingsOlderThan(cutoffIso);

  let expiredBookings = 0;
  for (const booking of stale) {
    const updated = await repository.transitionBookingStatus(booking.reference, 'pending', {
      status: 'cancelled',
      cancelledAt: current.toISOString(),
    });
    if (!updated) continue;

    if (seatService) {
      await seatService.releaseAndOffer(booking.tierId, booking.quantity);
    } else {
      await repository.releaseSeats(booking.tierId, booking.quantity);
      if (waitlistService) await waitlistService.offerNext(booking.tierId);
    }
    expiredBookings += 1;
  }

  const expiredOffers = waitlistService ? await waitlistService.expireOffers() : 0;
  return { expiredBookings, expiredOffers };
}

export function startMaintenanceJob(deps, { intervalMs = 30_000 } = {}) {
  const timer = setInterval(() => {
    runMaintenance(deps).catch(() => {});
  }, intervalMs);
  timer.unref?.();
  return () => clearInterval(timer);
}
