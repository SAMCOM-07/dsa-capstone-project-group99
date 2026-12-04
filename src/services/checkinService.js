import { assertTransition } from '../domain/bookingStateMachine.js';
import { DomainError } from '../domain/errors.js';
import { requireText } from '../domain/validation.js';
import { systemClock } from '../lib/clock.js';
import { verifyTicketToken } from '../lib/ticketToken.js';
import { requireActor } from './eventService.js';

export function createCheckinService({ repository, ticketSecret, now = systemClock }) {
  return {
    async checkIn(actorId, input) {
      requireActor(actorId);
      if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        throw new DomainError('VALIDATION', 'Request body must be a JSON object');
      }
      const token = requireText(input.token, 'token');
      const { reference } = verifyTicketToken(token, ticketSecret);

      const booking = await repository.findBookingByReference(reference);
      if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');

      if (input.eventId && booking.eventId !== input.eventId) {
        throw new DomainError('WRONG_EVENT', 'This ticket belongs to a different event');
      }

      if (booking.status === 'checked_in') {
        throw new DomainError(
          'ALREADY_CHECKED_IN',
          `Ticket already checked in at ${booking.checkedInAt}`,
          { checkedInAt: booking.checkedInAt },
        );
      }

      assertTransition(booking.status, 'checked_in');

      const checkedInAt = now().toISOString();
      // Single atomic compare-and-set: if two staff scan at the same moment, only one wins.
      const updated = await repository.transitionBookingStatus(booking.reference, 'paid', {
        status: 'checked_in',
        checkedInAt,
      });

      if (!updated) {
        const latest = await repository.findBookingByReference(reference);
        if (latest?.status === 'checked_in') {
          throw new DomainError(
            'ALREADY_CHECKED_IN',
            `Ticket already checked in at ${latest.checkedInAt}`,
            { checkedInAt: latest.checkedInAt },
          );
        }
        throw new DomainError('INVALID_TRANSITION', 'Ticket cannot be checked in');
      }

      const [event, tier] = await Promise.all([
        repository.findEvent(updated.eventId),
        repository.findTier(updated.tierId),
      ]);

      return {
        reference: updated.reference,
        status: updated.status,
        checkedInAt: updated.checkedInAt,
        quantity: updated.quantity,
        eventId: updated.eventId,
        eventTitle: event?.title,
        tierName: tier?.name,
      };
    },
  };
}
