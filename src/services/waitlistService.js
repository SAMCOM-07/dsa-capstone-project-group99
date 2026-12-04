import { DomainError } from '../domain/errors.js';
import { newId, referenceCode } from '../domain/ids.js';
import { requireQuantity, requireText } from '../domain/validation.js';
import { systemClock } from '../lib/clock.js';
import { requireActor } from './eventService.js';

export const DEFAULT_OFFER_HOLD_MS = 5 * 60 * 1000;

export function createWaitlistService({
  repository,
  now = systemClock,
  offerHoldMs = DEFAULT_OFFER_HOLD_MS,
  bookingHoldMs = 10 * 60 * 1000,
} = {}) {
  async function uniqueReference() {
    let reference;
    do {
      reference = referenceCode();
    } while (await repository.findBookingByReference(reference));
    return reference;
  }

  return {
    async join(actorId, input) {
      const userId = requireActor(actorId);
      if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        throw new DomainError('VALIDATION', 'Request body must be a JSON object');
      }
      const tierId = requireText(input.tierId, 'tierId');
      const quantity = input.quantity ?? 1;
      requireQuantity(quantity);

      const tier = await repository.findTier(tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      const event = await repository.findEvent(tier.eventId);
      if (!event || event.status !== 'published') {
        throw new DomainError('INVALID_STATE', 'This event is not open for waitlist');
      }

      if (tier.capacity - tier.sold >= quantity) {
        throw new DomainError('NOT_SOLD_OUT', 'Seats are available, so book them instead');
      }

      const existing = await repository.findActiveWaitlistEntry(tierId, userId);
      if (existing) {
        throw new DomainError('ALREADY_ON_WAITLIST', 'You are already on the waitlist for this tier');
      }

      return repository.insertWaitlistEntry({
        id: newId(),
        tierId,
        userId,
        quantity,
        status: 'waiting',
        createdAt: now().toISOString(),
      });
    },

    // Strict FIFO: peek at the first waiting person and hold seats for them if enough are free.
    async offerNext(tierId) {
      const waiting = await repository.listWaitingForTier(tierId);
      const next = waiting[0];
      if (!next) return null;

      if (!(await repository.reserveSeats(tierId, next.quantity))) {
        return null;
      }

      const offeredAt = now();
      const offerExpiresAt = new Date(offeredAt.getTime() + offerHoldMs);
      const updated = await repository.transitionWaitlistStatus(next.id, 'waiting', {
        status: 'offered',
        offeredAt: offeredAt.toISOString(),
        offerExpiresAt: offerExpiresAt.toISOString(),
      });

      if (!updated) {
        await repository.releaseSeats(tierId, next.quantity);
        return null;
      }
      return updated;
    },

    async acceptOffer(actorId, entryId) {
      const userId = requireActor(actorId);
      requireText(entryId, 'entryId');
      const entry = await repository.findWaitlistEntry(entryId);
      if (!entry) throw new DomainError('NOT_FOUND', 'Waitlist entry not found');
      if (entry.userId !== userId) {
        throw new DomainError('FORBIDDEN', 'Only the person offered this seat can accept it');
      }

      const currentNow = now();
      if (entry.status === 'expired') {
        throw new DomainError('OFFER_EXPIRED', 'This waitlist offer has expired');
      }
      if (entry.status !== 'offered') {
        throw new DomainError('INVALID_STATE', 'This waitlist entry does not have an active offer');
      }
      if (new Date(entry.offerExpiresAt).getTime() <= currentNow.getTime()) {
        const expired = await repository.transitionWaitlistStatus(entry.id, 'offered', { status: 'expired' });
        if (expired) {
          await repository.releaseSeats(entry.tierId, entry.quantity);
          await this.offerNext(entry.tierId);
        }
        throw new DomainError('OFFER_EXPIRED', 'This waitlist offer has expired');
      }

      const accepted = await repository.transitionWaitlistStatus(entry.id, 'offered', { status: 'accepted' });
      if (!accepted) {
        throw new DomainError('OFFER_EXPIRED', 'This waitlist offer is no longer available');
      }

      const tier = await repository.findTier(entry.tierId);
      const createdAt = currentNow.toISOString();
      const booking = await repository.insertBooking({
        id: newId(),
        reference: await uniqueReference(),
        userId,
        eventId: tier.eventId,
        tierId: tier.id,
        quantity: entry.quantity,
        amountCents: tier.priceCents * entry.quantity,
        status: 'pending',
        createdAt,
      });

      return {
        entry: accepted,
        booking: {
          ...booking,
          holdUntil: new Date(currentNow.getTime() + bookingHoldMs).toISOString(),
        },
      };
    },

    async expireOffers() {
      const expiredEntries = await repository.listExpiredOffers(now().toISOString());
      let count = 0;
      for (const entry of expiredEntries) {
        const updated = await repository.transitionWaitlistStatus(entry.id, 'offered', { status: 'expired' });
        if (!updated) continue;
        await repository.releaseSeats(entry.tierId, entry.quantity);
        await this.offerNext(entry.tierId);
        count += 1;
      }
      return count;
    },

    async listMine(actorId) {
      const entries = await repository.listWaitlistForUser(requireActor(actorId));
      return Promise.all(
        entries.map(async (entry) => {
          const tier = await repository.findTier(entry.tierId);
          const event = tier ? await repository.findEvent(tier.eventId) : undefined;
          return {
            ...entry,
            tierName: tier?.name,
            priceCents: tier?.priceCents,
            event: event && { id: event.id, title: event.title, city: event.city, startsAt: event.startsAt },
          };
        }),
      );
    },
  };
}
