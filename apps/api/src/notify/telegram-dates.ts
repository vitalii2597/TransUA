// Pickup dates in the bot: a week of day buttons (◀ ▶ to move by a week) plus, in a private chat, a
// typed "10.12". Dates are calendar days stored as UTC midnight, like the admin panel stores them.

const DAY_MS = 86_400_000;
const WEEKDAY = ['нд', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
export const PICKER_DAYS = 7;

export interface PickupRun {
  parcelsCutoff: Date;
  destinationStart: Date;
}

export function utcDay(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

export function addDays(d: Date, n: number): Date {
  return new Date(utcDay(d).getTime() + n * DAY_MS);
}

// "20261210": short enough for Telegram's 64-byte callback data.
export function toYmd(d: Date): string {
  return utcDay(d).toISOString().slice(0, 10).replace(/-/g, '');
}

export function fromYmd(ymd: string): Date | null {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(ymd);
  if (!m) return null;
  return validDay(Number(m[1]), Number(m[2]), Number(m[3]));
}

// null for 31.02, a year outside 2020-2100 (the admin panel's limits), etc.
function validDay(year: number, month: number, dayOfMonth: number): Date | null {
  if (year < 2020 || year > 2100) return null;
  const d = new Date(Date.UTC(year, month - 1, dayOfMonth));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === dayOfMonth ? d : null;
}

// "пт 11.12"
export function dayButton(d: Date): string {
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${WEEKDAY[d.getUTCDay()]} ${dd}.${mm}`;
}

// The days pickups happen on: in Ukraine the week up to the drop-off cutoff, in Norway from the
// first day at the destination. An already set date outside that week opens its own week instead.
export function pickerStart(run: PickupRun, direction: 'TO_NORWAY' | 'TO_UKRAINE', current: Date | null): Date {
  const start = direction === 'TO_NORWAY' ? addDays(run.parcelsCutoff, -(PICKER_DAYS - 1)) : utcDay(run.destinationStart);
  if (!current) return start;
  const c = utcDay(current).getTime();
  const inWeek = c >= start.getTime() && c < addDays(start, PICKER_DAYS).getTime();
  return inWeek ? start : addDays(current, -Math.floor(PICKER_DAYS / 2));
}

// Typed by staff: "10.12", "10/12", "10-12", "10.12.2026", "10.12.26". Without a year, the one that
// puts the date nearest the run (a run in late December, pickup "03.01" = next year).
export function parseTypedDay(text: string, anchor: Date): Date | null {
  const m = /^(\d{1,2})\s*[./\-]\s*(\d{1,2})(?:\s*[./\-]\s*(\d{2}|\d{4}))?$/.exec(text.trim());
  if (!m) return null;
  const dd = Number(m[1]);
  const mm = Number(m[2]);
  if (m[3]) return validDay(m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]), mm, dd);
  const y = anchor.getUTCFullYear();
  const options = [y - 1, y, y + 1]
    .map((year) => validDay(year, mm, dd))
    .filter((d): d is Date => d !== null)
    .sort((a, b) => Math.abs(a.getTime() - anchor.getTime()) - Math.abs(b.getTime() - anchor.getTime()));
  return options[0] ?? null;
}
