import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

type Direction = 'TO_NORWAY' | 'TO_UKRAINE';

export interface RunInfo {
  month: string;
  number: number;
  passengersDate: Date;
  returnDate: Date;
  parcelsDate: Date;
  destinationEnd: Date;
}

export interface NewBookingRequestNotice {
  run: RunInfo;
  direction: Direction;
  contactName: string;
  phone: string;
  passengers: number;
  fromCity: string;
  toCity: string;
  comment?: string | null;
}

export interface NewParcelRequestNotice {
  run: RunInfo;
  direction: Direction;
  senderName: string;
  phone: string;
  extraPhone?: string | null;
  pickupAddress: string;
  comment?: string | null;
}

export const DIRECTION_LABEL: Record<Direction, string> = {
  TO_NORWAY: 'Україна → Норвегія',
  TO_UKRAINE: 'Норвегія → Україна',
};

// Telegram rejects messages over 4096 chars; customer text is capped well below that.
const MAX_FIELD = 500;
const TIMEOUT_MS = 5000;
// A flood of fake requests must not bury the chat (Telegram also 429s above ~20/min per chat).
// Over the cap, alerts are skipped and the next one that goes out says how many were skipped.
const MAX_PER_MINUTE = 15;

// Customer text goes out as plain text (no parse_mode), so it can't inject formatting.
// Control, format and bidi-override characters (\p{Cc}, \p{Cf}) are stripped so a name can't
// visually rewrite the message, and every field (comment too) is flattened to one line, so
// customer text can't add a fake "Телефон:" line or a fake request below it. The admin link is
// a button, not text, so it can't be imitated either.
export function clean(value: string | null | undefined): string {
  if (!value) return '';
  const flat = value.replace(/[\r\n\u0085\u2028\u2029]+/g, ' ');
  const stripped = flat.replace(/[\p{Cc}\p{Cf}]/gu, '').trim();
  // By code point, so an emoji is never cut in half (invalid UTF-8, Telegram rejects the message).
  const chars = Array.from(stripped);
  return chars.length > MAX_FIELD ? `${chars.slice(0, MAX_FIELD).join('')}…` : stripped;
}

