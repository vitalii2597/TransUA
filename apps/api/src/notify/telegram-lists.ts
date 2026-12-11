import { DIRECTION_LABEL, RunInfo, clean, day, runLabel } from './telegram.service';

// Lists of a run's parcel / passenger requests for staff, read on a phone in the bot's private
// chat. Plain text only (no parse_mode), so customer text can't inject formatting; every field
// goes through clean() (one line, no control/bidi chars) and is shortened further here.

type Direction = 'TO_NORWAY' | 'TO_UKRAINE';
type Status = 'NEW' | 'CONFIRMED' | 'CANCELLED';
export type ListKind = 'parcel' | 'booking';

export interface ParcelRow {
  id: string;
  direction: Direction;
  status: Status;
  senderName: string;
  phone: string;
  extraPhone: string | null;
  pickupAddress: string;
  pickupDate: Date | null;
  comment: string | null;
  createdAt: Date;
}

export interface BookingRow {
  id: string;
  direction: Direction;
  status: Status;
  // Null only on old account-linked requests: the account's name is used instead.
  contactName: string | null;
  user?: { firstName: string; lastName: string } | null;
  passengers: number;
  fromCity: string;
  toCity: string;
  phone: string;
  comment: string | null;
  createdAt: Date;
}

// Telegram's limit is 4096 chars per message: leave room for the header.
const PAGE_BUDGET = 3300;
const PAGE_MAX_ENTRIES = 10;
const DIRECTIONS: Direction[] = ['TO_NORWAY', 'TO_UKRAINE'];
const STATUS_ICON: Record<Status, string> = { NEW: '🆕', CONFIRMED: '✅', CANCELLED: '✖️' };
// Same words as the admin panel: a parcel is "Записано" (on the pickup list), a seat "Підтверджено".
const STATUS_LABEL: Record<ListKind, Record<Status, string>> = {
  parcel: { NEW: 'Нова', CONFIRMED: 'Записано', CANCELLED: 'Скасовано' },
  booking: { NEW: 'Нова', CONFIRMED: 'Підтверджено', CANCELLED: 'Скасовано' },
};
const STATUS_ORDER: Record<Status, number> = { NEW: 0, CONFIRMED: 1, CANCELLED: 2 };

// Cut by code point, never inside an emoji: half a surrogate pair is invalid UTF-8 and Telegram
// would reject the whole page.
function short(value: string | null | undefined, max: number): string {
  const v = Array.from(clean(value));
  return v.length > max ? `${v.slice(0, max).join('')}…` : v.join('');
}

// A name typed as "✅ Іван" must not pass for the bot's own status icon or a "━━" section line.
function name(value: string | null | undefined): string {
  return short(clean(value).replace(/^[\p{S}\p{P}\p{Z}]+/u, ''), 60) || '?';
}

function dayShort(d: Date): string {
  return day(d).slice(0, 5);
}

function departure(kind: ListKind, run: RunInfo, dir: Direction): string {
  if (kind === 'booking') return `виїзд ${dayShort(dir === 'TO_NORWAY' ? run.passengersDate : run.returnDate)}`;
  return dir === 'TO_NORWAY'
    ? `виїзд посилок ${dayShort(run.parcelsDate)}`
    : `забір у Норвегії до ${dayShort(run.destinationEnd)}`;
}

function sortRows<T extends { direction: Direction; status: Status; createdAt: Date }>(rows: T[]): T[] {
  return [...rows].sort(
    (a, b) =>
      DIRECTIONS.indexOf(a.direction) - DIRECTIONS.indexOf(b.direction) ||
      STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
      a.createdAt.getTime() - b.createdAt.getTime(),
  );
}

// `long` = the single-request card: longer address/comment, the full status in words.
function parcelEntry(n: number | null, r: ParcelRow, long = false): string {
  const lines = [`${n ? `${n}. ` : ''}${STATUS_ICON[r.status]} ${name(r.senderName)}`];
  lines.push(`📞 ${[r.phone, r.extraPhone].filter(Boolean).map((p) => short(p, 20)).join(', ')}`);
  lines.push(`📍 ${short(r.pickupAddress, long ? 300 : 150)}`);
  if (r.pickupDate) lines.push(`📅 Забір ${dayShort(r.pickupDate)}`);
  if (clean(r.comment)) lines.push(`💬 ${short(r.comment, long ? 500 : 150)}`);
  return lines.join('\n');
}

function bookingName(r: BookingRow): string {
  return clean(r.contactName) || (r.user ? `${r.user.firstName} ${r.user.lastName}` : '?');
}

