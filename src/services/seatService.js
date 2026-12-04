// Coordinates releasing seats and notifying the waitlist when seats become free.
export function createSeatService({ repository, onSeatsFreed } = {}) {
  return {
    async releaseAndOffer(tierId, quantity) {
      const released = await repository.releaseSeats(tierId, quantity);
      if (!released) return false;
      if (onSeatsFreed) await onSeatsFreed(tierId);
      return true;
    },
  };
}
