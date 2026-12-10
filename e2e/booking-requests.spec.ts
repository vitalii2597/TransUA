import { test, expect, APIRequestContext, Page } from '@playwright/test';
import { registerUser, loginUser, setAuthCookie } from './helpers/auth';
import { setUserRole, deleteBookingRequestsByMarker } from './helpers/db';

const BASE = 'http://localhost:3000/uk';
const API = 'http://localhost:3001/api';

// Every request this spec creates carries MARKER in its contact name (or comment), so rows can be
// found among other data and cleaned up afterwards — booking requests are public, no user link.
const MARKER_PREFIX = 'e2e-br-';
const MARKER = `${MARKER_PREFIX}${Date.now()}`;
let seq = 0;
const contact = (label: string) => `${label} ${MARKER}-${++seq}`;

const randomDigits = () => String(Math.floor(10000000 + Math.random() * 89999999));
const randomPhone = () => `+47${randomDigits()}`;

const S = {
  bookSeat: 'Забронювати місце',
  submit: 'Надіслати заявку',
  successTitle: 'Заявку надіслано',
  notFound: 'Рейс не знайдено або він уже завершився.',
  contactName: 'Ваше ім’я',
  required: 'Обов’язкове поле',
  invalidPhone: 'Невірний номер телефону',
  toNorway: 'Україна → Норвегія',
  status: 'Статус',
  statusConfirmed: 'Підтверджена',
  deleteRequest: 'Видалити заявку',
};

interface RunRow {
  id: string;
  month: string;
  passengersDate: string;
  returnDate: string;
}

async function getRuns(request: APIRequestContext): Promise<RunRow[]> {
  const res = await request.get(`${API}/schedule-runs`);
  expect(res.ok()).toBeTruthy();
  return (await res.json()).data;
}

const todayUtc = () => {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d;
};

// Uses an existing upcoming run (the seed creates runs relative to today): this suite never creates or deletes schedule runs.
async function upcomingRun(request: APIRequestContext): Promise<RunRow> {
  const run = (await getRuns(request)).find((r) => new Date(r.passengersDate) >= todayUtc());
  expect(run, 'expected an upcoming schedule run in the DB (run the seed)').toBeTruthy();
  return run!;
}

async function pastRun(request: APIRequestContext): Promise<RunRow> {
  const run = (await getRuns(request)).find((r) => new Date(r.returnDate) < todayUtc());
  expect(run, 'expected a fully past schedule run in the DB (run the seed)').toBeTruthy();
  return run!;
}

