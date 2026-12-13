import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

const DAY_MS = 86_400_000;
export const DEFAULT_CONFIRMED_YEARS = 3;
export const DEFAULT_UNCONFIRMED_DAYS = 365;
// Reset tokens must outlive the 24h window the forgot-password cap counts them in.
const RESET_TOKEN_KEEP_MS = 2 * DAY_MS;
const FIRST_RUN_DELAY_MS = 60_000;
const INTERVAL_MS = DAY_MS / 4;
// Stands in for the name on an archived request, so lists read sensibly. Staff UI is Ukrainian.
export const ANONYMIZED_NAME = 'Анонімізовано';

/** Keeps only the place name: the text before the first comma or digit, at most 40 characters. */
export function coarsePlace(text: string): string {
  return text.split(/[,\d]/)[0].trim().slice(0, 40);
}

/** UTC midnight of the same day. */
function dayOf(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function wholeNumber(raw: string | undefined, fallback: number, min: number): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) return fallback;
  return Math.max(min, n);
}

/** Years to keep contact details on CONFIRMED requests after their run returns. Unset or invalid = 3, minimum 1. */
export const confirmedYears = (raw = process.env.REQUEST_ARCHIVE_YEARS) => wholeNumber(raw, DEFAULT_CONFIRMED_YEARS, 1);
/** Days to keep contact details on NEW / CANCELLED requests after their run returns. Unset or invalid = 365, minimum 7. */
export const unconfirmedDays = (raw = process.env.REQUEST_UNCONFIRMED_DAYS) => wholeNumber(raw, DEFAULT_UNCONFIRMED_DAYS, 7);

/**
 * GDPR storage limitation (Art. 5(1)(e)) while keeping a long archive: requests are never deleted
 * by this job, their contact details are stripped instead (name, phone(s), address, comment, user
 * link; cities cut to the place name, createdAt to the day), so run / direction / places / passengers /
 * status / dates stay for statistics.
 * - CONFIRMED requests (agreed with the customer: kept for possible claims, the general Norwegian
 *   limitation period is 3 years) are anonymized REQUEST_ARCHIVE_YEARS (default 3) after their run returned.
 * - NEW / CANCELLED requests (never became a trip) after REQUEST_UNCONFIRMED_DAYS (default 365); they
 *   are set to CANCELLED at the same time.
 * Both also need createdAt past the same cutoff, so a run whose returnDate was typo'd into the past
 * can't take fresh requests with it. Also deletes expired refresh tokens and reset tokens older than
 * 2 days. Runs on boot (after a minute) and every 6 hours; repeating it is harmless.
 */
@Injectable()
export class RetentionService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(RetentionService.name);
  private timers: NodeJS.Timeout[] = [];

  constructor(private readonly prisma: PrismaService) {}

  onApplicationBootstrap() {
    this.logger.log(
      `Request contact details are anonymized ${confirmedYears()} years (confirmed) / ${unconfirmedDays()} days (other) after the run returns`,
    );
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
      const confirmedCutoff = new Date(now.getTime() - confirmedYears() * 365 * DAY_MS);
      const otherCutoff = new Date(now.getTime() - unconfirmedDays() * DAY_MS);
      const due = (cutoff: Date) => ({
        anonymizedAt: null,
        createdAt: { lt: cutoff },
        scheduleRun: { returnDate: { lt: cutoff } },
      });
      // CONFIRMED rows keep their status; NEW / CANCELLED ones become CANCELLED, so a request nobody
      // called back doesn't sit in the "waiting for a call" counts forever or block deleting its run.
      const confirmed = { ...due(confirmedCutoff), status: 'CONFIRMED' as const };
      const other = { ...due(otherCutoff), status: { not: 'CONFIRMED' as const } };
      const bookingData = { anonymizedAt: now, contactName: ANONYMIZED_NAME, phone: '', comment: null, userId: null };
      const parcelData = {
        anonymizedAt: now,
        senderName: ANONYMIZED_NAME,
        phone: '',
        extraPhone: null,
        pickupAddress: '',
        comment: null,
      };
      const result = await this.prisma.$transaction(async (tx) => {
        const b1 = await tx.bookingRequest.updateMany({ where: confirmed, data: bookingData });
        const b2 = await tx.bookingRequest.updateMany({ where: other, data: { ...bookingData, status: 'CANCELLED' } });
        const p1 = await tx.parcelRequest.updateMany({ where: confirmed, data: parcelData });
        const p2 = await tx.parcelRequest.updateMany({ where: other, data: { ...parcelData, status: 'CANCELLED' } });
        // Per row: cities are free text (someone may type a street), and an exact timestamp plus the
        // run could single a person out again, so keep only a coarse place and the day.
        const doneB = await tx.bookingRequest.findMany({
          where: { anonymizedAt: now },
          select: { id: true, fromCity: true, toCity: true, createdAt: true },
        });
        for (const r of doneB) {
          await tx.bookingRequest.update({
            where: { id: r.id },
            data: { fromCity: coarsePlace(r.fromCity), toCity: coarsePlace(r.toCity), createdAt: dayOf(r.createdAt) },
          });
        }
        const doneP = await tx.parcelRequest.findMany({ where: { anonymizedAt: now }, select: { id: true, createdAt: true } });
        for (const r of doneP) {
          await tx.parcelRequest.update({ where: { id: r.id }, data: { createdAt: dayOf(r.createdAt) } });
        }
        const refresh = await tx.refreshToken.deleteMany({ where: { expiresAt: { lt: now } } });
        const reset = await tx.passwordResetToken.deleteMany({
          where: { createdAt: { lt: new Date(now.getTime() - RESET_TOKEN_KEEP_MS) } },
        });
        return { b1, b2, p1, p2, refresh, reset };
      }, { timeout: 60_000 });
      const { b1, b2, p1, p2, refresh, reset } = result;
      const bookings = b1.count + b2.count;
      const parcels = p1.count + p2.count;
      if (bookings || parcels) {
        this.logger.log(`Retention: anonymized ${bookings} seat and ${parcels} parcel requests`);
      }
      return { bookings, parcels, refreshTokens: refresh.count, resetTokens: reset.count };
    } catch (err) {
      this.logger.error(`Retention purge failed: ${err instanceof Error ? err.message : 'unknown error'}`);
      return null;
    }
  }
}
