import { test, expect, APIRequestContext } from '@playwright/test';
import { registerUser, loginUser, setAuthCookie } from './helpers/auth';
import {
  setUserRole,
  createScheduleRun,
  deleteScheduleRuns,
  getParcelRequestsByRun,
  scheduleRunExists,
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
const monthOf = (d: Date) => d.toISOString().slice(0, 7);

/** Dates following the corridor's fixed offsets from the parcels departure day. */
const runDates = (parcelsOffset: number) => ({
  parcelsDate: day(parcelsOffset),
  parcelsCutoff: day(parcelsOffset - 1),
  passengersDate: day(parcelsOffset + 2),
  destinationStart: day(parcelsOffset + 4),
  destinationEnd: day(parcelsOffset + 7),
  returnDate: day(parcelsOffset + 7),
});

// Unique per test run: random 8-digit Norwegian-looking number.
const randomDigits = () => String(Math.floor(10000000 + Math.random() * 89999999));
const randomPhone = () => `+47${randomDigits()}`;
// High run numbers so the e2e runs never collide with real (month, number) pairs in the dev DB.
const randomRunNumber = () => 900 + Math.floor(Math.random() * 99);

const S = {
  requestParcel: 'Заявка на посилку',
  submit: 'Надіслати заявку',
  successTitle: 'Заявку надіслано',
  invalidPhone: 'Невірний номер телефону',
  required: 'Обов’язкове поле',
  pickupCta: 'Залишити заявку',
  adminTitle: 'Заявки на посилки',
  status: 'Статус',
  run: 'Рейс',
  pickupDate: 'Дата забору',
  deleteRequest: 'Видалити заявку',
  statusConfirmed: 'Записано',
};

test.describe.serial('Parcel pickup requests', () => {
  // Both parcel windows open (cutoff and destination end in the future).
  let openRun: { id: string; month: string; number: number };
  // Both parcel windows closed but the return leg is still upcoming, so the run is listed and bookable.
  let closedRun: { id: string; month: string; number: number };
  // Used only by the run-deletion test.
  let deleteRun: { id: string; month: string; number: number };
  const createdRunIds: string[] = [];

  let adminEmail: string;
  let adminToken: string;

  test.beforeAll(async ({ request }) => {
    const mk = async (dates: ReturnType<typeof runDates>) => {
      const month = monthOf(dates.parcelsDate);
      let number = randomRunNumber();
      // Retry on the rare (month, number) clash.
      for (let i = 0; ; i++) {
        try {
          const id = await createScheduleRun(month, number, dates);
          createdRunIds.push(id);
          return { id, month, number };
        } catch (e) {
          if (i > 5) throw e;
          number = randomRunNumber();
        }
      }
    };
    openRun = await mk(runDates(40));
    closedRun = await mk({
      parcelsDate: day(-10),
      parcelsCutoff: day(-11),
      passengersDate: day(-8),
      destinationStart: day(-4),
      destinationEnd: day(-1),
      returnDate: day(2),
    });
    deleteRun = await mk(runDates(50));

    const admin = await registerUser(request);
    adminEmail = admin.email;
    await setUserRole(adminEmail, 'ADMIN');
    adminToken = (await loginUser(request, adminEmail))!;
    expect(adminToken).toBeTruthy();
  });

  test.afterAll(async () => {
    await deleteScheduleRuns(createdRunIds);
    if (adminEmail) await setUserRole(adminEmail, 'PASSENGER');
  });

  async function apiCreate(request: APIRequestContext, data: Record<string, unknown>) {
    return request.post(`${API}/parcel-requests`, {
      data: {
        scheduleRunId: openRun.id,
        direction: 'TO_UKRAINE',
        senderName: 'E2E Sender',
        phone: randomPhone(),
        pickupAddress: 'Ringgata 6, 1890 Rakkestad',
        ...data,
      },
    });
  }

  async function fillForm(
    page: import('@playwright/test').Page,
    v: { name: string; phone: string; address: string; comment?: string },
  ) {
    await page.locator('#senderName').fill(v.name);
    await page.locator('#phone').fill(v.phone);
    await page.locator('#pickupAddress').fill(v.address);
    if (v.comment) await page.locator('#comment').fill(v.comment);
  }

  test('guest submits from the /trips button with the run preselected', async ({ page }) => {
    await page.context().clearCookies();
    await page.goto(`${BASE}/trips`);
    const link = page.locator(`a[href="/uk/parcels/request?run=${openRun.id}"]`);
    await expect(link).toBeVisible();
    await expect(link).toHaveText(new RegExp(S.requestParcel));
    await link.click();
    await page.waitForURL(`${BASE}/parcels/request?run=${openRun.id}`);

    await expect(page.locator('#scheduleRunId')).toHaveValue(openRun.id);

    const phone = randomPhone();
    const name = `E2E Guest ${Date.now()}`;
    await fillForm(page, { name, phone, address: 'Ringgata 6, 1890 Rakkestad', comment: 'e2e parcel request' });
    await page.getByRole('button', { name: S.submit }).click();

    await expect(page.getByRole('heading', { name: S.successTitle })).toBeVisible();
    await expect(page.getByRole('status')).toContainText(phone);

    const rows = (await getParcelRequestsByRun(openRun.id)).filter((r) => r.phone === phone);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      senderName: name,
      direction: 'TO_UKRAINE',
      pickupAddress: 'Ringgata 6, 1890 Rakkestad',
      comment: 'e2e parcel request',
      status: 'NEW',
      extraPhone: null,
      pickupDate: null,
    });
  });

  test('/parcels CTA links to the request form', async ({ page }) => {
    await page.goto(`${BASE}/parcels`);
    const cta = page.getByRole('link', { name: S.pickupCta });
    await expect(cta).toHaveAttribute('href', '/uk/parcels/request');
    await cta.click();
    await page.waitForURL(`${BASE}/parcels/request`);
    await expect(page.getByRole('button', { name: S.submit })).toBeVisible();
  });

  test('honeypot filled: shows success but stores nothing', async ({ page, request }) => {
    await page.goto(`${BASE}/parcels/request?run=${openRun.id}`);
    await expect(page.locator('#scheduleRunId')).toHaveValue(openRun.id);
    const phone = randomPhone();
    await fillForm(page, { name: 'E2E Bot', phone, address: 'Botgata 1' });
    // Hidden off-screen field that only bots fill.
    await page.locator('#website').fill('https://spam.example', { force: true });
    await page.getByRole('button', { name: S.submit }).click();

    await expect(page.getByRole('heading', { name: S.successTitle })).toBeVisible();
    expect((await getParcelRequestsByRun(openRun.id)).filter((r) => r.phone === phone)).toHaveLength(0);

    // Same at the API level: a fake success with no id.
    const apiPhone = randomPhone();
    const res = await apiCreate(request, { phone: apiPhone, website: 'x' });
    expect(res.status()).toBe(201);
    expect((await res.json()).data).toEqual({ id: null });
    expect((await getParcelRequestsByRun(openRun.id)).filter((r) => r.phone === apiPhone)).toHaveLength(0);
  });

  test('validation: required fields and a bad phone are rejected', async ({ page, request }) => {
    await page.goto(`${BASE}/parcels/request?run=${openRun.id}`);
    await expect(page.locator('#scheduleRunId')).toHaveValue(openRun.id);
    const before = (await getParcelRequestsByRun(openRun.id)).length;

    await page.getByRole('button', { name: S.submit }).click();
    await expect(page.getByText(S.required).first()).toBeVisible();

    await fillForm(page, { name: 'E2E Bad Phone', phone: '12ab', address: 'Somewhere 1' });
    await page.locator('#extraPhone').fill('123');
    await page.getByRole('button', { name: S.submit }).click();
    await expect(page.getByText(S.invalidPhone)).toHaveCount(2);
    await expect(page.getByRole('heading', { name: S.successTitle })).toHaveCount(0);
    expect((await getParcelRequestsByRun(openRun.id)).length).toBe(before);

    // The API enforces the same rule on its own.
    const res = await apiCreate(request, { phone: '12ab' });
    expect(res.status()).toBe(400);
    const res2 = await apiCreate(request, { senderName: '   ' });
    expect(res2.status()).toBe(400);
    expect((await getParcelRequestsByRun(openRun.id)).length).toBe(before);
  });

  test('phone with spaces and brackets is accepted and normalised', async ({ page, request }) => {
    await page.goto(`${BASE}/parcels/request?run=${openRun.id}`);
    await expect(page.locator('#scheduleRunId')).toHaveValue(openRun.id);
    const d = randomDigits();
    const typed = `+47 ${d.slice(0, 3)} (${d.slice(3, 5)}) ${d.slice(5)}`;
    await fillForm(page, { name: 'E2E Spaced Phone', phone: typed, address: 'Storgata 2, Oslo' });
    const ex = randomDigits();
    await page.locator('#extraPhone').fill(`+380 (${ex.slice(0, 2)}) ${ex.slice(2, 5)}-${ex.slice(5)}`);
    await page.getByRole('button', { name: S.submit }).click();
    await expect(page.getByRole('heading', { name: S.successTitle })).toBeVisible();

    const rows = (await getParcelRequestsByRun(openRun.id)).filter((r) => r.phone === `+47${d}`);
    expect(rows).toHaveLength(1);
    expect(rows[0].extraPhone).toBe(`+380${ex}`);

    // The international 00 prefix is stored as +.
    const d2 = randomDigits();
    const res = await apiCreate(request, { phone: `0047 ${d2}` });
    expect(res.status()).toBe(201);
    expect((await getParcelRequestsByRun(openRun.id)).filter((r) => r.phone === `+47${d2}`)).toHaveLength(1);
  });

  test('per-phone cap: a 4th pending request for the same run is silently dropped', async ({ page, request }) => {
    const d = randomDigits();
    const phone = `+47${d}`;
    // Three NEW requests, written in different formats — they all count as the same number.
    for (const p of [phone, `+47 ${d}`, `0047${d}`]) {
      const res = await apiCreate(request, { phone: p });
      expect(res.status()).toBe(201);
    }
    // Over the cap the API answers like a success (no probing/lock-out signal) but stores nothing.
    const res = await apiCreate(request, { phone });
    expect(res.status()).toBe(201);
    expect((await res.json()).data.id).toBeNull();

    await page.goto(`${BASE}/parcels/request?run=${openRun.id}`);
    await expect(page.locator('#scheduleRunId')).toHaveValue(openRun.id);
    await fillForm(page, { name: 'E2E Capped', phone, address: 'Capgata 3' });
    await page.getByRole('button', { name: S.submit }).click();
    await expect(page.getByRole('heading', { name: S.successTitle })).toBeVisible();
    expect((await getParcelRequestsByRun(openRun.id)).filter((r) => r.phone === phone)).toHaveLength(3);
  });

  test('control and bidi-override characters are stripped from free text', async ({ request }) => {
    const d = randomDigits();
    const res = await apiCreate(request, { phone: `+47${d}`, senderName: 'Ev\u202Eil\u0007', comment: 'line1\nline2\u200F' });
    expect(res.status()).toBe(201);
    const row = (await getParcelRequestsByRun(openRun.id)).find((r) => r.phone === `+47${d}`)!;
    expect(row.senderName).toBe('Evil');
    expect(row.comment).toBe('line1\nline2');
  });

  test('closed-window run is not offered and the API rejects it', async ({ page, request }) => {
    await page.goto(`${BASE}/trips`);
    // Still listed and bookable (return leg upcoming) …
    await expect(page.locator(`a[href="/uk/book/${closedRun.id}"]`)).toBeVisible();
    // … but no parcel request button for it.
    await expect(page.locator(`a[href="/uk/parcels/request?run=${closedRun.id}"]`)).toHaveCount(0);
    await expect(page.locator(`a[href="/uk/parcels/request?run=${openRun.id}"]`)).toBeVisible();

    // Deep-linking the closed run does not preselect it; it isn't an option in either direction.
    await page.goto(`${BASE}/parcels/request?run=${closedRun.id}`);
    const select = page.locator('#scheduleRunId');
    await expect(select).toBeVisible();
    await expect(select).not.toHaveValue(closedRun.id);
    await expect(select.locator(`option[value="${closedRun.id}"]`)).toHaveCount(0);
    await page.getByText('З України в Норвегію').click();
    await expect(select.locator(`option[value="${closedRun.id}"]`)).toHaveCount(0);

    for (const direction of ['TO_NORWAY', 'TO_UKRAINE']) {
      const res = await apiCreate(request, { scheduleRunId: closedRun.id, direction });
      expect(res.status()).toBe(400);
      expect((await res.json()).error.code).toBe('RUN_CLOSED');
    }
    expect(await getParcelRequestsByRun(closedRun.id)).toHaveLength(0);
  });

  test('admin sees the request, changes status and pickup date, and deletes it', async ({ page, request }) => {
    const phone = randomPhone();
    const name = `E2E Admin Flow ${Date.now()}`;
    const res = await apiCreate(request, { phone, senderName: name, comment: 'admin flow' });
    expect(res.status()).toBe(201);
    const id = (await res.json()).data.id as string;
    const dbRow = async () => (await getParcelRequestsByRun(openRun.id)).find((r) => r.id === id);

    await setAuthCookie(page.context(), adminToken);
    await page.goto(`${BASE}/admin/parcel-requests`);
    await expect(page.getByRole('heading', { name: S.adminTitle })).toBeVisible();

    // Filter to our run so the row is on page 1 regardless of other data.
    await page
      .getByRole('combobox', { name: S.run })
      .selectOption({ label: `${openRun.month} #${openRun.number}` });

    const row = page.getByRole('row').filter({ hasText: name });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(phone);
    await expect(row).toContainText('admin flow');
    await expect(row).toContainText(`${openRun.month} #${openRun.number}`);

    // Status
    const select = row.getByRole('combobox', { name: S.status });
    await expect(select).toHaveValue('NEW');
    await select.selectOption({ label: S.statusConfirmed });
    await expect(select).toHaveValue('CONFIRMED');
    await expect.poll(async () => (await dbRow())?.status).toBe('CONFIRMED');

    // Pickup date saves on blur
    const pickupDay = day(42).toISOString().slice(0, 10);
    const dateInput = row.getByLabel(S.pickupDate);
    await dateInput.fill(pickupDay);
    await dateInput.blur();
    await expect
      .poll(async () => (await dbRow())?.pickupDate?.toISOString())
      .toBe(`${pickupDay}T00:00:00.000Z`);

    // Persisted across reload; status filter narrows to it.
    await page.reload();
    await page.getByRole('combobox', { name: S.run }).first().selectOption({ label: `${openRun.month} #${openRun.number}` });
    await page
      .getByRole('combobox', { name: S.status })
      .first()
      .selectOption({ label: S.statusConfirmed });
    await expect(row).toHaveCount(1);
    await expect(row.getByLabel(S.pickupDate)).toHaveValue(pickupDay);
    await expect(row.getByRole('combobox', { name: S.status })).toHaveValue('CONFIRMED');

    // Delete: dismissing the confirm keeps it …
    page.once('dialog', (d) => d.dismiss());
    await row.getByRole('button', { name: S.deleteRequest }).click();
    await expect(row).toHaveCount(1);
    expect(await dbRow()).toBeTruthy();

    // … accepting removes it.
    page.once('dialog', (d) => d.accept());
    await row.getByRole('button', { name: S.deleteRequest }).click();
    await expect(row).toHaveCount(0);
    await expect.poll(async () => (await dbRow()) ?? null).toBeNull();
  });

  test('deleting a run with an open parcel request is blocked', async ({ request }) => {
    const auth = { Authorization: `Bearer ${adminToken}` };
    const res = await apiCreate(request, { scheduleRunId: deleteRun.id, direction: 'TO_NORWAY' });
    expect(res.status()).toBe(201);
    const id = (await res.json()).data.id as string;

    const blocked = await request.delete(`${API}/admin/schedule-runs/${deleteRun.id}`, { headers: auth });
    expect(blocked.status()).toBe(409);
    expect((await blocked.json()).error.code).toBe('SCHEDULE_RUN_HAS_REQUESTS');
    expect(await scheduleRunExists(deleteRun.id)).toBe(true);
    expect(await getParcelRequestsByRun(deleteRun.id)).toHaveLength(1);

    // A confirmed request is still open.
    const confirm = await request.patch(`${API}/admin/parcel-requests/${id}`, { headers: auth, data: { status: 'CONFIRMED' } });
    expect(confirm.ok()).toBeTruthy();
    expect((await request.delete(`${API}/admin/schedule-runs/${deleteRun.id}`, { headers: auth })).status()).toBe(409);

    // Once cancelled, the run can go and takes the cancelled request with it.
    const cancel = await request.patch(`${API}/admin/parcel-requests/${id}`, { headers: auth, data: { status: 'CANCELLED' } });
    expect(cancel.ok()).toBeTruthy();
    const ok = await request.delete(`${API}/admin/schedule-runs/${deleteRun.id}`, { headers: auth });
    expect(ok.ok()).toBeTruthy();
    expect(await scheduleRunExists(deleteRun.id)).toBe(false);
    expect(await getParcelRequestsByRun(deleteRun.id)).toHaveLength(0);
  });

  test('admin parcel-request endpoints require an admin', async ({ request }) => {
    const guest = await request.get(`${API}/admin/parcel-requests`);
    expect(guest.status()).toBe(401);
    const passenger = await registerUser(request);
    const asPassenger = await request.get(`${API}/admin/parcel-requests`, {
      headers: { Authorization: `Bearer ${passenger.accessToken}` },
    });
    expect(asPassenger.status()).toBe(403);
  });
});
