import { Page } from '@playwright/test';

/** Shape of a row from `GET /schedule-runs`. */
export interface MockRun {
  id: string;
  month: string;
  number: number;
  parcelsDate: string;
  parcelsCutoff: string;
  passengersDate: string;
  destinationStart: string;
  destinationEnd: string;
  returnDate: string;
}

// The pages compare plain calendar dates against the browser's local "today"; the browser runs on
// this machine, so local dates built here line up with what the page sees.
function isoDay(offsetDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * A run laid out like the real corridor cycle, positioned relative to today:
 * cutoff = parcels - 1d, passengers = parcels + 2d, at destination parcels + 4d … + 7d, return = + 7d.
 * `parcelsInDays = 5` → everything ahead; `-1` → underway (parcels left, passengers still to go);
 * `-30` → finished.
 */
export function makeRun(id: string, number: number, parcelsInDays: number): MockRun {
  const at = (extra: number) => `${isoDay(parcelsInDays + extra)}T00:00:00.000Z`;
  return {
    id,
    month: isoDay(parcelsInDays).slice(0, 7),
    number,
    parcelsDate: at(0),
    parcelsCutoff: at(-1),
    passengersDate: at(2),
    destinationStart: at(4),
    destinationEnd: at(7),
    returnDate: at(7),
  };
}

/**
 * Answers the public `GET /api/schedule-runs` call from the browser with `runs`, so schedule-driven
 * UI (home ticket card, /trips) can be tested in every state without touching the DB or depending
 * on today's date. Call before `page.goto`.
 */
export async function mockScheduleRuns(page: Page, runs: MockRun[]): Promise<void> {
  await page.route(/\/api\/schedule-runs(\?.*)?$/, async (route) => {
    const cors = {
      'access-control-allow-origin': 'http://localhost:3000',
      'access-control-allow-credentials': 'true',
      'access-control-allow-headers': '*',
    };
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: cors,
      body: JSON.stringify({ data: runs, error: null }),
    });
  });
}

/** Waits until React has hydrated the navbar, so a click on one of its buttons is really handled. */
export async function waitForHydration(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const btn = document.querySelector('header button');
    return !!btn && Object.keys(btn).some((k) => k.startsWith('__reactProps'));
  });
}
