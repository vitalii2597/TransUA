import { test, expect, Page } from '@playwright/test';
import { registerUser, loginUser, setAuthCookie } from './helpers/auth';
import {
  setUserRole,
  createScheduleRun,
  deleteScheduleRuns,
  createBookingRequests,
  createParcelRequestRows,
  E2eRunDates,
} from './helpers/db';

const BASE = 'http://localhost:3000/uk';
const API = 'http://localhost:3001/api';

const DAY = 86400000;
const todayUtc = () => {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d;
};
const day = (offset: number) => new Date(todayUtc().getTime() + offset * DAY);
const randomRunNumber = () => 900 + Math.floor(Math.random() * 99);
/** Random Norwegian mobile, 8 digits after +47 — stored normalised (no spaces) like the API does. */
const randomPhone = () => `+47${Math.floor(10000000 + Math.random() * 89999999)}`;
/** "+4791234567" → "+47 912 34 567": how staff would type it when someone calls. */
const spaced = (p: string) => `${p.slice(0, 3)} ${p.slice(3, 6)} ${p.slice(6, 8)} ${p.slice(8)}`;

const MARKER = `e2egdpr${Date.now()}`;

const S = {
  search: 'Пошук за іменем або телефоном',
  deleteAccount: 'Видалити обліковий запис',
};

// Upcoming run, so the request lists and retention purge leave it alone during the run of the suite.
const runDates: E2eRunDates = {
  parcelsDate: day(10),
  parcelsCutoff: day(9),
  passengersDate: day(12),
  destinationStart: day(14),
  destinationEnd: day(17),
  returnDate: day(17),
};

async function mkRun(dates: E2eRunDates) {
  const month = dates.parcelsDate.toISOString().slice(0, 7);
  for (let i = 0; ; i++) {
    try {
      return await createScheduleRun(month, randomRunNumber(), dates);
    } catch (e) {
      if (i > 5) throw e;
    }
  }
}

