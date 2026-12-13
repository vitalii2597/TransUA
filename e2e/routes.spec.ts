import { test, expect, Page } from '@playwright/test';
import { registerUser, loginUser, setAuthCookie } from './helpers/auth';
import { setUserRole, deleteRoutes } from './helpers/db';
import { makeRun, mockScheduleRuns } from './helpers/schedule';

const BASE = 'http://localhost:3000/uk';
const API = 'http://localhost:3001/api';

const ROUTES_TITLE = 'Регулярні рейси в обидва боки';

// ── Admin CRUD for the home page "Regular routes" list ──
test.describe.serial('Admin routes API', () => {
  let adminToken: string;
  let passengerToken: string;
  const createdRouteIds: string[] = [];
  const auth = () => ({ Authorization: `Bearer ${adminToken}` });
  const uniq = () => `E2E Місто ${Date.now()}${Math.random().toString(36).slice(2, 6)}`;

  test.beforeAll(async ({ request }) => {
    const admin = await registerUser(request);
    await setUserRole(admin.email, 'ADMIN');
    adminToken = (await loginUser(request, admin.email))!;
    expect(adminToken).toBeTruthy();
    passengerToken = (await registerUser(request)).accessToken!;
    expect(passengerToken).toBeTruthy();
  });

  test.afterAll(async () => {
    await deleteRoutes(createdRouteIds);
  });

  test('401 for guests and 403 for passengers on every admin route endpoint', async ({ request }) => {
    const body = { originCountry: 'UA', destinationCountry: 'NO', originCity: uniq(), destinationCity: 'Осло', durationHours: 40 };
    const fakeId = '00000000-0000-4000-8000-000000000000';
    const calls = [
      (h?: Record<string, string>) => request.get(`${API}/admin/routes`, { headers: h }),
      (h?: Record<string, string>) => request.post(`${API}/admin/routes`, { data: body, headers: h }),
      (h?: Record<string, string>) => request.patch(`${API}/admin/routes/${fakeId}`, { data: { durationHours: 10 }, headers: h }),
      (h?: Record<string, string>) => request.delete(`${API}/admin/routes/${fakeId}`, { headers: h }),
    ];
    for (const call of calls) {
      expect((await call()).status()).toBe(401);
      expect((await call({ Authorization: `Bearer ${passengerToken}` })).status()).toBe(403);
    }
    // Nothing was created by the rejected POSTs.
    const all = (await (await request.get(`${API}/admin/routes`, { headers: auth() })).json()).data;
    expect(all.some((r: { originCity: string }) => r.originCity === body.originCity)).toBe(false);
  });

  test('validation: unknown country, blank city, bad hours → 400', async ({ request }) => {
    const good = { originCountry: 'UA', destinationCountry: 'NO', originCity: uniq(), destinationCity: 'Осло', durationHours: 40 };
    const bad = [
      { ...good, originCountry: 'DE' },
      { ...good, destinationCountry: 'Norway' },
      { ...good, originCity: '   ' },
      { ...good, destinationCity: '' },
      { ...good, durationHours: 0 },
      { ...good, durationHours: 201 },
    ];
    for (const data of bad) {
      const res = await request.post(`${API}/admin/routes`, { data, headers: auth() });
      expect(res.status(), JSON.stringify(data)).toBe(400);
    }
    // Legacy POST /routes shares the same DTO.
    const legacy = await request.post(`${API}/routes`, { data: { ...good, originCountry: 'DE' }, headers: auth() });
    expect(legacy.status()).toBe(400);

    // PATCH validates too.
    const created = await request.post(`${API}/admin/routes`, { data: good, headers: auth() });
    expect(created.status()).toBe(201);
    const id = (await created.json()).data.id as string;
    createdRouteIds.push(id);
    for (const data of [{ originCountry: 'XX' }, { originCity: '  ' }]) {
      const res = await request.patch(`${API}/admin/routes/${id}`, { data, headers: auth() });
      expect(res.status(), JSON.stringify(data)).toBe(400);
    }
  });

  test('create → list → update → hide → delete; hidden routes stay out of public GET /routes', async ({ request }) => {
    const originCity = uniq();
    const create = await request.post(`${API}/admin/routes`, {
      data: { originCountry: 'UA', destinationCountry: 'NO', originCity: `  ${originCity}  `, destinationCity: 'Осло', durationHours: 40 },
      headers: auth(),
    });
    expect(create.status()).toBe(201);
    const route = (await create.json()).data;
    createdRouteIds.push(route.id);
    // City is trimmed; new routes are active by default.
    expect(route.originCity).toBe(originCity);
    expect(route.active).toBe(true);

    const publicIds = async () =>
      ((await (await request.get(`${API}/routes`)).json()).data as { id: string }[]).map((r) => r.id);
    expect(await publicIds()).toContain(route.id);

    const adminList = (await (await request.get(`${API}/admin/routes`, { headers: auth() })).json()).data;
    expect(adminList.map((r: { id: string }) => r.id)).toContain(route.id);

    const upd = await request.patch(`${API}/admin/routes/${route.id}`, {
      data: { destinationCity: 'Берген', durationHours: 44 },
      headers: auth(),
    });
    expect(upd.status()).toBe(200);
    const updated = (await upd.json()).data;
    expect(updated.destinationCity).toBe('Берген');
    expect(updated.durationHours).toBe(44);
    expect(updated.originCity).toBe(originCity);

    // Hidden: gone from the public list, still in the admin list.
    const hide = await request.patch(`${API}/admin/routes/${route.id}`, { data: { active: false }, headers: auth() });
    expect(hide.status()).toBe(200);
    expect(await publicIds()).not.toContain(route.id);
    const adminAfterHide = (await (await request.get(`${API}/admin/routes`, { headers: auth() })).json()).data;
    expect(adminAfterHide.find((r: { id: string }) => r.id === route.id)?.active).toBe(false);

    const del = await request.delete(`${API}/admin/routes/${route.id}`, { headers: auth() });
    expect(del.status()).toBe(200);
    const adminAfterDelete = (await (await request.get(`${API}/admin/routes`, { headers: auth() })).json()).data;
    expect(adminAfterDelete.map((r: { id: string }) => r.id)).not.toContain(route.id);

    // Unknown id → 404 on PATCH and DELETE.
    expect((await request.patch(`${API}/admin/routes/${route.id}`, { data: { durationHours: 5 }, headers: auth() })).status()).toBe(404);
    expect((await request.delete(`${API}/admin/routes/${route.id}`, { headers: auth() })).status()).toBe(404);
  });

  test('admin routes page lists a route created via the API', async ({ request, page, context }) => {
    const originCity = uniq();
    const create = await request.post(`${API}/admin/routes`, {
      data: { originCountry: 'UA', destinationCountry: 'SE', originCity, destinationCity: 'Стокгольм', durationHours: 30 },
      headers: auth(),
    });
    expect(create.status()).toBe(201);
    createdRouteIds.push((await create.json()).data.id);

    await setAuthCookie(context, adminToken);
    await page.goto(`${BASE}/admin/routes`);
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 1, name: 'Маршрути на сайті' })).toBeVisible();
    await expect(main.getByText(originCity)).toBeVisible();
  });
});

