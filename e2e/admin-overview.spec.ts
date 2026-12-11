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
const randomPhone = () => `+47${Math.floor(10000000 + Math.random() * 89999999)}`;

// Contact/sender names carry this, so rows are recognisable among other data.
const MARKER = `e2e-ov-${Date.now()}`;

const S = {
  tabs: ['Огляд', 'Посилки', 'Пасажири', 'Графік рейсів', 'Маршрути'],
  adminNav: 'Адмін-панель',
  toSite: 'На сайт',
  logout: 'Вийти',
  overviewTitle: 'Що зараз',
  newSeatRequests: 'Нові заявки на місця, чекають дзвінка',
  newParcelRequests: 'Нові заявки на посилки, чекають дзвінка',
  publicTrips: 'Розклад',
  adminLink: 'Адмінка',
  run: 'Рейс',
  status: 'Статус',
  bookingRequestsTitle: 'Заявки на поїздки',
  parcelRequestsTitle: 'Заявки на посилки',
  call: 'Подзвонити',
};

/**
 * Underway run whose parcels date is far in the past, so it sorts first among the overview's runs
 * (ordered by parcelsDate) and can't be pushed out of the top 4 by other runs. Its passenger leg
 * has left too, so specs that pick "the next upcoming passenger run" never pick it.
 */
const activeDates: E2eRunDates = {
  parcelsDate: day(-40),
  parcelsCutoff: day(-41),
  passengersDate: day(-38),
  destinationStart: day(-36),
  destinationEnd: day(-33),
  returnDate: day(1),
};
// Fully finished: must not appear in the overview.
const pastDates: E2eRunDates = {
  parcelsDate: day(-45),
  parcelsCutoff: day(-46),
  passengersDate: day(-43),
  destinationStart: day(-41),
  destinationEnd: day(-38),
  returnDate: day(-2),
};

async function mkRun(dates: E2eRunDates) {
  const month = dates.parcelsDate.toISOString().slice(0, 7);
  for (let i = 0; ; i++) {
    const number = randomRunNumber();
    try {
      return { id: await createScheduleRun(month, number, dates), month, number };
    } catch (e) {
      if (i > 5) throw e;
    }
  }
}

