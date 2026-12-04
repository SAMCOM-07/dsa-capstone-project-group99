// The API seam. Pages call only these functions and never call fetch directly.
import { getToken, clearSession } from './session.js';

function apiError(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

async function request(path, { method = 'GET', body } = {}) {
  const headers = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const response = await fetch(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401) clearSession();
    const err = data?.error;
    throw apiError(response.status, err?.code ?? 'HTTP_ERROR', err?.message ?? `Request failed (${response.status})`);
  }
  return data;
}

export async function signup({ name, email, password, role = 'attendee' }) {
  return request('/api/auth/signup', { method: 'POST', body: { name, email, password, role } });
}

export async function login({ email, password }) {
  return request('/api/auth/login', { method: 'POST', body: { email, password } });
}

export async function me() {
  return request('/api/auth/me');
}

export async function listEvents({ q, city, maxPriceCents, onlyAvailable, sort = 'date', limit, offset } = {}) {
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (city) params.set('city', city);
  if (Number.isInteger(maxPriceCents)) params.set('maxPriceCents', String(maxPriceCents));
  if (onlyAvailable) params.set('onlyAvailable', 'true');
  if (sort) params.set('sort', sort);
  if (Number.isInteger(limit)) params.set('limit', String(limit));
  if (Number.isInteger(offset)) params.set('offset', String(offset));
  const qs = params.toString();
  return request(`/api/events${qs ? `?${qs}` : ''}`);
}

export async function getEvent(id) {
  return request(`/api/events/${encodeURIComponent(id)}`);
}

export async function listMyEvents() {
  return request('/api/my/events');
}

export async function createEvent({ title, city, venue = '', startsAt }) {
  return request('/api/events', { method: 'POST', body: { title, city, venue, startsAt } });
}

export async function addTier(eventId, { name, priceCents, capacity }) {
  return request(`/api/events/${encodeURIComponent(eventId)}/tiers`, {
    method: 'POST',
    body: { name, priceCents, capacity },
  });
}

export async function publishEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/publish`, { method: 'POST' });
}

export async function unpublishEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/unpublish`, { method: 'POST' });
}

export async function createBooking({ tierId, quantity }) {
  return request('/api/bookings', { method: 'POST', body: { tierId, quantity } });
}

export async function listMyBookings() {
  return request('/api/bookings');
}

export async function getBooking(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}`);
}

export async function pay(reference, paymentToken) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/pay`, {
    method: 'POST',
    body: { paymentToken },
  });
}

export async function cancelPreview(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/refund`);
}

export async function cancelBooking(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/cancel`, { method: 'POST' });
}

export async function joinWaitlist({ tierId, quantity = 1 }) {
  return request('/api/waitlist', { method: 'POST', body: { tierId, quantity } });
}

export async function listMyWaitlist() {
  return request('/api/waitlist');
}

export async function acceptWaitlistOffer(entryId) {
  return request(`/api/waitlist/${encodeURIComponent(entryId)}/accept`, { method: 'POST' });
}

export async function checkIn({ token, eventId } = {}) {
  return request('/api/checkin', { method: 'POST', body: { token, ...(eventId ? { eventId } : {}) } });
}
