// Booking rules for the API: book, pay (mock), cancel.
//
// Overselling (Build 5): in Build 4 we read the tier, checked for room, and then
// saved `sold + quantity`. With an `await` between the read and the save, fifty
// requests could all read "1 seat left" and all succeed. Now the repository
// checks and takes the seats in one atomic step (`reserveSeats`), and the
// number of rows it changed tells us whether we won the seat.

import { assertTransition } from '../domain/bookingStateMachine.js';
import { DomainError } from '../domain/errors.js';
import { newId, referenceCode } from '../domain/ids.js';
import { calculateRefund } from '../domain/refundPolicy.js';
import { requireQuantity, requireText, soldOutError } from '../domain/validation.js';
import { systemClock } from '../lib/clock.js';
import { signTicketToken } from '../lib/ticketToken.js';
import { requireActor } from './eventService.js';

export const DEFAULT_HOLD_MS = 10 * 60 * 1000;

function toPublicBooking(booking, { holdMs = DEFAULT_HOLD_MS, ticketSecret, now = systemClock } = {}) {
  const { id, userId, chargeId, ...visible } = booking;
  if (visible.status === 'pending' && visible.createdAt && !visible.holdUntil) {
    visible.holdUntil = new Date(new Date(visible.createdAt).getTime() + holdMs).toISOString();
  }
  if (visible.status === 'paid' && ticketSecret && !visible.qrToken) {
    visible.qrToken = signTicketToken(
      { reference: visible.reference, iat: Math.floor(now().getTime() / 1000) },
      ticketSecret,
    );
  }
  return visible;
}