function bookingEntry(n: number | null, r: BookingRow, long = false): string {
  const lines = [`${n ? `${n}. ` : ''}${STATUS_ICON[r.status]} ${name(bookingName(r))} · ${r.passengers} пас.`];
  lines.push(`📞 ${short(r.phone, 20)}`);
  lines.push(`🛣 ${short(r.fromCity, long ? 100 : 60)} → ${short(r.toCity, long ? 100 : 60)}`);
  if (clean(r.comment)) lines.push(`💬 ${short(r.comment, long ? 500 : 150)}`);
  return lines.join('\n');
}

function summaryLine(kind: ListKind, run: RunInfo, dir: Direction, rows: (ParcelRow | BookingRow)[]): string {
  const mine = rows.filter((r) => r.direction === dir);
  const fresh = mine.filter((r) => r.status === 'NEW').length;
  const freshText = fresh ? `, нових ${fresh}` : '';
  const when = departure(kind, run, dir);
  if (kind === 'booking') {
    const people = (mine as BookingRow[]).reduce((sum, r) => sum + r.passengers, 0);
    return `${DIRECTION_LABEL[dir]} (${when}): ${people} пас. (заявок ${mine.length}${freshText})`;
  }
  return `${DIRECTION_LABEL[dir]} (${when}): заявок ${mine.length}${freshText}`;
}

export interface ListPage {
  text: string;
  // The requests on this page, in the order of their numbers: `first` is the number of ids[0].
  // The bot draws one button per number, which opens that request to change its status.
  first: number;
  ids: string[];
}

// Returns the pages of the list: each one a complete message (header + entries). `open` holds the
// NEW/CONFIRMED requests; cancelled ones are only counted. Both directions are listed, Ukraine →
// Norway first, new ones before confirmed ones inside each direction. Numbers run through the whole
// list (not per direction), so each one names exactly one request. Always at least one page.
export function buildListPages(
  kind: ListKind,
  run: RunInfo,
  open: (ParcelRow | BookingRow)[],
  cancelled: number,
): ListPage[] {
  const rows = sortRows(open.filter((r) => r.status !== 'CANCELLED'));
  const title = `${kind === 'parcel' ? '📦 Посилки' : '🚌 Пасажири'} · ${runLabel(run)}`;
  const headerLines = DIRECTIONS.map((dir) => summaryLine(kind, run, dir, rows));
  if (cancelled) headerLines.push(`Скасованих (не показано): ${cancelled}`);
  const header = `${title}\n${headerLines.join('\n')}`;

  if (!rows.length) return [{ text: `${header}\n\nПоки немає жодної заявки.`, first: 1, ids: [] }];

  // Each entry carries its direction, so a page can open with the right section heading.
  const entries = rows.map((r, i) => {
    const text = kind === 'parcel' ? parcelEntry(i + 1, r as ParcelRow) : bookingEntry(i + 1, r as BookingRow);
    return { dir: r.direction, text, id: r.id };
  });

  // A blank line between entries; a section heading where the direction changes and, repeated,
  // at the top of every page.
  const heading = (dir: Direction) => `\n\n━━ ${DIRECTION_LABEL[dir]} ━━`;
  const bodies: { body: string; first: number; ids: string[] }[] = [];
  let cur = { body: '', first: 1, ids: [] as string[] };
  let lastDir: Direction | null = null;
  entries.forEach((e, i) => {
    const chunk = `${e.dir !== lastDir ? heading(e.dir) : ''}\n\n${e.text}`;
    if (cur.body && (cur.ids.length >= PAGE_MAX_ENTRIES || cur.body.length + chunk.length > PAGE_BUDGET)) {
      bodies.push(cur);
      cur = { body: `${heading(e.dir)}\n\n${e.text}`, first: i + 1, ids: [] };
    } else {
      cur.body += chunk;
    }
    cur.ids.push(e.id);
    lastDir = e.dir;
  });
  bodies.push(cur);

  const hint = '\n\nЩоб змінити статус, натисни номер заявки внизу.';
  return bodies.map((b, i) => {
    const pageLine = bodies.length > 1 ? `\nСторінка ${i + 1} з ${bodies.length}` : '';
    return { text: `${header}${pageLine}${b.body}${hint}`, first: b.first, ids: b.ids };
  });
}

// One request on its own, for changing its status: run, direction, the full entry, status in words.
export function buildRequestCard(kind: ListKind, run: RunInfo, r: ParcelRow | BookingRow): string {
  const title = `${kind === 'parcel' ? '📦 Посилка' : '🚌 Місце'} · ${runLabel(run)}`;
  const where = `${DIRECTION_LABEL[r.direction]} (${departure(kind, run, r.direction)})`;
  const entry = kind === 'parcel' ? parcelEntry(null, r as ParcelRow, true) : bookingEntry(null, r as BookingRow, true);
  return `${title}\n${where}\n\n${entry}\n\nСтатус: ${STATUS_ICON[r.status]} ${STATUS_LABEL[kind][r.status]}`;
}
