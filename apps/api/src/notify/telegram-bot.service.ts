import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { PHONE } from '../common/transforms';
import { TelegramService, DIRECTION_LABEL, clean, day, runLabel } from './telegram.service';
import { ListKind, buildListPages, buildRequestCard } from './telegram-lists';
import { PICKER_DAYS, addDays, dayButton, fromYmd, parseTypedDay, pickerStart, toYmd, utcDay } from './telegram-dates';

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
    [
      { text: '📋 Список посилок', callback_data: 'list:parcel' },
      { text: '📋 Список пасажирів', callback_data: 'list:booking' },
    ],
  ],
};
const MENU_PROMPT = 'Що робимо?';
// In the team group: lists only (adding a request needs a private chat, see handleUpdate).
const GROUP_MENU = { inline_keyboard: [MENU.inline_keyboard[2]] };
// Session-free list/card buttons, the only ones acted on in the group.
const GROUP_BUTTON = /^(list:(parcel|booking)$|lr:|lp:|lb:|ro:|rs:|rd:|rp:)/;
// List buttons carry no session: "lp"/"lb" + run id + page. Max 64 bytes: 3 + 36 + 1 + digits.
const LIST_PREFIX: Record<ListKind, string> = { parcel: 'lp', booking: 'lb' };
// Request card buttons, also session-free: "ro:p:<id>:<page>" opens one request, "rs:p:<id>:<N|C|X>:<page>"
// sets its status from the one the card showed (p = parcel, b = booking; page = the list page to go back
// to). Max 50 bytes, Telegram allows 64.
const KIND_CODE: Record<ListKind, string> = { parcel: 'p', booking: 'b' };
const STATUS_CODE = { N: 'NEW', C: 'CONFIRMED', X: 'CANCELLED' } as const;
type RequestStatus = (typeof STATUS_CODE)[keyof typeof STATUS_CODE];
const NUMBERS_PER_ROW = 5;
// Parcel pickup date, session-free too: "rd:<id>:<yyyymmdd|0>:<page>" opens the day picker at that week
// (0 = the run's pickup week), "rp:<id>:<yyyymmdd|0>:<page>" sets that day (0 = remove the date).
// Max 53 bytes.
const DAYS_PER_ROW = 4;
// In a private chat the picker also takes a typed "10.12" for a while.
const DATE_INPUT_TTL_MS = 10 * 60_000;

interface DateInput {
  id: string;
  page: number;
  expires: number;
}

