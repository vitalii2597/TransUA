import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

const DAY_MS = 86_400_000;
export const DEFAULT_REQUEST_RETENTION_DAYS = 90;
// Reset tokens must outlive the 24h window the forgot-password cap counts them in.
const RESET_TOKEN_KEEP_MS = 2 * DAY_MS;
const FIRST_RUN_DELAY_MS = 60_000;
const INTERVAL_MS = DAY_MS / 4;

/**
 * Days to keep seat / parcel requests after their run's return date. Unset or invalid = 90.
 * Values below 7 are raised to 7 so a typo can't wipe requests staff still work on.
 */
export function requestRetentionDays(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === '') return DEFAULT_REQUEST_RETENTION_DAYS;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) return DEFAULT_REQUEST_RETENTION_DAYS;
  return Math.max(7, n);
}

/**
 * GDPR storage limitation (Art. 5(1)(e)): personal data from the public forms and the Telegram bot
 * is kept only while it is needed for the run. Runs on boot (after a minute) and every 6 hours:
 * - seat and parcel requests whose run returned, and which were created, more than REQUEST_RETENTION_DAYS ago
 *   (any status),
 * - expired refresh tokens, and password reset tokens older than 2 days.
 * Schedule runs themselves hold no personal data and stay. Deleting twice is harmless, so more
 * than one API instance is fine.
 */
@Injectable()
export class RetentionService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(RetentionService.name);
  private timers: NodeJS.Timeout[] = [];

  constructor(private readonly prisma: PrismaService) {}

  onApplicationBootstrap() {
    const days = requestRetentionDays(process.env.REQUEST_RETENTION_DAYS);
    this.logger.log(`Requests are deleted ${days} days after their run's return date`);
    const first = setTimeout(() => {
      void this.purge();
      const every = setInterval(() => void this.purge(), INTERVAL_MS);
      every.unref();
      this.timers.push(every);
    }, FIRST_RUN_DELAY_MS);
    first.unref();
    this.timers.push(first);
  }

  onApplicationShutdown() {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
  }

  async purge(now = new Date()) {
    try {
      const days = requestRetentionDays(process.env.REQUEST_RETENTION_DAYS);
      const runEndedBefore = new Date(now.getTime() - days * DAY_MS);
      // createdAt too: a run whose returnDate was typo'd into the past must not take fresh requests with it.
      const oldRun = { createdAt: { lt: runEndedBefore }, scheduleRun: { returnDate: { lt: runEndedBefore } } };
      const [bookings, parcels, refresh, reset] = await this.prisma.$transaction([
        this.prisma.bookingRequest.deleteMany({ where: oldRun }),
        this.prisma.parcelRequest.deleteMany({ where: oldRun }),
        this.prisma.refreshToken.deleteMany({ where: { expiresAt: { lt: now } } }),
        this.prisma.passwordResetToken.deleteMany({
          where: { createdAt: { lt: new Date(now.getTime() - RESET_TOKEN_KEEP_MS) } },
        }),
      ]);
      if (bookings.count || parcels.count) {
        this.logger.log(
          `Retention: deleted ${bookings.count} seat and ${parcels.count} parcel requests of runs that returned over ${days} days ago`,
        );
      }
      return { bookings: bookings.count, parcels: parcels.count, refreshTokens: refresh.count, resetTokens: reset.count };
    } catch (err) {
      this.logger.error(`Retention purge failed: ${err instanceof Error ? err.message : 'unknown error'}`);
      return null;
    }
  }
}
