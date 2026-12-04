import { DomainError } from './errors.js';
import { requireDate, requireWholeNumber } from './validation.js';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

// Pure refund calculation:
// - 7 days or more before start: 100%
// - 2 days or more before start: 50% (rounded down to whole cents)
// - under 2 days before start: 0%
// - at or after start: EVENT_STARTED
export function calculateRefund({ amountCents, startsAt, now = new Date() }) {
  requireWholeNumber(amountCents, 'amountCents', 0);
  const startMs = new Date(requireDate(startsAt, 'startsAt')).getTime();
  const nowDate = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(nowDate.getTime())) {
    throw new DomainError('VALIDATION', 'now must be a valid date');
  }

  const remainingMs = startMs - nowDate.getTime();
  if (remainingMs <= 0) {
    throw new DomainError('EVENT_STARTED', 'Cannot cancel for a refund after the event has started');
  }

  if (remainingMs >= 7 * MS_PER_DAY) {
    return { refundCents: amountCents, percent: 100 };
  }
  if (remainingMs >= 2 * MS_PER_DAY) {
    return { refundCents: Math.floor(amountCents / 2), percent: 50 };
  }
  return { refundCents: 0, percent: 0 };
}