test.describe.serial('Admin overview and request filters', () => {
  let run: { id: string; month: string; number: number };
  let pastRun: { id: string; month: string; number: number };
  let adminEmail: string;
  let adminToken: string;
  let passengerToken: string;
  const names = {
    newNo: `E2E Нова НО ${MARKER}`,
    newUa: `E2E Нова УА ${MARKER}`,
    confirmed: `E2E Підтв ${MARKER}`,
    cancelledUa: `E2E Скас УА ${MARKER}`,
    cancelledNo: `E2E Скас НО ${MARKER}`,
    parcelNew: `E2E Посилка ${MARKER}`,
  };
  const phones: Record<string, string> = {};

  test.beforeAll(async ({ request }) => {
    run = await mkRun(activeDates);
    pastRun = await mkRun(pastDates);

    for (const k of Object.keys(names)) phones[k] = randomPhone();
    // People vs requests: 5 requests, 12 people.
    await createBookingRequests(run.id, [
      { direction: 'TO_NORWAY', passengers: 2, status: 'NEW', contactName: names.newNo, phone: phones.newNo },
      { direction: 'TO_UKRAINE', passengers: 3, status: 'NEW', contactName: names.newUa, phone: phones.newUa },
      { direction: 'TO_NORWAY', passengers: 1, status: 'CONFIRMED', contactName: names.confirmed, phone: phones.confirmed },
      { direction: 'TO_UKRAINE', passengers: 4, status: 'CANCELLED', contactName: names.cancelledUa, phone: phones.cancelledUa },
      { direction: 'TO_NORWAY', passengers: 2, status: 'CANCELLED', contactName: names.cancelledNo, phone: phones.cancelledNo },
    ]);
    await createParcelRequestRows(run.id, [
      { direction: 'TO_NORWAY', status: 'NEW', senderName: names.parcelNew, phone: phones.parcelNew },
      { direction: 'TO_NORWAY', status: 'NEW', senderName: `E2E Посилка 2 ${MARKER}`, phone: randomPhone() },
      { direction: 'TO_UKRAINE', status: 'CONFIRMED', senderName: `E2E Посилка 3 ${MARKER}`, phone: randomPhone() },
      { direction: 'TO_NORWAY', status: 'CANCELLED', senderName: `E2E Посилка 4 ${MARKER}`, phone: randomPhone() },
    ]);
    // Requests on a finished run: neither the run nor its counts may show up.
    await createBookingRequests(pastRun.id, [
      { direction: 'TO_NORWAY', passengers: 1, status: 'CONFIRMED', contactName: `E2E Past ${MARKER}`, phone: randomPhone() },
    ]);

    const admin = await registerUser(request);
    adminEmail = admin.email;
    await setUserRole(adminEmail, 'ADMIN');
    adminToken = (await loginUser(request, adminEmail))!;
    expect(adminToken).toBeTruthy();

    passengerToken = (await registerUser(request)).accessToken!;
    expect(passengerToken).toBeTruthy();
  });

  test.afterAll(async () => {
    const ids = [run?.id, pastRun?.id].filter(Boolean) as string[];
    await deleteScheduleRuns(ids);
    if (adminEmail) await setUserRole(adminEmail, 'PASSENGER');
  });

  const admin = () => ({ Authorization: `Bearer ${adminToken}` });

  async function overview(request: import('@playwright/test').APIRequestContext) {
    const res = await request.get(`${API}/admin/overview`, { headers: admin() });
    expect(res.status()).toBe(200);
    return (await res.json()).data;
  }

  // ── API ──

  test('GET /admin/overview requires an admin', async ({ request }) => {
    expect((await request.get(`${API}/admin/overview`)).status()).toBe(401);
    const res = await request.get(`${API}/admin/overview`, { headers: { Authorization: `Bearer ${passengerToken}` } });
    expect(res.status()).toBe(403);
  });

  test('overview counts people vs requests and leaves cancelled out of the direction counts', async ({ request }) => {
    const data = await overview(request);
    const mine = data.runs.find((o: any) => o.run.id === run.id);
    expect(mine, 'the underway run should be in the overview').toBeTruthy();
    expect(mine.run).toMatchObject({ month: run.month, number: run.number });

    expect(mine.passengers).toEqual({ NEW: 5, CONFIRMED: 1, CANCELLED: 6, TO_NORWAY: 3, TO_UKRAINE: 3 });
    expect(mine.bookingRequests).toEqual({ NEW: 2, CONFIRMED: 1, CANCELLED: 2, TO_NORWAY: 2, TO_UKRAINE: 1 });
    expect(mine.parcels).toEqual({ NEW: 2, CONFIRMED: 1, CANCELLED: 1, TO_NORWAY: 2, TO_UKRAINE: 1 });

    // Totals span all runs (other specs may add NEW requests in parallel, so only a lower bound).
    expect(data.newBookings).toBeGreaterThanOrEqual(2);
    expect(data.newParcels).toBeGreaterThanOrEqual(2);
  });

  test('overview lists at most 4 unfinished runs, ordered by parcels date', async ({ request }) => {
    const { runs } = await overview(request);
    expect(runs.length).toBeGreaterThan(0);
    expect(runs.length).toBeLessThanOrEqual(4);
    expect(runs.map((o: any) => o.run.id)).not.toContain(pastRun.id);
    for (const o of runs) expect(new Date(o.run.returnDate).getTime()).toBeGreaterThanOrEqual(todayUtc().getTime());
    const dates = runs.map((o: any) => o.run.parcelsDate);
    expect(dates).toEqual([...dates].sort());
  });

  test('GET /admin/booking-requests filters by run and status', async ({ request }) => {
    const get = async (qs: string) => {
      const res = await request.get(`${API}/admin/booking-requests?limit=100&${qs}`, { headers: admin() });
      expect(res.status()).toBe(200);
      return res.json();
    };

    const byRun = await get(`runId=${run.id}`);
    expect(byRun.meta.total).toBe(5);
    expect(byRun.data).toHaveLength(5);
    for (const r of byRun.data) expect(r.scheduleRunId).toBe(run.id);

    const cancelled = await get(`runId=${run.id}&status=CANCELLED`);
    expect(cancelled.meta.total).toBe(2);
    expect(cancelled.data.map((r: any) => r.contactName).sort()).toEqual([names.cancelledNo, names.cancelledUa].sort());

    const confirmed = await get(`runId=${run.id}&status=CONFIRMED`);
    expect(confirmed.data.map((r: any) => r.contactName)).toEqual([names.confirmed]);

    // Status filter alone: only NEW rows, ours among them.
    const allNew = await get('status=NEW');
    for (const r of allNew.data) expect(r.status).toBe('NEW');

    // An unknown status is ignored rather than matching nothing or erroring.
    const bogus = await get(`runId=${run.id}&status=BOGUS`);
    expect(bogus.meta.total).toBe(5);

    // Filters are admin-only like the rest of the endpoint.
    expect((await request.get(`${API}/admin/booking-requests?runId=${run.id}`)).status()).toBe(401);
  });

  // ── UI ──

  test('admin shell: own header with tabs, no public navbar or footer', async ({ page }) => {
    await setAuthCookie(page.context(), adminToken);
    await page.goto(`${BASE}/admin`);

    const nav = page.getByRole('navigation', { name: S.adminNav });
    await expect(nav).toBeVisible();
    for (const tab of S.tabs) await expect(nav.getByRole('link', { name: tab, exact: true })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Огляд', exact: true })).toHaveAttribute('aria-current', 'page');

    await expect(page.getByRole('link', { name: S.toSite })).toBeVisible();
    await expect(page.getByRole('button', { name: S.logout })).toBeVisible();
    // The public navbar (the page's only banner landmark; the admin header renders inside <main>)
    // and the site footer are gone.
    await expect(page.getByRole('banner')).toHaveCount(0);
    await expect(page.getByRole('link', { name: S.publicTrips, exact: true })).toHaveCount(0);
    await expect(page.getByRole('contentinfo')).toHaveCount(0);

    // Tabs navigate and mark the active one.
    await nav.getByRole('link', { name: 'Пасажири', exact: true }).click();
    await page.waitForURL(`${BASE}/admin/booking-requests`);
    await expect(page.getByRole('heading', { name: S.bookingRequestsTitle })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Пасажири', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('contentinfo')).toHaveCount(0);
  });

  test('non-admin never gets the admin shell', async ({ page }) => {
    await setAuthCookie(page.context(), passengerToken);
    await page.goto(`${BASE}/admin`);
    await page.waitForURL(`${BASE}`);
    await expect(page.getByRole('navigation', { name: S.adminNav })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: S.overviewTitle })).toHaveCount(0);
  });

  test('overview page shows the run with people counts', async ({ page }) => {
    await setAuthCookie(page.context(), adminToken);
    await page.goto(`${BASE}/admin`);
    await expect(page.getByRole('heading', { name: S.overviewTitle })).toBeVisible();

    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { name: new RegExp(`^Рейс №${run.number} · `) })).toBeVisible();

    const passengers = main.locator(`a[href="/uk/admin/booking-requests?run=${run.id}"]`);
    await expect(passengers).toContainText('Нові: 5');
    await expect(passengers).toContainText('Підтверджено: 1');
    await expect(passengers).toContainText('В Норвегію: 3');
    await expect(passengers).toContainText('В Україну: 3');

    const parcels = main.locator(`a[href="/uk/admin/parcel-requests?run=${run.id}"]`);
    await expect(parcels).toContainText('Нові: 2');
    await expect(parcels).toContainText('Записано: 1');
    await expect(parcels).toContainText('З України: 2');
    await expect(parcels).toContainText('З Норвегії: 1');

    // Finished runs are not listed.
    await expect(main.locator(`a[href="/uk/admin/booking-requests?run=${pastRun.id}"]`)).toHaveCount(0);
  });

  test('overview "new seat requests" deep link opens the list filtered to NEW', async ({ page }) => {
    await setAuthCookie(page.context(), adminToken);
    await page.goto(`${BASE}/admin`);
    await page.getByRole('main').getByRole('link', { name: new RegExp(S.newSeatRequests) }).click();
    await page.waitForURL(`${BASE}/admin/booking-requests?status=NEW`);

    const main = page.getByRole('main');
    await expect(main.getByRole('combobox', { name: S.status }).first()).toHaveValue('NEW');
    await expect(main.getByRole('combobox', { name: S.run }).first()).toHaveValue('');
    // Every listed row is NEW; our confirmed/cancelled requests are filtered out.
    const rowSelects = main.getByRole('row').getByRole('combobox', { name: S.status });
    await expect(rowSelects.first()).toBeVisible();
    for (const v of await rowSelects.evaluateAll((els) => els.map((e) => (e as HTMLSelectElement).value))) {
      expect(v).toBe('NEW');
    }
    await expect(main.getByRole('row').filter({ hasText: names.confirmed })).toHaveCount(0);
    await expect(main.getByRole('row').filter({ hasText: names.cancelledNo })).toHaveCount(0);
  });

  test('overview "new parcel requests" deep link opens the list filtered to NEW', async ({ page }) => {
    await setAuthCookie(page.context(), adminToken);
    await page.goto(`${BASE}/admin`);
    await page.getByRole('main').getByRole('link', { name: new RegExp(S.newParcelRequests) }).click();
    await page.waitForURL(`${BASE}/admin/parcel-requests?status=NEW`);
    await expect(page.getByRole('heading', { name: S.parcelRequestsTitle })).toBeVisible();
    await expect(page.getByRole('main').getByRole('combobox', { name: S.status }).first()).toHaveValue('NEW');
  });

  test('run deep link (?run=) filters the passenger list and shows the run summary', async ({ page }) => {
    await setAuthCookie(page.context(), adminToken);
    await page.goto(`${BASE}/admin`);
    await page.locator(`a[href="/uk/admin/booking-requests?run=${run.id}"]`).click();
    await page.waitForURL(`${BASE}/admin/booking-requests?run=${run.id}`);

    const main = page.getByRole('main');
    await expect(main.getByRole('combobox', { name: S.run }).first()).toHaveValue(run.id);
    await expect(main.getByText('По цьому рейсу (людей): нові 5, підтверджено 1, скасовано 6')).toBeVisible();
    // Exactly this run's 5 requests (header row + 5).
    await expect(main.getByRole('row')).toHaveCount(6);
    for (const n of Object.values(names).filter((n) => n !== names.parcelNew)) {
      await expect(main.getByRole('row').filter({ hasText: n })).toHaveCount(1);
    }
    await expect(main.getByRole('row').filter({ hasText: `E2E Past ${MARKER}` })).toHaveCount(0);

    // Narrowing by status from the dropdown.
    await main.getByRole('combobox', { name: S.status }).first().selectOption('CANCELLED');
    await expect(main.getByRole('row')).toHaveCount(3);
    await expect(main.getByRole('row').filter({ hasText: names.cancelledUa })).toHaveCount(1);
    await expect(main.getByRole('row').filter({ hasText: names.newNo })).toHaveCount(0);
  });

  test('phone width: passenger requests render as cards with a call link', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setAuthCookie(page.context(), adminToken);
    await page.goto(`${BASE}/admin/booking-requests?run=${run.id}&status=NEW`);

    const main = page.getByRole('main');
    const call = main.getByRole('link', { name: `${S.call} ${names.newUa}` });
    await expect(call).toBeVisible();
    await expect(call).toHaveAttribute('href', `tel:${phones.newUa}`);
    await expect(main.getByRole('link', { name: `${S.call} ${names.newNo}` })).toHaveAttribute('href', `tel:${phones.newNo}`);
    await expect(main.getByRole('table')).toHaveCount(0);
    // The status filter still applies on cards.
    await expect(main.getByRole('link', { name: `${S.call} ${names.confirmed}` })).toHaveCount(0);
    // Admin tabs are reachable on a phone too.
    await expect(page.getByRole('navigation', { name: S.adminNav }).getByRole('link', { name: 'Посилки', exact: true })).toBeAttached();
  });

  test('phone width: parcel requests render as cards with a call link', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setAuthCookie(page.context(), adminToken);
    await page.goto(`${BASE}/admin/parcel-requests?run=${run.id}`);

    const main = page.getByRole('main');
    const call = main.getByRole('link', { name: `${S.call} ${names.parcelNew}` });
    await expect(call).toBeVisible();
    await expect(call).toHaveAttribute('href', `tel:${phones.parcelNew}`);
    await expect(main.getByRole('table')).toHaveCount(0);
  });

  test('public navbar shows "Адмінка" to admins only', async ({ page, browser }) => {
    const adminLink = (p: Page) => p.getByRole('banner').getByRole('link', { name: S.adminLink, exact: true });

    // Logged out.
    await page.goto(`${BASE}`);
    await expect(page.getByRole('banner').getByRole('link', { name: S.publicTrips, exact: true })).toBeVisible();
    await expect(adminLink(page)).toHaveCount(0);

    // Passenger.
    const pCtx = await browser.newContext();
    try {
      await setAuthCookie(pCtx, passengerToken);
      const pPage = await pCtx.newPage();
      await pPage.goto(`${BASE}`);
      await expect(pPage.getByRole('banner').getByRole('link', { name: 'Кабінет', exact: true })).toBeVisible();
      await expect(adminLink(pPage)).toHaveCount(0);
    } finally {
      await pCtx.close();
    }

    // Admin: link is there and leads into the admin.
    const aCtx = await browser.newContext();
    try {
      await setAuthCookie(aCtx, adminToken);
      const aPage = await aCtx.newPage();
      await aPage.goto(`${BASE}`);
      await expect(adminLink(aPage)).toBeVisible();
      await adminLink(aPage).click();
      await aPage.waitForURL(`${BASE}/admin`);
      await expect(aPage.getByRole('heading', { name: S.overviewTitle })).toBeVisible();
    } finally {
      await aCtx.close();
    }
  });
});