// Run dates are UTC midnight of the calendar day.
export function day(d: Date): string {
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}.${mm}.${d.getUTCFullYear()}`;
}

export function runLabel(run: RunInfo): string {
  return `${run.number} рейс, ${run.month}`;
}

// Notifies the owner's Telegram chat about new website requests. Enabled only when both
// TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are set. Never throws and is never awaited by the
// request path: a Telegram outage or a bad token must not fail or slow down a customer's request.
@Injectable()
export class TelegramService {
  private readonly logger = new Logger(TelegramService.name);
  private warnedDisabled = false;
  private windowStart = 0;
  private sentInWindow = 0;
  private skipped = 0;

  constructor(private config: ConfigService) {}

  notifyBookingRequest(n: NewBookingRequestNotice): void {
    // The row is already stored: a bug here must not turn a saved request into a 500 (and a retry).
    try {
      this.send(this.bookingText(n), 'booking-requests');
    } catch (err) {
      this.logger.error(`Telegram booking notice not built: ${err instanceof Error ? err.message : err}`);
    }
  }

  notifyParcelRequest(n: NewParcelRequestNotice): void {
    try {
      this.send(this.parcelText(n), 'parcel-requests');
    } catch (err) {
      this.logger.error(`Telegram parcel notice not built: ${err instanceof Error ? err.message : err}`);
    }
  }

  private bookingText(n: NewBookingRequestNotice): string {
    const departure = n.direction === 'TO_NORWAY' ? n.run.passengersDate : n.run.returnDate;
    const lines = [
      '🚌 Нова заявка на місце',
      `Рейс: ${runLabel(n.run)}, виїзд ${day(departure)}`,
      `Напрямок: ${DIRECTION_LABEL[n.direction]}`,
      `Ім'я: ${clean(n.contactName)}`,
      `Телефон: ${clean(n.phone)}`,
      `Пасажирів: ${n.passengers}`,
      `Маршрут: ${clean(n.fromCity)} → ${clean(n.toCity)}`,
    ];
    if (clean(n.comment)) lines.push(`Коментар: ${clean(n.comment)}`);
    return lines.join('\n');
  }

  private parcelText(n: NewParcelRequestNotice): string {
    const lines = [
      '📦 Нова заявка на посилку',
      // From Ukraine: picked up before the van leaves. From Norway: during the days at the destination.
      n.direction === 'TO_NORWAY'
        ? `Рейс: ${runLabel(n.run)}, виїзд посилок ${day(n.run.parcelsDate)}`
        : `Рейс: ${runLabel(n.run)}, забір у Норвегії до ${day(n.run.destinationEnd)}`,
      `Напрямок: ${DIRECTION_LABEL[n.direction]}`,
      `Ім'я: ${clean(n.senderName)}`,
      `Телефон: ${clean(n.phone)}`,
    ];
    if (clean(n.extraPhone)) lines.push(`Дод. телефон: ${clean(n.extraPhone)}`);
    lines.push(`Адреса забору: ${clean(n.pickupAddress)}`);
    if (clean(n.comment)) lines.push(`Коментар: ${clean(n.comment)}`);
    return lines.join('\n');
  }

  // Telegram only accepts https button URLs (a localhost link would fail the whole message),
  // so local dev gets no button.
  private adminButton(page: string) {
    const frontend = (this.config.get<string>('FRONTEND_URL') || '').replace(/\/+$/, '');
    if (!frontend.startsWith('https://')) return undefined;
    return { inline_keyboard: [[{ text: 'Відкрити в адмінці', url: `${frontend}/uk/admin/${page}` }]] };
  }

  // Raw Bot API call for the interactive bot. Rejects on HTTP/Telegram errors (without the URL,
  // which holds the token); callers decide whether that matters.
  async api(
    method: string,
    payload: Record<string, unknown>,
    timeoutMs = TIMEOUT_MS,
    cancel?: AbortSignal,
  ): Promise<any> {
    const token = this.config.get<string>('TELEGRAM_BOT_TOKEN');
    if (!token) throw new Error('TELEGRAM_BOT_TOKEN not set');
    // Timeout plus an optional caller cancel (shutdown), without AbortSignal.any (Node 20.3+ only).
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const onCancel = () => ctrl.abort();
    cancel?.addEventListener('abort', onCancel);
    if (cancel?.aborted) ctrl.abort();
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: ctrl.signal,
      });
      const body = await res.text();
      if (!res.ok) throw new Error(`Telegram ${method} failed: ${res.status} ${body.slice(0, 300)}`);
      return JSON.parse(body).result;
    } finally {
      clearTimeout(timer);
      cancel?.removeEventListener('abort', onCancel);
    }
  }

  adminButtonFor(page: string) {
    return this.adminButton(page);
  }

  private underRateLimit(): boolean {
    const now = Date.now();
    if (now - this.windowStart >= 60_000) {
      this.windowStart = now;
      this.sentInWindow = 0;
    }
    if (this.sentInWindow >= MAX_PER_MINUTE) {
      this.skipped++;
      return false;
    }
    this.sentInWindow++;
    return true;
  }

  private send(body: string, adminPage: string): void {
    const token = this.config.get<string>('TELEGRAM_BOT_TOKEN');
    const chatId = this.config.get<string>('TELEGRAM_CHAT_ID');
    if (!token || !chatId) {
      if (!this.warnedDisabled) {
        this.logger.warn('TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID not set: new-request notifications are off');
        this.warnedDisabled = true;
      }
      return;
    }
    if (!this.underRateLimit()) return;

    let text = body;
    if (this.skipped > 0) {
      text = `⚠️ Ще ${this.skipped} заявок прийшло без сповіщення (забагато за хвилину), див. адмінку\n\n${body}`;
      this.skipped = 0;
    }

    fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        disable_web_page_preview: true,
        reply_markup: this.adminButton(adminPage),
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
      .then(async (res) => {
        // Telegram's error body never echoes the token, but the URL would: don't log the URL.
        const body = await res.text();
        if (!res.ok) this.logger.error(`Telegram notification failed: ${res.status} ${body.slice(0, 300)}`);
      })
      .catch((err: unknown) => {
        this.logger.error(`Telegram notification failed: ${err instanceof Error ? err.name : 'unknown error'}`);
      });
  }
}