test.describe.serial('Booking requests', () => {
  let run: RunRow;
  let passengerToken: string;
  let adminEmail: string;
  let adminToken: string;

  test.beforeAll(async ({ request }) => {
    run = await upcomingRun(request);

    const passenger = await registerUser(request, { firstName: 'Олена', lastName: 'Тестова' });
    passengerToken = passenger.accessToken!;
    expect(passengerToken).toBeTruthy();

    const admin = await registerUser(request);
    adminEmail = admin.email;
    await setUserRole(adminEmail, 'ADMIN');
    // Role is carried in the JWT, so log in again after promoting.
    adminToken = (await loginUser(request, adminEmail))!;
    expect(adminToken).toBeTruthy();
  });

  test.afterAll(async () => {
    // Prefix, not just this run's marker: also sweeps rows left behind by an aborted earlier run,
    // whose NEW requests would otherwise block deleting the seeded run.
    await deleteBookingRequestsByMarker(MARKER_PREFIX);
    if (adminEmail) await setUserRole(adminEmail, 'PASSENGER');
  });

  /** This run's requests as the admin API returns them (newest first). */
  async function mine(request: APIRequestContext) {
    const res = await request.get(`${API}/admin/booking-requests?limit=100`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(res.ok()).toBeTruthy();
    return ((await res.json()).data as any[]).filter(
      (r) => r.contactName?.includes(MARKER) || r.comment?.includes(MARKER),
    );
  }

  async function apiCreate(request: APIRequestContext, data: Record<string, unknown>) {
    return request.post(`${API}/booking-requests`, {
      data: {
        scheduleRunId: run.id,
        direction: 'TO_NORWAY',
        passengers: 1,
        contactName: contact('E2E API'),
        fromCity: 'Київ',
        toCity: 'Осло',
        phone: randomPhone(),
        ...data,
      },
    });
  }

  async function fillForm(page: Page, v: { name: string; phone: string; comment?: string }) {
    await page.locator('#fromCity').fill('Київ');
    await page.locator('#toCity').fill('Осло');
    await page.getByLabel(S.contactName).fill(v.name);
    await page.locator('#phone').fill(v.phone);
    if (v.comment) await page.locator('#comment').fill(v.comment);
  }

  test('trips page shows the book button on an upcoming run only, and it opens the form logged out', async ({
    page,
    request,
  }) => {
    const past = await pastRun(request);
    await page.context().clearCookies();

    await page.goto(`${BASE}/trips`);
    const bookLink = page.locator(`a[href="/uk/book/${run.id}"]`);
    await expect(bookLink).toBeVisible();
    await expect(bookLink).toHaveText(new RegExp(S.bookSeat));
    await expect(page.locator(`a[href="/uk/book/${past.id}"]`)).toHaveCount(0);

    await bookLink.click();
    // No account needed any more: the form opens instead of bouncing to login.
    await page.waitForURL(`${BASE}/book/${run.id}`);
    await expect(page.getByRole('button', { name: S.submit })).toBeVisible();
    await expect(page.getByLabel(S.contactName)).toHaveValue('');
    await expect(page.locator('#phone')).toHaveValue('');
  });

  test('unknown run id shows not-found state', async ({ page }) => {
    await page.goto(`${BASE}/book/00000000-0000-4000-8000-000000000000`);
    await expect(page.getByText(S.notFound)).toBeVisible();
    await expect(page.getByRole('button', { name: S.submit })).toHaveCount(0);
  });

  test('fully past run shows not-found state', async ({ page, request }) => {
    const past = await pastRun(request);
    await page.goto(`${BASE}/book/${past.id}`);
    await expect(page.getByText(S.notFound)).toBeVisible();
  });

  test('guest submits the form and the request is stored without a user', async ({ page, request }) => {
    await page.context().clearCookies();
    await page.goto(`${BASE}/book/${run.id}`);
    await expect(page.getByRole('radio', { name: new RegExp(S.toNorway) })).toBeChecked();

    const d = randomDigits();
    const name = contact('E2E Guest');
    await page.locator('#passengers').fill('2');
    // Typed with spaces/brackets; stored normalised.
    await fillForm(page, { name, phone: `+47 ${d.slice(0, 3)} (${d.slice(3, 5)}) ${d.slice(5)}`, comment: 'e2e booking request' });
    await page.getByRole('button', { name: S.submit }).click();

    await expect(page.getByRole('heading', { name: S.successTitle })).toBeVisible();

    const rows = (await mine(request)).filter((r) => r.contactName === name);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      direction: 'TO_NORWAY',
      passengers: 2,
      fromCity: 'Київ',
      toCity: 'Осло',
      phone: `+47${d}`,
      comment: 'e2e booking request',
      status: 'NEW',
      user: null,
    });
    expect(rows[0].scheduleRun.month).toBe(run.month);
  });

  test('signed-in user gets name and phone prefilled', async ({ page, request }) => {
    await setAuthCookie(page.context(), passengerToken);
    await page.goto(`${BASE}/book/${run.id}`);

    // From the profile (registerUser's default phone).
    await expect(page.getByLabel(S.contactName)).toHaveValue('Олена Тестова');
    await expect(page.locator('#phone')).toHaveValue('+380991234567');

    // Mark the request via the comment; the prefilled name stays as is.
    const comment = `prefilled ${MARKER}`;
    await page.locator('#fromCity').fill('Львів');
    await page.locator('#toCity').fill('Берген');
    await page.locator('#comment').fill(comment);
    await page.getByRole('button', { name: S.submit }).click();
    await expect(page.getByRole('heading', { name: S.successTitle })).toBeVisible();

    const rows = (await mine(request)).filter((r) => r.comment === comment);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ contactName: 'Олена Тестова', phone: '+380991234567', fromCity: 'Львів', toCity: 'Берген' });
  });

  test('validation: name is required and a bad phone is rejected', async ({ page, request }) => {
    await page.context().clearCookies();
    await page.goto(`${BASE}/book/${run.id}`);
    const before = (await mine(request)).length;

    await page.getByRole('button', { name: S.submit }).click();
    await expect(page.getByText(S.required).first()).toBeVisible();

    await fillForm(page, { name: '   ', phone: '12ab' });
    await page.getByRole('button', { name: S.submit }).click();
    await expect(page.getByText(S.invalidPhone)).toBeVisible();
    await expect(page.getByText(S.required)).toHaveCount(1); // the blank name
    await expect(page.getByRole('heading', { name: S.successTitle })).toHaveCount(0);

    // The API enforces the same rules on its own.
    const noName = { scheduleRunId: run.id, direction: 'TO_NORWAY', passengers: 1, fromCity: 'Київ', toCity: 'Осло', phone: randomPhone() };
    expect((await request.post(`${API}/booking-requests`, { data: noName })).status()).toBe(400);
    expect((await apiCreate(request, { contactName: '   ' })).status()).toBe(400);
    expect((await apiCreate(request, { phone: '12ab' })).status()).toBe(400);
    expect((await mine(request)).length).toBe(before);
  });

  test('API is public and returns only the id', async ({ request }) => {
    const name = contact('E2E Public');
    const res = await apiCreate(request, { contactName: name });
    expect(res.status()).toBe(201);
    const data = (await res.json()).data;
    expect(Object.keys(data)).toEqual(['id']);
    expect(typeof data.id).toBe('string');
    expect((await mine(request)).filter((r) => r.id === data.id)).toHaveLength(1);
  });

  test('honeypot filled: shows success but stores nothing', async ({ page, request }) => {
    await page.context().clearCookies();
    await page.goto(`${BASE}/book/${run.id}`);
    const name = contact('E2E Bot');
    await fillForm(page, { name, phone: randomPhone() });
    // Hidden off-screen field that only bots fill.
    await page.locator('#website').fill('https://spam.example', { force: true });
    await page.getByRole('button', { name: S.submit }).click();

    await expect(page.getByRole('heading', { name: S.successTitle })).toBeVisible();
    expect((await mine(request)).filter((r) => r.contactName === name)).toHaveLength(0);

    // Same at the API level: a fake success with no id.
    const apiName = contact('E2E Bot API');
    const res = await apiCreate(request, { contactName: apiName, website: 'x' });
    expect(res.status()).toBe(201);
    expect((await res.json()).data).toEqual({ id: null });
    expect((await mine(request)).filter((r) => r.contactName === apiName)).toHaveLength(0);
  });

  test('per-phone cap: a 4th pending request for the same run is silently dropped', async ({ page, request }) => {
    const d = randomDigits();
    const phone = `+47${d}`;
    // Three NEW requests, written in different formats — they all count as the same number.
    for (const p of [phone, `+47 ${d}`, `0047${d}`]) {
      const res = await apiCreate(request, { phone: p, contactName: contact('E2E Capped') });
      expect(res.status()).toBe(201);
      expect((await res.json()).data.id).toBeTruthy();
    }
    // Over the cap the API answers like a success (no probing/lock-out signal) but stores nothing.
    const res = await apiCreate(request, { phone, contactName: contact('E2E Capped') });
    expect(res.status()).toBe(201);
    expect((await res.json()).data).toEqual({ id: null });

    await page.context().clearCookies();
    await page.goto(`${BASE}/book/${run.id}`);
    await fillForm(page, { name: contact('E2E Capped UI'), phone });
    await page.getByRole('button', { name: S.submit }).click();
    await expect(page.getByRole('heading', { name: S.successTitle })).toBeVisible();

    expect((await mine(request)).filter((r) => r.phone === phone)).toHaveLength(3);
  });

  test('control and bidi-override characters are stripped from free text', async ({ request }) => {
    const phone = randomPhone();
    const res = await apiCreate(request, {
      phone,
      contactName: `Ev‮il\u0007 ${MARKER}`,
      comment: 'line1\nline2‏',
    });
    expect(res.status()).toBe(201);
    const row = (await mine(request)).find((r) => r.phone === phone)!;
    expect(row.contactName).toBe(`Evil ${MARKER}`);
    expect(row.comment).toBe('line1\nline2');
  });

  test('admin page lists the request, changes its status and deletes it', async ({ page, request }) => {
    const name = contact('E2E Admin Flow');
    const phone = randomPhone();
    const res = await apiCreate(request, { contactName: name, phone, fromCity: 'Одеса', toCity: 'Ставангер' });
    expect(res.status()).toBe(201);
    const id = (await res.json()).data.id as string;
    const apiRow = async () => (await mine(request)).find((r) => r.id === id) ?? null;

    await setAuthCookie(page.context(), adminToken);
    await page.goto(`${BASE}/admin/booking-requests`);

    // Newest first, so our just-created request is on page 1.
    const row = page.getByRole('row').filter({ hasText: name });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('Одеса → Ставангер');
    await expect(row).toContainText(phone);

    const select = row.getByRole('combobox', { name: S.status });
    await expect(select).toHaveValue('NEW');
    await select.selectOption({ label: S.statusConfirmed });
    await expect(select).toHaveValue('CONFIRMED');
    await expect.poll(async () => (await apiRow())?.status).toBe('CONFIRMED');

    // Delete: dismissing the confirm keeps it …
    page.once('dialog', (d) => d.dismiss());
    await row.getByRole('button', { name: S.deleteRequest }).click();
    await expect(row).toHaveCount(1);
    expect(await apiRow()).toBeTruthy();

    // … accepting removes it.
    page.once('dialog', (d) => d.accept());
    await row.getByRole('button', { name: S.deleteRequest }).click();
    await expect(row).toHaveCount(0);
    await expect.poll(apiRow).toBeNull();

    // Gone for good: survives a reload, and a second delete is a 404.
    await page.reload();
    await expect(page.getByRole('row').filter({ hasText: name })).toHaveCount(0);
    const again = await request.delete(`${API}/admin/booking-requests/${id}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(again.status()).toBe(404);
    expect((await again.json()).error.code).toBe('BOOKING_REQUEST_NOT_FOUND');
  });

  test('admin booking-request endpoints require an admin', async ({ request }) => {
    const res = await apiCreate(request, { contactName: contact('E2E Authz') });
    const id = (await res.json()).data.id as string;
    expect(id).toBeTruthy();

    const passengerAuth = { Authorization: `Bearer ${passengerToken}` };
    expect((await request.get(`${API}/admin/booking-requests`)).status()).toBe(401);
    expect((await request.get(`${API}/admin/booking-requests`, { headers: passengerAuth })).status()).toBe(403);
    expect((await request.delete(`${API}/admin/booking-requests/${id}`)).status()).toBe(401);
    expect((await request.delete(`${API}/admin/booking-requests/${id}`, { headers: passengerAuth })).status()).toBe(403);
    // Still there.
    expect((await mine(request)).filter((r) => r.id === id)).toHaveLength(1);
  });
});