test.describe.serial('Admin request search (GDPR lookup)', () => {
  let runId: string;
  let adminEmail: string;
  let adminToken: string;
  const seat = {
    hit: { name: `Олена Search ${MARKER}`, phone: randomPhone() },
    miss: { name: `Петро Other ${MARKER}`, phone: randomPhone() },
  };
  const parcel = {
    hit: { name: `Ірина Search ${MARKER}`, phone: randomPhone() },
    miss: { name: `Богдан Other ${MARKER}`, phone: randomPhone() },
    // Only reachable through its extra phone.
    extra: { name: `Марта Extra ${MARKER}`, phone: randomPhone(), extraPhone: randomPhone() },
  };

  test.beforeAll(async ({ request }) => {
    runId = await mkRun(runDates);
    await createBookingRequests(runId, [
      { direction: 'TO_NORWAY', passengers: 1, status: 'NEW', contactName: seat.hit.name, phone: seat.hit.phone },
      { direction: 'TO_NORWAY', passengers: 1, status: 'NEW', contactName: seat.miss.name, phone: seat.miss.phone },
    ]);
    await createParcelRequestRows(runId, [
      { direction: 'TO_NORWAY', status: 'NEW', senderName: parcel.hit.name, phone: parcel.hit.phone },
      { direction: 'TO_NORWAY', status: 'NEW', senderName: parcel.miss.name, phone: parcel.miss.phone },
      {
        direction: 'TO_UKRAINE',
        status: 'NEW',
        senderName: parcel.extra.name,
        phone: parcel.extra.phone,
        extraPhone: parcel.extra.extraPhone,
      },
    ]);

    adminEmail = (await registerUser(request)).email;
    await setUserRole(adminEmail, 'ADMIN');
    adminToken = (await loginUser(request, adminEmail))!;
    expect(adminToken).toBeTruthy();
  });

  test.afterAll(async () => {
    if (runId) await deleteScheduleRuns([runId]);
    if (adminEmail) await setUserRole(adminEmail, 'PASSENGER');
  });

  const admin = () => ({ Authorization: `Bearer ${adminToken}` });

  async function names(request: import('@playwright/test').APIRequestContext, path: string, q: string, field: string) {
    const res = await request.get(`${API}/admin/${path}`, {
      headers: admin(),
      params: { runId, limit: 100, q },
    });
    expect(res.status()).toBe(200);
    return ((await res.json()).data as any[]).map((r) => r[field]).sort();
  }

  test('API: q matches a phone typed with spaces or 00, and every word of a name', async ({ request }) => {
    // Phone typed with spaces, and with 00 instead of +.
    expect(await names(request, 'booking-requests', spaced(seat.hit.phone), 'contactName')).toEqual([seat.hit.name]);
    expect(await names(request, 'booking-requests', seat.hit.phone.replace('+', '00'), 'contactName')).toEqual([
      seat.hit.name,
    ]);
    // Name words, case-insensitive; all words must match.
    expect(await names(request, 'booking-requests', `олена ${MARKER}`, 'contactName')).toEqual([seat.hit.name]);
    expect(await names(request, 'booking-requests', MARKER, 'contactName')).toEqual(
      [seat.hit.name, seat.miss.name].sort(),
    );
    expect(await names(request, 'booking-requests', `олена nobody${MARKER}`, 'contactName')).toEqual([]);

    expect(await names(request, 'parcel-requests', spaced(parcel.hit.phone), 'senderName')).toEqual([parcel.hit.name]);
    // A parcel request is found by its extra phone too.
    expect(await names(request, 'parcel-requests', spaced(parcel.extra.extraPhone), 'senderName')).toEqual([
      parcel.extra.name,
    ]);
    expect(await names(request, 'parcel-requests', `ІРИНА ${MARKER}`, 'senderName')).toEqual([parcel.hit.name]);

    // Still admin-only.
    expect((await request.get(`${API}/admin/booking-requests`, { params: { q: MARKER } })).status()).toBe(401);
    expect((await request.get(`${API}/admin/parcel-requests`, { params: { q: MARKER } })).status()).toBe(401);
  });

  async function expectRows(page: Page, shown: string[], hidden: string[]) {
    const main = page.getByRole('main');
    for (const n of shown) await expect(main.getByRole('row').filter({ hasText: n })).toHaveCount(1);
    for (const n of hidden) await expect(main.getByRole('row').filter({ hasText: n })).toHaveCount(0);
  }

  test('passenger requests page: search by phone with spaces and by name', async ({ page }) => {
    await setAuthCookie(page.context(), adminToken);
    await page.goto(`${BASE}/admin/booking-requests?run=${runId}`);
    await expectRows(page, [seat.hit.name, seat.miss.name], []);

    const search = page.getByRole('main').getByRole('searchbox', { name: S.search });
    await search.fill(spaced(seat.hit.phone));
    await expectRows(page, [seat.hit.name], [seat.miss.name]);

    await search.fill(`олена ${MARKER}`);
    await expectRows(page, [seat.hit.name], [seat.miss.name]);

    // Clearing the box shows both again.
    await search.fill('');
    await expectRows(page, [seat.hit.name, seat.miss.name], []);
  });

  test('parcel requests page: search by phone with spaces and by name', async ({ page }) => {
    await setAuthCookie(page.context(), adminToken);
    await page.goto(`${BASE}/admin/parcel-requests?run=${runId}`);
    await expectRows(page, [parcel.hit.name, parcel.miss.name, parcel.extra.name], []);

    const search = page.getByRole('main').getByRole('searchbox', { name: S.search });
    await search.fill(spaced(parcel.hit.phone));
    await expectRows(page, [parcel.hit.name], [parcel.miss.name, parcel.extra.name]);

    await search.fill(`ірина ${MARKER}`);
    await expectRows(page, [parcel.hit.name], [parcel.miss.name, parcel.extra.name]);

    await search.fill('');
    await expectRows(page, [parcel.hit.name, parcel.miss.name, parcel.extra.name], []);
  });
});

test.describe('Dashboard: delete account', () => {
  const PASSWORD = 'TestPass123!';

  test('dismissing the confirm dialog keeps the account', async ({ page, request }) => {
    const { email, accessToken } = await registerUser(request);
    expect(accessToken).toBeTruthy();
    await setAuthCookie(page.context(), accessToken!);
    await page.goto(`${BASE}/dashboard`);

    page.once('dialog', (d) => d.dismiss());
    await page.getByRole('button', { name: S.deleteAccount }).click();
    await expect(page).toHaveURL(`${BASE}/dashboard`);
    expect(await loginUser(request, email, PASSWORD)).toBeTruthy();
  });

  test('accepting deletes the account, redirects home, and the credentials stop working', async ({
    page,
    request,
  }) => {
    const { email, accessToken } = await registerUser(request);
    expect(accessToken).toBeTruthy();
    await setAuthCookie(page.context(), accessToken!);
    await page.goto(`${BASE}/dashboard`);
    await expect(page.getByRole('heading', { name: S.deleteAccount })).toBeVisible();

    let dialogText = '';
    page.once('dialog', (d) => {
      dialogText = d.message();
      void d.accept();
    });
    const deleted = page.waitForResponse(
      (r) => r.url() === `${API}/users/me` && r.request().method() === 'DELETE',
    );
    await page.getByRole('button', { name: S.deleteAccount }).click();
    expect((await deleted).status()).toBe(200);
    expect(dialogText).toContain('Видалити обліковий запис');
    await page.waitForURL(BASE);

    // Login with the same credentials now fails, and the old token no longer reaches a profile.
    const login = await request.post(`${API}/auth/login`, { data: { email, password: PASSWORD } });
    expect(login.status()).toBe(401);
    const me = await request.get(`${API}/users/me`, { headers: { Authorization: `Bearer ${accessToken}` } });
    expect(me.ok()).toBe(false);
  });
});
