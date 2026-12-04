import { createHmac, timingSafeEqual } from 'node:crypto';
import { DomainError } from '../domain/errors.js';

function toBase64Url(value) {
  return Buffer.from(value).toString('base64url');
}

function fromBase64Url(value) {
  return Buffer.from(value, 'base64url').toString('utf8');
}

function sign(encodedPayload, secret) {
  return createHmac('sha256', secret).update(encodedPayload).digest('base64url');
}

// Signs only { ref, iat } — never personal data like name or email.
export function signTicketToken({ reference, iat = Math.floor(Date.now() / 1000) }, secret) {
  if (!secret) throw new Error('TICKET_SECRET is required to sign ticket tokens');
  const encodedPayload = toBase64Url(JSON.stringify({ ref: reference, iat }));
  const signature = sign(encodedPayload, secret);
  return `${encodedPayload}.${signature}`;
}

export function verifyTicketToken(token, secret) {
  if (!secret) throw new Error('TICKET_SECRET is required to verify ticket tokens');
  if (typeof token !== 'string') {
    throw new DomainError('INVALID_TICKET', 'Ticket QR code is invalid');
  }

  const parts = token.trim().split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new DomainError('INVALID_TICKET', 'Ticket QR code is invalid');
  }

  const [encodedPayload, signature] = parts;
  const expectedSig = sign(encodedPayload, secret);

  const actualBuf = Buffer.from(signature, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(actualBuf, expectedBuf)) {
    throw new DomainError('INVALID_TICKET', 'Ticket QR code is invalid');
  }

  let payload;
  try {
    payload = JSON.parse(fromBase64Url(encodedPayload));
  } catch {
    throw new DomainError('INVALID_TICKET', 'Ticket QR code is invalid');
  }

  if (!payload || typeof payload.ref !== 'string' || !payload.ref) {
    throw new DomainError('INVALID_TICKET', 'Ticket QR code is invalid');
  }
  return { reference: payload.ref, iat: payload.iat };
}
