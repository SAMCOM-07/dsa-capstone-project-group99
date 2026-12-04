import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createAppServer } from './http/app.js';
import { Router } from './http/router.js';
import { registerApiRoutes } from './http/routes.js';
import { createMockPaymentGateway } from './lib/mockPaymentGateway.js';
import { createSqliteRepository } from './repositories/sqlite.js';
import { createBookingService } from './services/bookingService.js';
import { createCheckinService } from './services/checkinService.js';
import { createEventService } from './services/eventService.js';
import { createSeatService } from './services/seatService.js';
import { createWaitlistService } from './services/waitlistService.js';
import { startMaintenanceJob } from './jobs/maintenance.js';
import { systemClock } from './lib/clock.js';
import { AUTH_SECRET, DATABASE_PATH, PORT, TICKET_SECRET } from './config.js';
import { createAuthService } from './services/authService.js';

// The one place where the layers are wired together. Tests call this too, and
// can pass in their own repository or payment gateway. With no repository, it
// uses an empty SQLite database in memory.
export function createTicketingServer({
  repository = createSqliteRepository(),
  paymentGateway = createMockPaymentGateway(),
  now = systemClock,
  rateLimit,
  // Secrets for login tokens and QR ticket tokens. Tests pass their own or use ephemeral ones.
  authSecret = AUTH_SECRET ?? randomBytes(32).toString('hex'),
  ticketSecret = TICKET_SECRET ?? randomBytes(32).toString('hex'),
} = {}) {
  const eventService = createEventService({ repository });
  const waitlistService = createWaitlistService({ repository, now });
  const seatService = createSeatService({
    repository,
    onSeatsFreed: (tierId) => waitlistService.offerNext(tierId),
  });
  const bookingService = createBookingService({ repository, paymentGateway, seatService, ticketSecret, now });
  const checkinService = createCheckinService({ repository, ticketSecret, now });
  const authService = createAuthService({ repository, authSecret, now });
  const router = registerApiRoutes(new Router(), {
    eventService,
    bookingService,
    authService,
    waitlistService,
    checkinService,
    rateLimit,
    authSecret,
    now,
  });
  return createAppServer({ router });
}

// The real server keeps its data in a SQLite file, so it survives a restart.
export function startServer(port = PORT, databasePath = DATABASE_PATH) {
  const repository = createSqliteRepository({ path: databasePath });
  const waitlistService = createWaitlistService({ repository });
  const seatService = createSeatService({
    repository,
    onSeatsFreed: (tierId) => waitlistService.offerNext(tierId),
  });
  const stopMaintenance = startMaintenanceJob({ repository, seatService, waitlistService });
  const server = createTicketingServer({ repository });
  server.on('close', () => {
    stopMaintenance();
    repository.close();
  });
  server.listen(port, () => {
    console.log(`Event ticketing server listening on port ${port}`);
    console.log(`Data is stored in ${databasePath}`);
    if (!AUTH_SECRET) console.log('AUTH_SECRET is not set: logins end when the server restarts.');
    if (!TICKET_SECRET) console.log('TICKET_SECRET is not set: QR tokens become invalid on restart.');
  });

  const shutDown = () => server.close(() => process.exit(0));
  process.once('SIGINT', shutDown);
  process.once('SIGTERM', shutDown);
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startServer();
}