// ── Home page list, fed by GET /routes ──
async function mockRoutes(page: Page, routes: unknown[]) {
  await page.route(/\/api\/routes(\?.*)?$/, async (route) => {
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
      body: JSON.stringify({ data: routes, error: null }),
    });
  });
}

test.describe('Home page routes list', () => {
  const NEXT = makeRun('33333333-3333-4333-8333-333333333333', 7, 5);

  test('renders the routes returned by GET /routes', async ({ page }) => {
    await mockScheduleRuns(page, [NEXT]);
    await mockRoutes(page, [
      { id: 'r1', originCountry: 'UA', destinationCountry: 'NO', originCity: 'Тестоград', destinationCity: 'Фйордвіль', durationHours: 37, active: true },
      { id: 'r2', originCountry: 'UA', destinationCountry: 'SE', originCity: 'Перевірськ', destinationCity: 'Шведбург', durationHours: 29, active: true },
    ]);
    await page.goto(BASE);
    const main = page.getByRole('main');

    await expect(main.getByRole('heading', { level: 2, name: ROUTES_TITLE })).toBeVisible();
    for (const city of ['Тестоград', 'Фйордвіль', 'Перевірськ', 'Шведбург']) {
      await expect(main.getByText(city, { exact: true })).toBeVisible();
    }
    await expect(main.getByText('~37 год', { exact: true })).toBeVisible();
    await expect(main.getByText('~29 год', { exact: true })).toBeVisible();
    // The old hardcoded routes are gone.
    await expect(main.getByText('Kyiv', { exact: true })).toHaveCount(0);
  });

  test('empty GET /routes hides the section', async ({ page }) => {
    await mockScheduleRuns(page, [NEXT]);
    await mockRoutes(page, []);
    await page.goto(BASE);
    const main = page.getByRole('main');
    // Wait for the page to be rendered with data before asserting absence.
    await expect(main.getByRole('heading', { level: 2, name: /Рейс №7/ })).toBeVisible();
    await expect(main.getByRole('heading', { name: ROUTES_TITLE })).toHaveCount(0);
  });
});