export function createBookingService({
  repository,
  paymentGateway,
  seatService,
  ticketSecret,
  now = systemClock,
  holdMs = DEFAULT_HOLD_MS,
}) {
  const present = (booking) => toPublicBooking(booking, { holdMs, ticketSecret, now });
  async function getOwnBooking(actorId, reference) {
    const booking = await repository.findBookingByReference(String(reference).toUpperCase());
    if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
    if (booking.userId !== actorId) {
      throw new DomainError('FORBIDDEN', 'Only the person who made this booking can do that');
    }
    return booking;
  }

  async function uniqueReference() {
    let reference;
    do {
      reference = referenceCode();
    } while (await repository.findBookingByReference(reference));
    return reference;
  }

  return {
    async book(actorId, input) {
      const userId = requireActor(actorId);
      if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        throw new DomainError('VALIDATION', 'Request body must be a JSON object');
      }
      const { tierId, quantity } = input;
      requireText(tierId, 'tierId');
      requireQuantity(quantity);

      const tier = await repository.findTier(tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      const event = await repository.findEvent(tier.eventId);
      if (!event || event.status !== 'published') {
        throw new DomainError('INVALID_STATE', 'This event is not open for booking');
      }

      // One atomic step decides who gets the seats. No check before it: a check
      // here would read a number that may already be out of date.
      if (!(await repository.reserveSeats(tierId, quantity))) {
        // Read again only to say how many seats are left in the message.
        throw soldOutError((await repository.findTier(tierId)) ?? tier);
      }

      const booking = {
        id: newId(),
        reference: await uniqueReference(),
        userId,
        eventId: event.id,
        tierId,
        quantity,
        amountCents: tier.priceCents * quantity,
        status: 'pending',
        createdAt: now().toISOString(),
      };
      try {
        return present(await repository.insertBooking(booking));
      } catch (error) {
        // The seats are ours but the booking was not saved: give them back.
        await repository.releaseSeats(tierId, quantity);
        throw error;
      }
    },

    // The caller's own bookings, newest first, each with enough about the event
    // and tier to show a ticket without another request.
    async listMine(actorId) {
      const bookings = await repository.listBookingsForUser(requireActor(actorId));
      return Promise.all(
        bookings.map(async (booking) => {
          const [event, tier] = await Promise.all([
            repository.findEvent(booking.eventId),
            repository.findTier(booking.tierId),
          ]);
          return {
            ...present(booking),
            event: event && { title: event.title, city: event.city, venue: event.venue, startsAt: event.startsAt },
            tierName: tier?.name,
          };
        }),
      );
    },

    async getBooking(actorId, reference) {
      return present(await getOwnBooking(requireActor(actorId), reference));
    },

    async pay(actorId, reference, input) {
      const booking = await getOwnBooking(requireActor(actorId), reference);
      // Paying a paid or cancelled booking is refused before any money moves.
      assertTransition(booking.status, 'paid');

      if (now().getTime() - new Date(booking.createdAt).getTime() >= holdMs) {
        throw new DomainError('BOOKING_EXPIRED', 'This booking hold has expired');
      }

      const paymentToken = requireText(input?.paymentToken, 'paymentToken');

      // The booking reference is the idempotency key: even if two pay requests
      // race past the check above, the gateway charges only once.
      const charge = await paymentGateway.charge({
        amountCents: booking.amountCents,
        paymentToken,
        idempotencyKey: booking.reference,
      });
      if (charge.status !== 'succeeded') {
        // The booking stays pending, so the attendee can try again.
        throw new DomainError('PAYMENT_DECLINED', 'The card was declined. Try another card.');
      }

      const paid = { ...booking, status: 'paid', chargeId: charge.chargeId, paidAt: now().toISOString() };
      return present(await repository.updateBooking(paid));
    },

    async cancelPreview(actorId, reference) {
      const booking = await getOwnBooking(requireActor(actorId), reference);
      if (booking.status === 'pending') {
        return { reference: booking.reference, status: booking.status, refundCents: 0, percent: 0 };
      }
      assertTransition(booking.status, 'refunded');
      const event = await repository.findEvent(booking.eventId);
      const { refundCents, percent } = calculateRefund({
        amountCents: booking.amountCents,
        startsAt: event.startsAt,
        now: now(),
      });
      return { reference: booking.reference, status: booking.status, refundCents, percent };
    },

    async cancel(actorId, reference) {
      const booking = await getOwnBooking(requireActor(actorId), reference);

      if (booking.status === 'pending') {
        assertTransition(booking.status, 'cancelled');
        const updated = await repository.transitionBookingStatus(booking.reference, 'pending', {
          status: 'cancelled',
          cancelledAt: now().toISOString(),
        });
        if (!updated) {
          throw new DomainError('INVALID_TRANSITION', 'Booking could not be cancelled');
        }
        if (seatService) {
          await seatService.releaseAndOffer(booking.tierId, booking.quantity);
        } else {
          await repository.releaseSeats(booking.tierId, booking.quantity);
        }
        return present(updated);
      }

      assertTransition(booking.status, 'refunded');
      const event = await repository.findEvent(booking.eventId);
      const { refundCents } = calculateRefund({
        amountCents: booking.amountCents,
        startsAt: event.startsAt,
        now: now(),
      });

      const targetStatus = refundCents > 0 ? 'refunded' : 'cancelled';
      const updated = await repository.transitionBookingStatus(booking.reference, 'paid', {
        status: targetStatus,
        cancelledAt: now().toISOString(),
        refundCents,
      });
      if (!updated) {
        throw new DomainError('INVALID_TRANSITION', 'Booking has already been cancelled or refunded');
      }

      let finalBooking = updated;
      if (refundCents > 0) {
        const refund = await paymentGateway.refund({
          chargeId: booking.chargeId,
          amountCents: refundCents,
          idempotencyKey: `refund:${booking.reference}`,
        });
        finalBooking = await repository.updateBooking({ ...updated, refundId: refund.refundId });
      }

      if (seatService) {
        await seatService.releaseAndOffer(booking.tierId, booking.quantity);
      } else {
        await repository.releaseSeats(booking.tierId, booking.quantity);
      }
      return present(finalBooking);
    },
  };
}
