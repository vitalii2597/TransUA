import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { PHONE } from '../common/transforms';
import { TelegramService, DIRECTION_LABEL, clean, day, runLabel } from './telegram.service';

type Direction = 'TO_NORWAY' | 'TO_UKRAINE';
type Flow = 'parcel' | 'booking';
type StepKind = 'run' | 'direction' | 'text' | 'phone' | 'passengers';

interface Step {
  key: string;
  kind: StepKind;
  prompt: string;
  optional?: boolean;
  max?: number;
}

interface Session {
  flow: Flow;
  step: number;
  data: Record<string, string | number | null>;
  expires: number;
  // Goes into every wizard button, so a tap on a button from an older wizard is ignored
  // instead of acting on the current one.
  nonce: string;
}

// Same limits as the public DTOs, so a staff-entered request looks like a website one.
const FLOWS: Record<Flow, { title: string; steps: Step[] }> = {
  parcel: {
    title: '📦 Нова заявка на посилку',
    steps: [
      { key: 'scheduleRunId', kind: 'run', prompt: 'Обери рейс:' },
      { key: 'direction', kind: 'direction', prompt: 'Напрямок:' },
      { key: 'senderName', kind: 'text', prompt: "Ім'я відправника:", max: 100 },
      { key: 'phone', kind: 'phone', prompt: 'Телефон:' },
      { key: 'extraPhone', kind: 'phone', prompt: 'Додатковий телефон:', optional: true },
      { key: 'pickupAddress', kind: 'text', prompt: 'Адреса забору:', max: 300 },
      { key: 'comment', kind: 'text', prompt: 'Коментар:', optional: true, max: 500 },
    ],
  },
  booking: {
    title: '🚌 Нова заявка на місце',
    steps: [
      { key: 'scheduleRunId', kind: 'run', prompt: 'Обери рейс:' },
      { key: 'direction', kind: 'direction', prompt: 'Напрямок:' },
      { key: 'contactName', kind: 'text', prompt: "Ім'я:", max: 100 },
      { key: 'phone', kind: 'phone', prompt: 'Телефон:' },
      { key: 'passengers', kind: 'passengers', prompt: 'Скільки пасажирів?' },
      { key: 'fromCity', kind: 'text', prompt: 'Звідки (місто):', max: 100 },
      { key: 'toCity', kind: 'text', prompt: 'Куди (місто):', max: 100 },
      { key: 'comment', kind: 'text', prompt: 'Коментар:', optional: true, max: 500 },
    ],
  },
};

const SESSION_TTL_MS = 30 * 60_000;
const MENU = {
  inline_keyboard: [
    [{ text: '📦 Нова посилка', callback_data: 'flow:parcel' }],
    [{ text: '🚌 Нове місце', callback_data: 'flow:booking' }],
  ],
};

// Same normalisation as the public DTOs (common/transforms.ts).
function normPhone(v: string): string {
  return v.replace(/[\s\-().]/g, '').replace(/^00/, '+');
}