// ── Home next-run card: pickNextRun ──
test.describe('Home next-run card picks the nearest departure', () => {
  test('underway run whose passengers still leave ahead is shown before a later run', async ({ page }) => {
    // parcels left yesterday, passengers leave tomorrow
    const UNDERWAY = makeRun('55555555-5555-4555-8555-555555555555', 3, -1);
    const LATER = makeRun('66666666-6666-4666-8666-666666666666', 4, 20);
    await mockScheduleRuns(page, [UNDERWAY, LATER]);
    await page.goto(BASE);
    const main = page.getByRole('main');

    await expect(main.getByRole('heading', { level: 2, name: /Рейс №3/ })).toBeVisible();
    await expect(main.getByText(/Рейс №4/)).toHaveCount(0);
    await expect(main.getByRole('link', { name: /Забронювати місце — Рейс №3/ })).toHaveAttribute(
      'href',
      `/uk/book/${UNDERWAY.id}`,
    );
  });

  test('run with both departures behind is skipped for a later run', async ({ page }) => {
    // parcels -3, passengers -1: both departures gone, still at destination
    const GONE = makeRun('77777777-7777-4777-8777-777777777777', 5, -3);
    const LATER = makeRun('88888888-8888-4888-8888-888888888888', 6, 20);
    await mockScheduleRuns(page, [GONE, LATER]);
    await page.goto(BASE);
    const main = page.getByRole('main');

    await expect(main.getByRole('heading', { level: 2, name: /Рейс №6/ })).toBeVisible();
    await expect(main.getByText(/Рейс №5\b/)).toHaveCount(0);
  });

  test('only an underway run left → it is shown as a fallback', async ({ page }) => {
    const GONE = makeRun('99999999-9999-4999-8999-999999999999', 9, -3);
    await mockScheduleRuns(page, [GONE]);
    await page.goto(BASE);
    await expect(page.getByRole('main').getByRole('heading', { level: 2, name: /Рейс №9/ })).toBeVisible();
  });
});

// ── Footer "Account" column ──
test.describe('Footer account links', () => {
  const accountNav = (page: Page) => page.getByRole('contentinfo').getByRole('navigation', { name: 'Акаунт' });

  test('logged out → login and register', async ({ page }) => {
    await page.goto(BASE);
    const nav = accountNav(page);
    await expect(nav.getByRole('link', { name: 'Увійти' })).toHaveAttribute('href', '/uk/login');
    await expect(nav.getByRole('link', { name: 'Реєстрація' })).toHaveAttribute('href', '/uk/register');
    await expect(nav.getByRole('link', { name: 'Кабінет' })).toHaveCount(0);
  });

  test('logged in → dashboard, no tickets link', async ({ page, context, request }) => {
    const { accessToken } = await registerUser(request);
    expect(accessToken).toBeTruthy();
    await setAuthCookie(context, accessToken!);
    await page.goto(BASE);
    const nav = accountNav(page);
    await expect(nav.getByRole('link', { name: 'Кабінет' })).toHaveAttribute('href', '/uk/dashboard');
    // The seat-map "My tickets" page was removed; the account nav links only the dashboard.
    await expect(nav.getByRole('link', { name: 'Мої квитки' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Увійти' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Реєстрація' })).toHaveCount(0);
  });
});

// ── Cookie banner was removed ──
test('no cookie banner on first visit', async ({ page }) => {
  await page.goto(BASE);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  // Give client effects time to mount anything they would have mounted.
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('button', { name: /^(Прийняти|Відхилити)$/ })).toHaveCount(0);
  await expect(page.getByText('Ми використовуємо лише необхідні файли cookie', { exact: false })).toHaveCount(0);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('cookie')))).toEqual([]);
});
