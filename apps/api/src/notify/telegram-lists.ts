import { DIRECTION_LABEL, RunInfo, clean, day, runLabel } from './telegram.service';

// Lists of a run's parcel / passenger requests for staff, read on a phone in the bot's private
// chat. Plain text only (no parse_mode), so customer text can't inject formatting; every field
// goes through clean() (one line, no control/bidi chars) and is shortened further here.

type Direction = 'TO_NORWAY' | 'TO_UKRAINE';
type Status = 'NEW' | 'CONFIRMED' | 'CANCELLED';
export type ListKind = 'parcel' | 'booking';

export interface ParcelRow {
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

function parcelEntry(n: number, r: ParcelRow): string {
  const lines = [`${n}. ${STATUS_ICON[r.status]} ${name(r.senderName)}`];
  lines.push(`📞 ${[r.phone, r.extraPhone].filter(Boolean).map((p) => short(p, 20)).join(', ')}`);
  lines.push(`📍 ${short(r.pickupAddress, 150)}`);
  if (r.pickupDate) lines.push(`📅 Забір ${dayShort(r.pickupDate)}`);
  if (clean(r.comment)) lines.push(`💬 ${short(r.comment, 150)}`);
  return lines.join('\n');
}

function bookingName(r: BookingRow): string {
  return clean(r.contactName) || (r.user ? `${r.user.firstName} ${r.user.lastName}` : '?');
}

function bookingEntry(n: number, r: BookingRow): string {
  const lines = [`${n}. ${STATUS_ICON[r.status]} ${name(bookingName(r))} · ${r.passengers} пас.`];
  lines.push(`📞 ${short(r.phone, 20)}`);
  lines.push(`🛣 ${short(r.fromCity, 60)} → ${short(r.toCity, 60)}`);
  if (clean(r.comment)) lines.push(`💬 ${short(r.comment, 150)}`);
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

// Returns the pages of the list: each one a complete message (header + entries). `open` holds the
// NEW/CONFIRMED requests; cancelled ones are only counted. Both directions are listed, Ukraine →
// Norway first, new ones before confirmed ones inside each direction. Always at least one page.
export function buildListPages(
  kind: ListKind,
  run: RunInfo,
  open: (ParcelRow | BookingRow)[],
  cancelled: number,
): string[] {
  const rows = sortRows(open.filter((r) => r.status !== 'CANCELLED'));
  const title = `${kind === 'parcel' ? '📦 Посилки' : '🚌 Пасажири'} · ${runLabel(run)}`;
  const headerLines = DIRECTIONS.map((dir) => summaryLine(kind, run, dir, rows));
  if (cancelled) headerLines.push(`Скасованих (не показано): ${cancelled}`);
  const header = `${title}\n${headerLines.join('\n')}`;

  if (!rows.length) return [`${header}\n\nПоки немає жодної заявки.`];

  // Each entry carries its direction, so a page can open with the right section heading.
  const counters: Record<Direction, number> = { TO_NORWAY: 0, TO_UKRAINE: 0 };
  const entries = rows.map((r) => {
    const n = ++counters[r.direction];
    const text = kind === 'parcel' ? parcelEntry(n, r as ParcelRow) : bookingEntry(n, r as BookingRow);
    return { dir: r.direction, text };
  });

  // A blank line between entries; a section heading where the direction changes and, repeated,
  // at the top of every page.
  const heading = (dir: Direction) => `\n\n━━ ${DIRECTION_LABEL[dir]} ━━`;
  const bodies: string[] = [];
  let body = '';
  let count = 0;
  let lastDir: Direction | null = null;
  for (const e of entries) {
    const chunk = `${e.dir !== lastDir ? heading(e.dir) : ''}\n\n${e.text}`;
    if (body && (count >= PAGE_MAX_ENTRIES || body.length + chunk.length > PAGE_BUDGET)) {
      bodies.push(body);
      body = `${heading(e.dir)}\n\n${e.text}`;
      count = 0;
    } else {
      body += chunk;
    }
    count++;
    lastDir = e.dir;
  }
  bodies.push(body);

  return bodies.map((b, i) => {
    const pageLine = bodies.length > 1 ? `\nСторінка ${i + 1} з ${bodies.length}` : '';
    return `${header}${pageLine}${b}`;
  });
}