// Lets staff add requests that came by phone/Viber straight from Telegram, step by step.
// Telegram calls POST /api/telegram/webhook; only updates carrying our secret header AND from an
// allowed person (see isAllowed) are acted on. Wizard state lives in memory (one API instance): a restart
// mid-wizard just means starting that request again.
@Injectable()
export class TelegramBotService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(TelegramBotService.name);
  private sessions = new Map<string, Session>();
  private polling = false;
  private stopped = false;
  private pollAbort = new AbortController();
  private readonly bootedAt = Math.floor(Date.now() / 1000);

  constructor(
    private config: ConfigService,
    private prisma: PrismaService,
    private telegram: TelegramService,
  ) {}

  // Derived from the bot token, so there's no extra env var to set: only someone who knows the
  // token (us, and Telegram) can produce it. Telegram allows [A-Za-z0-9_-], up to 256 chars.
  webhookSecret(): string | null {
    const token = this.config.get<string>('TELEGRAM_BOT_TOKEN');
    if (!token || !this.config.get<string>('TELEGRAM_CHAT_ID')) return null;
    return createHash('sha256').update(`transua-webhook:${token}`).digest('hex');
  }

  checkSecret(given: string | undefined): boolean {
    const expected = this.webhookSecret();
    if (!expected || typeof given !== 'string') return false;
    const a = Buffer.from(given);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  // Registers the webhook on every boot (idempotent). Never blocks or fails startup.
  onApplicationBootstrap() {
    const secret = this.webhookSecret();
    if (!secret) return;
    const badIds = (this.config.get<string>('TELEGRAM_STAFF_IDS') ?? '')
      .split(',')
      .map((id) => id.trim())
      .filter((id) => id && !/^\d+$/.test(id));
    if (badIds.length) {
      this.logger.warn(`TELEGRAM_STAFF_IDS must be numeric user ids; ignored: ${badIds.join(', ')}`);
    }
    // setWebhook is last-caller-wins: a Railway preview/staging deploy that inherits the token must
    // not steal the bot from production, so Railway's own domain is used only in production.
    const explicit = this.config.get<string>('API_PUBLIC_URL');
    const railway =
      this.config.get<string>('RAILWAY_ENVIRONMENT_NAME') === 'production'
        ? this.config.get<string>('RAILWAY_PUBLIC_DOMAIN')
        : undefined;
    const base = (explicit || (railway ? `https://${railway}` : '')).replace(/\/+$/, '');
    const commands = () =>
      this.telegram.api('setMyCommands', {
        commands: [
          { command: 'posylka', description: 'Додати заявку на посилку' },
          { command: 'misce', description: 'Додати заявку на місце' },
          { command: 'cancel', description: 'Скасувати поточну заявку' },
        ],
        // The wizard only works in private chats, so don't advertise it in the team group.
        scope: { type: 'all_private_chats' },
      });

    // No public https address (e.g. running on your own computer): Telegram can't call us, so we
    // ask it for new messages ourselves (long polling). Same handling, same staff checks.
    if (!base.startsWith('https://')) {
      // A Railway preview/staging copy must never take the bot away from production by polling.
      const railwayEnv = this.config.get<string>('RAILWAY_ENVIRONMENT_NAME');
      if (railwayEnv && railwayEnv !== 'production') {
        this.logger.warn(`Telegram bot: send-only on Railway environment "${railwayEnv}"`);
        return;
      }
      // The command list is cosmetic: its failure must not keep the bot deaf.
      commands().catch((err: unknown) => this.logger.warn(err instanceof Error ? err.message : 'setMyCommands failed'));
      this.logger.log('Telegram bot: no public https URL, receiving messages by polling');
      this.polling = true;
      void this.pollLoop();
      return;
    }

    const url = `${base}/api/telegram/webhook`;
    this.telegram
      .api('setWebhook', { url, secret_token: secret, allowed_updates: ['message', 'callback_query'] })
      .then(commands)
      .then(() => this.logger.log(`Telegram webhook set to ${url}`))
      .catch((err: unknown) => this.logger.error(err instanceof Error ? err.message : 'Telegram setWebhook failed'));
  }

  // Runs on app.close() (Nest calls it on SIGTERM/SIGINT only with enableShutdownHooks, which
  // main.ts doesn't use; a killed process simply stops polling).
  onApplicationShutdown() {
    this.stopped = true;
    this.polling = false;
    this.pollAbort.abort();
  }

  // Long polling: one getUpdates call waits up to 25s for new messages. Never throws; on errors
  // (no internet, a second copy of the app polling the same bot = 409) it waits and retries.
  private async pollLoop() {
    let offset = 0;
    let lastError = '';
    let webhookCleared = false;
    while (this.polling && !this.stopped) {
      try {
        // getUpdates is refused while a webhook is set. Retried here with the same back-off.
        if (!webhookCleared) {
          await this.telegram.api('deleteWebhook', {}, undefined, this.pollAbort.signal);
          webhookCleared = true;
        }
        const updates: any[] = await this.telegram.api(
          'getUpdates',
          { offset, timeout: 25, allowed_updates: ['message', 'callback_query'] },
          35_000,
          this.pollAbort.signal,
        );
        lastError = '';
        for (const update of updates ?? []) {
          if (this.stopped) return;
          offset = Math.max(offset, Number(update.update_id) + 1);
          // Typed while the app was off: the wizard state is gone, so answering each old line
          // with "Що додати?" would only be noise.
          const sentAt = Number(update.message?.date ?? 0);
          if (sentAt && sentAt < this.bootedAt - 120) continue;
          await this.handleUpdate(update).catch((err: unknown) =>
            this.logger.error(`Telegram update failed: ${err instanceof Error ? err.message : err}`),
          );
        }
      } catch (err) {
        if (this.stopped) return;
        const message = err instanceof Error ? err.message : 'unknown error';
        // Log each distinct problem once, not every 5 seconds.
        if (message !== lastError) this.logger.error(`Telegram polling: ${message}`);
        lastError = message;
        await new Promise((r) => setTimeout(r, 5000));
      }
    }
  }

  async handleUpdate(update: any): Promise<void> {
    const cb = update?.callback_query;
    const msg = cb ? cb.message : update?.message;
    const chatId = msg?.chat?.id;
    const from = cb ? cb.from : msg?.from;
    // Anyone can find the bot and write to it: everyone who isn't staff is ignored silently.
    if (chatId === undefined || !from || from.is_bot || !this.isAllowed(chatId, msg?.chat?.type, from.id)) return;

    // Bots in groups only see commands (privacy mode), so the step-by-step answers would never
    // arrive: the wizard runs in private chats only, the group gets the alerts.
    if (msg?.chat?.type !== 'private') {
      if (cb) await this.telegram.api('answerCallbackQuery', { callback_query_id: cb.id }).catch(() => undefined);
      const isCommand = typeof msg?.text === 'string' && msg.text.trim().startsWith('/');
      if (cb || isCommand) {
        const hasStaffList = !!this.config.get<string>('TELEGRAM_STAFF_IDS')?.trim();
        await this.say(
          chatId,
          hasStaffList
            ? 'Заявки додаються в особистому чаті з ботом: відкрий бота й натисни Start.'
            : 'Щоб додавати заявки, впиши свій Telegram id у TELEGRAM_STAFF_IDS на сервері, потім пиши боту в особисті.',
        );
      }
      return;
    }

    const key = `${chatId}:${from.id}`;
    if (cb) {
      await this.telegram.api('answerCallbackQuery', { callback_query_id: cb.id }).catch(() => undefined);
      await this.onButton(key, chatId, String(cb.data ?? ''));
    } else if (typeof msg.text === 'string') {
      await this.onText(key, chatId, msg.text);
    }
  }

  // TELEGRAM_STAFF_IDS set: only those people may use the bot, in the alerts chat (e.g. the team
  // group, where it only points them to a private chat) or in their own private chat with the bot.
  // Not set: only the alerts chat (then a private chat id), anyone in it.
  private isAllowed(chatId: number, chatType: string | undefined, userId: number): boolean {
    const alertsChat = String(this.config.get<string>('TELEGRAM_CHAT_ID') ?? '');
    const staff = (this.config.get<string>('TELEGRAM_STAFF_IDS') ?? '')
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean);
    if (!staff.length) return String(chatId) === alertsChat;
    if (!staff.includes(String(userId))) return false;
    return String(chatId) === alertsChat || (chatType === 'private' && String(chatId) === String(userId));
  }

  private say(chatId: number, text: string, reply_markup?: unknown) {
    return this.telegram.api('sendMessage', { chat_id: chatId, text, reply_markup, disable_web_page_preview: true });
  }

  private session(key: string): Session | undefined {
    const s = this.sessions.get(key);
    if (s && s.expires < Date.now()) {
      this.sessions.delete(key);
      return undefined;
    }
    return s;
  }

  private async onText(key: string, chatId: number, raw: string) {
    const text = raw.trim();
    const command = text.startsWith('/') ? text.split(/[\s@]/)[0].toLowerCase() : null;
    if (command === '/posylka') return this.start(key, chatId, 'parcel');
    if (command === '/misce') return this.start(key, chatId, 'booking');
    if (command === '/cancel') {
      this.sessions.delete(key);
      return this.say(chatId, 'Скасовано. Що додати?', MENU);
    }
    const s = this.session(key);
    if (command || !s) return this.say(chatId, 'Що додати?', MENU);

    const step = FLOWS[s.flow].steps[s.step];
    if (!step) return this.say(chatId, 'Натисни «Зберегти» або «Скасувати» вище.');
    const value = this.parse(step, text);
    if (value === undefined) return this.say(chatId, this.hint(step));
    s.data[step.key] = value;
    return this.advance(key, chatId, s);
  }

  // If the next prompt can't be sent, step back: otherwise the next answer would fill a field
  // staff were never asked for.
  private async advance(key: string, chatId: number, s: Session) {
    s.step++;
    try {
      await this.next(key, chatId, s);
    } catch (err) {
      s.step--;
      throw err;
    }
  }

  private async onButton(key: string, chatId: number, data: string) {
    if (data === 'flow:parcel') return this.start(key, chatId, 'parcel');
    if (data === 'flow:booking') return this.start(key, chatId, 'booking');
    const [kind, nonce, arg] = data.split(':');
    const s = this.session(key);
    // A button from an older (finished or cancelled) wizard: never act on the current one.
    if (!s || nonce !== s.nonce) return this.say(chatId, 'Ця кнопка вже неактуальна. Що додати?', MENU);
    if (kind === 'cancel') {
      this.sessions.delete(key);
      return this.say(chatId, 'Скасовано. Що додати?', MENU);
    }
    if (kind === 'save') return this.save(key, chatId, s);

    const idx = s.step;
    const step = FLOWS[s.flow].steps[idx];
    if (!step) return;
    if (kind === 'skip' && step.optional) s.data[step.key] = null;
    else if (kind === 'run' && step.kind === 'run') {
      const run = await this.prisma.scheduleRun.findUnique({ where: { id: arg } });
      // Telegram may deliver a double tap in parallel: only the first one may advance the step.
      if (s.step !== idx || this.sessions.get(key) !== s) return;
      if (!run) return this.say(chatId, 'Рейс не знайдено, обери ще раз.');
      s.data[step.key] = run.id;
    } else if (kind === 'dir' && step.kind === 'direction' && (arg === 'TO_NORWAY' || arg === 'TO_UKRAINE')) {
      s.data[step.key] = arg;
    } else if (kind === 'pax' && step.kind === 'passengers') {
      const n = Number(arg);
      if (!Number.isInteger(n) || n < 1 || n > 8) return;
      s.data[step.key] = n;
    } else {
      return; // a button from an earlier step of this wizard
    }
    return this.advance(key, chatId, s);
  }

  private start(key: string, chatId: number, flow: Flow) {
    const s: Session = { flow, step: 0, data: {}, expires: Date.now() + SESSION_TTL_MS, nonce: randomBytes(4).toString('hex') };
    this.sessions.set(key, s);
    return this.next(key, chatId, s, FLOWS[flow].title);
  }

  private async next(key: string, chatId: number, s: Session, header?: string) {
    s.expires = Date.now() + SESSION_TTL_MS;
    // callback_data max is 64 bytes: "run:" + 8-char nonce + ":" + 36-char uuid = 49.
    const cb = (kind: string, arg = '') => `${kind}:${s.nonce}:${arg}`;
    const cancelRow = [{ text: '✖️ Скасувати', callback_data: cb('cancel') }];
    const step = FLOWS[s.flow].steps[s.step];
    if (!step) return this.say(chatId, await this.summary(s), {
      inline_keyboard: [[{ text: '✅ Зберегти', callback_data: cb('save') }, cancelRow[0]]],
    });

    const prompt = header ? `${header}\n\n${step.prompt}` : step.prompt;
    if (step.kind === 'run') {
      const today = new Date();
      today.setUTCHours(0, 0, 0, 0);
      const runs = await this.prisma.scheduleRun.findMany({
        where: { returnDate: { gte: today } },
        orderBy: { parcelsDate: 'asc' },
        take: 8,
      });
      if (!runs.length) {
        this.sessions.delete(key);
        return this.say(chatId, 'Немає майбутніх рейсів. Спочатку додай рейс в адмінці.');
      }
      return this.say(chatId, prompt, {
        inline_keyboard: [
          ...runs.map((r) => [{ text: `${runLabel(r)} (посилки ${day(r.parcelsDate)})`, callback_data: cb('run', r.id) }]),
          cancelRow,
        ],
      });
    }
    if (step.kind === 'direction') {
      return this.say(chatId, prompt, {
        inline_keyboard: [
          [{ text: DIRECTION_LABEL.TO_NORWAY, callback_data: cb('dir', 'TO_NORWAY') }],
          [{ text: DIRECTION_LABEL.TO_UKRAINE, callback_data: cb('dir', 'TO_UKRAINE') }],
          cancelRow,
        ],
      });
    }
    if (step.kind === 'passengers') {
      const row = (from: number) =>
        [0, 1, 2, 3].map((i) => ({ text: String(from + i), callback_data: cb('pax', String(from + i)) }));
      return this.say(chatId, prompt, { inline_keyboard: [row(1), row(5), cancelRow] });
    }
    const buttons = step.optional ? [[{ text: 'Пропустити', callback_data: cb('skip') }], cancelRow] : [cancelRow];
    return this.say(chatId, prompt, { inline_keyboard: buttons });
  }

  // undefined = invalid input; the step's hint is sent back.
  private parse(step: Step, text: string): string | number | null | undefined {
    if (step.kind === 'phone') {
      const phone = normPhone(text);
      return PHONE.test(phone) ? phone : undefined;
    }
    if (step.kind === 'passengers') {
      const n = Number(text);
      return Number.isInteger(n) && n >= 1 && n <= 8 ? n : undefined;
    }
    if (step.kind === 'text') {
      const value = text.replace(/(?![\n])[\p{Cc}\p{Cf}]/gu, '').trim();
      return value && value.length <= (step.max ?? 100) ? value : undefined;
    }
    return undefined; // run/direction are buttons only
  }

  private hint(step: Step): string {
    if (step.kind === 'phone') return 'Не схоже на телефон. Приклад: +380501234567 або +4791234567';
    if (step.kind === 'passengers') return 'Напиши число від 1 до 8 або натисни кнопку.';
    if (step.kind === 'text') return `Напиши текст до ${step.max ?? 100} символів.`;
    return 'Натисни одну з кнопок вище.';
  }

  private async summary(s: Session): Promise<string> {
    const d = s.data;
    const run = await this.prisma.scheduleRun.findUnique({ where: { id: String(d.scheduleRunId) } });
    const lines = [
      `${FLOWS[s.flow].title}, перевір:`,
      `Рейс: ${run ? runLabel(run) : '?'}`,
      `Напрямок: ${DIRECTION_LABEL[d.direction as Direction]}`,
    ];
    if (s.flow === 'parcel') {
      lines.push(`Ім'я: ${clean(String(d.senderName))}`, `Телефон: ${d.phone}`);
      if (d.extraPhone) lines.push(`Дод. телефон: ${d.extraPhone}`);
      lines.push(`Адреса забору: ${clean(String(d.pickupAddress))}`);
    } else {
      lines.push(
        `Ім'я: ${clean(String(d.contactName))}`,
        `Телефон: ${d.phone}`,
        `Пасажирів: ${d.passengers}`,
        `Маршрут: ${clean(String(d.fromCity))} → ${clean(String(d.toCity))}`,
      );
    }
    if (d.comment) lines.push(`Коментар: ${clean(String(d.comment))}`);
    return lines.join('\n');
  }

  private async save(key: string, chatId: number, s: Session) {
    if (s.step < FLOWS[s.flow].steps.length || !s.data.scheduleRunId || !s.data.direction) return;
    // Remove first, so a double tap on "Зберегти" can't store the request twice.
    this.sessions.delete(key);
    const d = s.data;
    let alertGroup: () => void;
    try {
      if (s.flow === 'parcel') {
        const { scheduleRun, ...request } = await this.prisma.parcelRequest.create({
          include: { scheduleRun: true },
          data: {
            scheduleRunId: String(d.scheduleRunId),
            direction: d.direction as Direction,
            senderName: String(d.senderName),
            phone: String(d.phone),
            extraPhone: d.extraPhone ? String(d.extraPhone) : null,
            pickupAddress: String(d.pickupAddress),
            comment: d.comment ? String(d.comment) : null,
          },
        });
        alertGroup = () => this.telegram.notifyParcelRequest({ ...request, run: scheduleRun });
      } else {
        const { scheduleRun, ...request } = await this.prisma.bookingRequest.create({
          include: { scheduleRun: true },
          data: {
            scheduleRunId: String(d.scheduleRunId),
            direction: d.direction as Direction,
            contactName: String(d.contactName),
            phone: String(d.phone),
            passengers: Number(d.passengers),
            fromCity: String(d.fromCity),
            toCity: String(d.toCity),
            comment: d.comment ? String(d.comment) : null,
          },
        });
        alertGroup = () =>
          this.telegram.notifyBookingRequest({ ...request, contactName: request.contactName ?? '', run: scheduleRun });
      }
    } catch (err) {
      this.logger.error(`Telegram bot could not save a ${s.flow} request: ${err instanceof Error ? err.message : err}`);
      return this.say(chatId, '⚠️ Не вдалося зберегти (рейс могли видалити). Спробуй ще раз.', MENU);
    }
    // The team group sees staff-entered requests too, same alert as a website one. Skipped when the
    // alerts chat is this very chat (no group): the wizard's own summary is already there.
    if (String(chatId) !== String(this.config.get<string>('TELEGRAM_CHAT_ID') ?? '')) alertGroup();
    const page = s.flow === 'parcel' ? 'parcel-requests' : 'booking-requests';
    const button = this.telegram.adminButtonFor(page);
    return this.say(chatId, '✅ Збережено в базу.', {
      inline_keyboard: [...(button?.inline_keyboard ?? []), ...MENU.inline_keyboard],
    });
  }
}