// The Telegram user id part of a session key ("chatId:userId"), for the log.
function staffIdOf(key: string): string {
  return key.split(':')[1] ?? '?';
}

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
  // Which parcel a typed date is for, per private chat ("chatId:userId"): set by opening the picker.
  private dateInputs = new Map<string, DateInput>();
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
    const alertsChat = String(this.config.get<string>('TELEGRAM_CHAT_ID') ?? '');
    const commands = () =>
      this.telegram.api('setMyCommands', {
        commands: [
          { command: 'nova_posylka', description: 'Додати заявку на посилку' },
          { command: 'nove_misce', description: 'Додати заявку на місце' },
          { command: 'posylky', description: 'Список посилок по рейсу' },
          { command: 'pasazhyry', description: 'Список пасажирів по рейсу' },
          { command: 'cancel', description: 'Скасувати поточну заявку' },
        ],
        // The wizard only works in private chats, so don't advertise it in the team group.
        scope: { type: 'all_private_chats' },
      }).then(() =>
        // The team group (negative id) gets the lists only. Skipped when the alerts chat is a private
        // chat: a chat scope outranks all_private_chats and would hide the add commands there.
        this.isGroup(alertsChat) && this.config.get<string>('TELEGRAM_STAFF_IDS')?.trim()
          ? this.telegram.api('setMyCommands', {
              commands: [
                { command: 'posylky', description: 'Список посилок по рейсу' },
                { command: 'pasazhyry', description: 'Список пасажирів по рейсу' },
              ],
              scope: { type: 'chat', chat_id: alertsChat },
            })
          : undefined,
      );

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
      .then(() => this.logger.log(`Telegram webhook set to ${url}`))
      // Cosmetic, like in polling mode: its failure must not read as a webhook failure.
      .then(() => commands().catch((err: unknown) => this.logger.warn(err instanceof Error ? err.message : 'setMyCommands failed')))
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
          // with the menu would only be noise.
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

    const key = `${chatId}:${from.id}`;
    // Bots in groups only see commands (privacy mode), so the step-by-step answers would never
    // arrive: adding requests runs in private chats only. Lists and status buttons are commands and
    // button taps, which Telegram does deliver in groups, so those work in the team group too
    // (Vi's choice, 2026-12-11: the group is staff only).
    if (msg?.chat?.type !== 'private') {
      if (cb) await this.telegram.api('answerCallbackQuery', { callback_query_id: cb.id }).catch(() => undefined);
      const data = cb ? String(cb.data ?? '') : '';
      // Without TELEGRAM_STAFF_IDS anyone in the group would pass isAllowed, so group membership
      // would be the only guard on reading every request and changing statuses: then lists stay
      // private and the group only gets the pointer below.
      const hasStaffList = !!this.config.get<string>('TELEGRAM_STAFF_IDS')?.trim();
      if (hasStaffList && cb && GROUP_BUTTON.test(data)) return this.onButton(key, chatId, data, Number(msg?.message_id) || undefined);
      const command =
        typeof msg?.text === 'string' && msg.text.trim().startsWith('/')
          ? msg.text.trim().split(/[\s@]/)[0].toLowerCase()
          : null;
      if (hasStaffList && command === '/posylky') return this.listRuns(chatId, 'parcel');
      if (hasStaffList && command === '/pasazhyry') return this.listRuns(chatId, 'booking');
      if (cb || command) {
        if (hasStaffList) {
          await this.say(
            chatId,
            'Списки тут: /posylky, /pasazhyry. Додати заявку можна в особистому чаті з ботом: відкрий бота й натисни Start.',
            GROUP_MENU,
          );
        } else {
          await this.say(
            chatId,
            'Щоб дивитися списки й додавати заявки, впиши свій Telegram id у TELEGRAM_STAFF_IDS на сервері, потім пиши боту в особисті.',
          );
        }
      }
      return;
    }

    if (cb) {
      await this.telegram.api('answerCallbackQuery', { callback_query_id: cb.id }).catch(() => undefined);
      await this.onButton(key, chatId, String(cb.data ?? ''), Number(msg?.message_id) || undefined);
    } else if (typeof msg.text === 'string') {
      await this.onText(key, chatId, msg.text);
    }
  }

  // TELEGRAM_STAFF_IDS set: only those people may use the bot, in the alerts chat (e.g. the team
  // group, where it serves lists and status buttons only) or in their own private chat with the bot.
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

  private isGroup(chatId: number | string): boolean {
    return String(chatId).startsWith('-');
  }

  // The add buttons only work in a private chat: the group gets the lists-only menu.
  private menuFor(chatId: number) {
    return this.isGroup(chatId) ? GROUP_MENU : MENU;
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
    // Any command leaves the date input; a plain line may be the date staff were asked for.
    const dateInput = this.dateInput(key);
    if (command) this.dateInputs.delete(key);
    else if (dateInput) {
      const handled = await this.onTypedDate(key, chatId, dateInput, text);
      if (handled) return;
    }
    // /posylka and /misce are the old names, kept so typed habits still work; the menu shows
    // /nova_posylka and /nove_misce, which can't be mistaken for the /posylky list.
    if (command === '/nova_posylka' || command === '/posylka') return this.start(key, chatId, 'parcel');
    if (command === '/nove_misce' || command === '/misce') return this.start(key, chatId, 'booking');
    if (command === '/posylky') return this.listRuns(chatId, 'parcel');
    if (command === '/pasazhyry') return this.listRuns(chatId, 'booking');
    if (command === '/cancel') {
      this.sessions.delete(key);
      return this.say(chatId, 'Скасовано. ' + MENU_PROMPT, MENU);
    }
    const s = this.session(key);
    if (command || !s) return this.say(chatId, MENU_PROMPT, MENU);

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

  private async onButton(key: string, chatId: number, data: string, messageId?: number) {
    // Leaving the day picker any other way ends the typed date too: a later plain line (e.g. a wizard
    // answer like "12.12") must never land on that parcel.
    if (!data.startsWith('rd:')) this.dateInputs.delete(key);
    if (data === 'flow:parcel') return this.start(key, chatId, 'parcel');
    if (data === 'flow:booking') return this.start(key, chatId, 'booking');
    if (data === 'list:parcel' || data === 'list:booking') {
      // From the menu: a new message, so the one it hangs under (e.g. "Збережено") stays.
      return this.listRuns(chatId, data === 'list:parcel' ? 'parcel' : 'booking');
    }
    // "Інший рейс" under a list: replaces the list in place.
    if (data === 'lr:parcel' || data === 'lr:booking') {
      return this.listRuns(chatId, data === 'lr:parcel' ? 'parcel' : 'booking', messageId);
    }
    const list = /^(lp|lb):([0-9a-f-]{36}):(\d{1,4})$/.exec(data);
    if (list) return this.showList(chatId, list[1] === 'lp' ? 'parcel' : 'booking', list[2], Number(list[3]), messageId);
    const open = /^ro:([pb]):([0-9a-f-]{36}):(\d{1,4})$/.exec(data);
    if (open) return this.showRequest(chatId, open[1] === 'p' ? 'parcel' : 'booking', open[2], Number(open[3]), messageId);
    const set = /^rs:([pb]):([0-9a-f-]{36}):([NCX]):([NCX]):(\d{1,4})$/.exec(data);
    const picker = /^rd:([0-9a-f-]{36}):(\d{8}|0):(\d{1,4})$/.exec(data);
    if (picker) return this.showDatePicker(key, chatId, picker[1], picker[2], Number(picker[3]), messageId);
    const pick = /^rp:([0-9a-f-]{36}):(\d{8}|0):(\d{1,4})$/.exec(data);
    if (pick) {
      const date = pick[2] === '0' ? null : fromYmd(pick[2]);
      if (pick[2] !== '0' && !date) return;
      this.dateInputs.delete(key);
      return this.setPickupDate(chatId, staffIdOf(key), pick[1], date, Number(pick[3]), messageId);
    }
    if (set) {
      const kind = set[1] === 'p' ? 'parcel' : 'booking';
      const code = (c: string) => STATUS_CODE[c as keyof typeof STATUS_CODE];
      return this.setStatus(chatId, staffIdOf(key), kind, set[2], code(set[3]), code(set[4]), Number(set[5]), messageId);
    }
    const [kind, nonce, arg] = data.split(':');
    const s = this.session(key);
    // A button from an older (finished or cancelled) wizard: never act on the current one.
    if (!s || nonce !== s.nonce) return this.say(chatId, 'Ця кнопка вже неактуальна. ' + MENU_PROMPT, MENU);
    if (kind === 'cancel') {
      this.sessions.delete(key);
      return this.say(chatId, 'Скасовано. ' + MENU_PROMPT, MENU);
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
    this.dateInputs.delete(key);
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

  // Sends a new message, or replaces the one whose button was tapped (paging stays in one message).
  private async show(chatId: number, text: string, reply_markup: unknown, messageId?: number) {
    if (messageId) {
      try {
        return await this.telegram.api('editMessageText', {
          chat_id: chatId,
          message_id: messageId,
          text,
          reply_markup,
          disable_web_page_preview: true,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : '';
        // "Оновити" with nothing changed: the message is already right.
        if (message.includes('message is not modified')) return;
        // Only when Telegram refused the edit (e.g. the message was deleted) send a fresh copy. On a
        // timeout the edit may well have gone through, and a second copy would only confuse.
        if (!message.includes('failed: 400')) throw err;
      }
    }
    return this.say(chatId, text, reply_markup);
  }

  // Step 1 of a list: pick the run. Underway and upcoming runs, plus ones back within the last week.
  private async listRuns(chatId: number, kind: ListKind, messageId?: number) {
    const since = new Date();
    since.setUTCHours(0, 0, 0, 0);
    since.setUTCDate(since.getUTCDate() - 7);
    const open = { status: { not: 'CANCELLED' as const } };
    const runs = await this.prisma.scheduleRun.findMany({
      where: { returnDate: { gte: since } },
      orderBy: { parcelsDate: 'asc' },
      take: 8,
      include: { _count: { select: { parcelRequests: { where: open }, bookingRequests: { where: open } } } },
    });
    const title = kind === 'parcel' ? '📦 Список посилок' : '🚌 Список пасажирів';
    if (!runs.length) return this.show(chatId, `${title}

Немає актуальних рейсів.`, this.menuFor(chatId), messageId);
    return this.show(
      chatId,
      `${title}

Обери рейс (у дужках кількість заявок):`,
      {
        inline_keyboard: [
          ...runs.map((r) => [
            {
              text:
                kind === 'parcel'
                  ? `${runLabel(r)}, посилки ${day(r.parcelsDate).slice(0, 5)} (${r._count.parcelRequests})`
                  : `${runLabel(r)}, виїзд ${day(r.passengersDate).slice(0, 5)} (${r._count.bookingRequests})`,
              callback_data: `${LIST_PREFIX[kind]}:${r.id}:0`,
            },
          ]),
        ],
      },
      messageId,
    );
  }

  // Step 2: the list itself, one page per message, with ◀ ▶ to page through in place.
  private async showList(chatId: number, kind: ListKind, runId: string, page: number, messageId?: number) {
    const run = await this.prisma.scheduleRun.findUnique({ where: { id: runId } });
    if (!run) return this.show(chatId, 'Рейс не знайдено (могли видалити).', this.menuFor(chatId), messageId);
    const open = { scheduleRunId: runId, status: { not: 'CANCELLED' as const } };
    const gone = { scheduleRunId: runId, status: 'CANCELLED' as const };
    const [rows, cancelled] =
      kind === 'parcel'
        ? await Promise.all([
            this.prisma.parcelRequest.findMany({ where: open }),
            this.prisma.parcelRequest.count({ where: gone }),
          ])
        : await Promise.all([
            this.prisma.bookingRequest.findMany({
              where: open,
              include: { user: { select: { firstName: true, lastName: true } } },
            }),
            this.prisma.bookingRequest.count({ where: gone }),
          ]);
    const pages = buildListPages(kind, run, rows, cancelled);
    // The list may have shrunk since the button was drawn.
    const p = Math.min(Math.max(page, 0), pages.length - 1);
    const cb = (n: number) => `${LIST_PREFIX[kind]}:${run.id}:${n}`;
    const nav = [];
    if (p > 0) nav.push({ text: '◀ Назад', callback_data: cb(p - 1) });
    if (p < pages.length - 1) nav.push({ text: 'Далі ▶', callback_data: cb(p + 1) });
    // One button per request on this page, labelled with its number in the list: opens its card.
    const { ids, first } = pages[p];
    const numbers = ids.map((id, i) => ({
      text: String(first + i),
      callback_data: `ro:${KIND_CODE[kind]}:${id}:${p}`,
    }));
    const numberRows = [];
    for (let i = 0; i < numbers.length; i += NUMBERS_PER_ROW) numberRows.push(numbers.slice(i, i + NUMBERS_PER_ROW));
    const admin = this.telegram.adminButtonFor(kind === 'parcel' ? 'parcel-requests' : 'booking-requests');
    return this.show(
      chatId,
      pages[p].text,
      {
        inline_keyboard: [
          ...numberRows,
          ...(nav.length ? [nav] : []),
          [
            { text: '🔄 Оновити', callback_data: cb(p) },
            { text: '↩ Інший рейс', callback_data: `lr:${kind}` },
          ],
          ...(admin?.inline_keyboard ?? []),
        ],
      },
      messageId,
    );
  }

  private findRequest(kind: ListKind, id: string) {
    return kind === 'parcel'
      ? this.prisma.parcelRequest.findUnique({ where: { id }, include: { scheduleRun: true } })
      : this.prisma.bookingRequest.findUnique({
          where: { id },
          include: { scheduleRun: true, user: { select: { firstName: true, lastName: true } } },
        });
  }

  // One request with buttons to change its status, drawn in place of the list (◀ back to the same page).
  // Status buttons depend on the current status; a cancelled one can be brought back with one tap, so
  // a mistaken "Скасувати" needs no confirmation step.
  private async showRequest(chatId: number, kind: ListKind, id: string, page: number, messageId?: number, note?: string) {
    const r = await this.findRequest(kind, id);
    if (!r) {
      return this.show(chatId, 'Заявку не знайдено (її могли видалити в адмінці).', {
        inline_keyboard: [[{ text: '↩ До рейсів', callback_data: `lr:${kind}` }]],
      }, messageId);
    }
    const k = KIND_CODE[kind];
    const shown = (Object.keys(STATUS_CODE) as (keyof typeof STATUS_CODE)[]).find((c) => STATUS_CODE[c] === r.status);
    const set = (code: keyof typeof STATUS_CODE) => `rs:${k}:${r.id}:${shown}:${code}:${page}`;
    const confirm = { text: kind === 'parcel' ? '✅ Записати' : '✅ Підтвердити', callback_data: set('C') };
    const cancel = { text: '✖️ Скасувати', callback_data: set('X') };
    const statusRow =
      r.status === 'NEW'
        ? [confirm, cancel]
        : r.status === 'CONFIRMED'
          ? [{ text: '🆕 Повернути в нові', callback_data: set('N') }, cancel]
          : [{ text: '↩ Відновити (як нову)', callback_data: set('N') }];
    const card = buildRequestCard(kind, r.scheduleRun, r);
    // "Записали на 10/12": for a parcel the date is the usual way to confirm it, so it comes first.
    const pickup = 'pickupDate' in r && r.pickupDate;
    // An archived (anonymized) request is read-only: no contact left to call, nothing to reopen.
    const archived = r.anonymizedAt !== null;
    const dateRow =
      kind === 'parcel' && r.status !== 'CANCELLED' && !archived
        ? [[{
            text: r.status === 'NEW' ? '📅 Записати на дату' : pickup ? '📅 Змінити дату забору' : '📅 Вказати дату забору',
            callback_data: `rd:${r.id}:0:${page}`,
          }]]
        : [];
    return this.show(chatId, note ? `${note}\n\n${card}` : card, {
      inline_keyboard: [
        ...dateRow,
        ...(archived ? [] : [statusRow]),
        [{ text: '📋 До списку', callback_data: `${LIST_PREFIX[kind]}:${r.scheduleRunId}:${page}` }],
      ],
    }, messageId);
  }

  private async setStatus(
    chatId: number,
    staffId: string,
    kind: ListKind,
    id: string,
    was: RequestStatus,
    status: RequestStatus,
    page: number,
    messageId?: number,
  ) {
    // Only if the status is still the one the card showed: a colleague may have changed it from
    // another card or the admin panel meanwhile, and an old card must not silently undo that.
    // A deleted request matches nothing too; the redraw below then says it's gone.
    const where = { id, status: was, anonymizedAt: null };
    const { count } =
      kind === 'parcel'
        ? await this.prisma.parcelRequest.updateMany({ where, data: { status } })
        : await this.prisma.bookingRequest.updateMany({ where, data: { status } });
    // Ids only: no customer data in the log.
    if (count) this.logger.log(`Telegram staff ${staffId} set ${kind} request ${id} to ${status}`);
    const note = count || was === status ? undefined : '⚠️ Статус уже хтось змінив. Ось актуальний, глянь і натисни ще раз, якщо треба.';
    return this.showRequest(chatId, kind, id, page, messageId, note);
  }

  private dateInput(key: string): DateInput | undefined {
    const d = this.dateInputs.get(key);
    if (d && d.expires < Date.now()) {
      this.dateInputs.delete(key);
      return undefined;
    }
    return d;
  }

  // A week of day buttons for one parcel request, drawn in place of its card. ◀ ▶ move by a week.
  private async showDatePicker(key: string, chatId: number, id: string, week: string, page: number, messageId?: number) {
    const r = await this.prisma.parcelRequest.findUnique({ where: { id }, include: { scheduleRun: true } });
    if (!r) {
      return this.show(chatId, 'Заявку не знайдено (її могли видалити в адмінці).', {
        inline_keyboard: [[{ text: '↩ До рейсів', callback_data: 'lr:parcel' }]],
      }, messageId);
    }
    const start = (week !== '0' && fromYmd(week)) || pickerStart(r.scheduleRun, r.direction, r.pickupDate);
    const current = r.pickupDate ? toYmd(r.pickupDate) : null;
    const today = toYmd(new Date());
    const days = Array.from({ length: PICKER_DAYS }, (_, i) => addDays(start, i)).map((d) => {
      const ymd = toYmd(d);
      const mark = ymd === current ? '✅ ' : ymd === today ? '• ' : '';
      return { text: `${mark}${dayButton(d)}`, callback_data: `rp:${r.id}:${ymd}:${page}` };
    });
    const dayRows = [];
    for (let i = 0; i < days.length; i += DAYS_PER_ROW) dayRows.push(days.slice(i, i + DAYS_PER_ROW));
    const isPrivate = !this.isGroup(chatId);
    if (isPrivate) this.dateInputs.set(key, { id: r.id, page, expires: Date.now() + DATE_INPUT_TTL_MS });
    const name = clean(r.senderName).slice(0, 60) || '?';
    const where = r.direction === 'TO_NORWAY' ? 'в Україні' : 'у Норвегії';
    const lines = [
      `📅 Дата забору ${where}`,
      `${name}, ${runLabel(r.scheduleRun)}`,
      r.pickupDate ? `Зараз: ${dayButton(r.pickupDate)}` : 'Зараз дати немає.',
      '',
      isPrivate
        ? 'Натисни день або просто напиши дату, наприклад 10.12'
        : 'Натисни день. Інший тиждень: стрілки ◀ ▶.',
    ];
    if (r.status === 'NEW') lines.push('Заявка стане «Записано».');
    return this.show(chatId, lines.join('\n'), {
      inline_keyboard: [
        ...dayRows,
        [
          { text: '◀ Тиждень', callback_data: `rd:${r.id}:${toYmd(addDays(start, -7))}:${page}` },
          { text: 'Тиждень ▶', callback_data: `rd:${r.id}:${toYmd(addDays(start, 7))}:${page}` },
        ],
        ...(r.pickupDate ? [[{ text: '🗑 Прибрати дату', callback_data: `rp:${r.id}:0:${page}` }]] : []),
        [{ text: '↩ Назад до заявки', callback_data: `ro:p:${r.id}:${page}` }],
      ],
    }, messageId);
  }

  // A plain line in a private chat after the picker was opened. false = not a date and a wizard is
  // running, so the line is the wizard's answer instead.
  private async onTypedDate(key: string, chatId: number, input: DateInput, text: string): Promise<boolean> {
    const r = await this.prisma.parcelRequest.findUnique({ where: { id: input.id }, include: { scheduleRun: true } });
    if (!r) {
      this.dateInputs.delete(key);
      return false;
    }
    const date = parseTypedDay(text, r.scheduleRun.parcelsDate);
    if (!date) {
      if (this.session(key)) return false;
      await this.say(chatId, 'Не схоже на дату. Напиши, наприклад, 10.12 або 10.12.2026, чи натисни день вище.');
      return true;
    }
    this.dateInputs.delete(key);
    await this.setPickupDate(chatId, staffIdOf(key), r.id, date, input.page);
    return true;
  }

  // Sets (or with null removes) a parcel's pickup date. Setting one on a new request also marks it
  // "Записано": that's what the date means to the customer ("Записали на 10/12").
  private async setPickupDate(chatId: number, staffId: string, id: string, date: Date | null, page: number, messageId?: number) {
    const day = date ? utcDay(date) : null;
    const found = await this.prisma.parcelRequest.findUnique({ where: { id }, select: { status: true, anonymizedAt: true } });
    if (!found || found.anonymizedAt) return this.showRequest(chatId, 'parcel', id, page, messageId);
    if (found.status === 'CANCELLED' && day) {
      return this.showRequest(chatId, 'parcel', id, page, messageId, '⚠️ Заявку скасовано, дату не змінено.');
    }
    // Only a request that is still new gets confirmed; a status a colleague set meanwhile stays.
    const confirmed = day
      ? (await this.prisma.parcelRequest.updateMany({ where: { id, status: 'NEW', anonymizedAt: null }, data: { pickupDate: day, status: 'CONFIRMED' } })).count
      : 0;
    const { count } = confirmed
      ? { count: confirmed }
      : await this.prisma.parcelRequest.updateMany({
          where: { id, anonymizedAt: null, ...(day ? { status: { not: 'CANCELLED' as const } } : {}) },
          data: { pickupDate: day },
        });
    // Ids only: no customer data in the log.
    if (count) this.logger.log(`Telegram staff ${staffId} set parcel request ${id} pickup date to ${day ? toYmd(day) : 'none'}`);
    const note = !count
      ? '⚠️ Дату не змінено: заявку щойно скасували або видалили.'
      : day
        ? `✅ Дата забору: ${dayButton(day)}${confirmed ? ', заявку записано' : ''}.`
        : '🗑 Дату забору прибрано.';
    return this.showRequest(chatId, 'parcel', id, page, messageId, note);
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
