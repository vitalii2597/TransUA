import { test, expect } from '@playwright/test';
import { registerUser, loginUser } from './helpers/auth';
import {
  setUserRole,
  createScheduleRun,
  deleteScheduleRuns,
  createParcelRequests,
  getParcelRequestsByRun,
  deleteRoutes,
  countResetTokens,
} from './helpers/db';

const BASE = 'http://localhost:3000/uk';
const API = 'http://localhost:3001/api';

const DAY = 86400000;
const day = (offset: number) => {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return new Date(d.getTime() + offset * DAY);
};

const randomPhone = () => `+47${String(Math.floor(10000000 + Math.random() * 89999999))}`;

test.describe.serial('Security hardening', () => {
  let adminEmail: string;
  let adminToken: string;
  let passengerToken: string;
  const createdRouteIds: string[] = [];
  const createdRunIds: string[] = [];

  test.beforeAll(async ({ request }) => {
    const admin = await registerUser(request);
    adminEmail = admin.email;
    await setUserRole(adminEmail, 'ADMIN');
    adminToken = (await loginUser(request, adminEmail))!;
    expect(adminToken).toBeTruthy();
    passengerToken = (await registerUser(request)).accessToken!;
    expect(passengerToken).toBeTruthy();
  });

  test.afterAll(async () => {
    await deleteRoutes(createdRouteIds);
    await deleteScheduleRuns(createdRunIds);
  });

  test('POST /routes: 401 for guests, 403 for passengers, admin can create', async ({ request }) => {
    const route = {
      originCountry: 'UA',
      destinationCountry: 'NO',
      originCity: `E2E City ${Date.now()}`,
      destinationCity: 'Oslo',
      durationHours: 40,
    };
    const before = (await (await request.get(`${API}/routes`)).json()).data.length;

    const guest = await request.post(`${API}/routes`, { data: route });
    expect(guest.status()).toBe(401);

    const passenger = await request.post(`${API}/routes`, {
      data: route,
      headers: { Authorization: `Bearer ${passengerToken}` },
    });
    expect(passenger.status()).toBe(403);

    // Nothing was created by the rejected calls.
    expect((await (await request.get(`${API}/routes`)).json()).data.length).toBe(before);

    // Admin validation still applies (blank city).
    const blank = await request.post(`${API}/routes`, {
      data: { ...route, originCity: '   ' },
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(blank.status()).toBe(400);

    const ok = await request.post(`${API}/routes`, {
      data: route,
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(ok.status()).toBe(201);
    const id = (await ok.json()).data.id as string;
    expect(id).toBeTruthy();
    createdRouteIds.push(id);
  });

  test('trip status endpoints reject an invalid status with 400', async ({ request }) => {
    const auth = { Authorization: `Bearer ${adminToken}` };
    const trips = (await (await request.get(`${API}/admin/trips`, { headers: auth })).json()).data;
    expect(trips.length).toBeGreaterThan(0);
    const trip = trips[0];

    for (const data of [{ status: 'BOGUS' }, { status: 'scheduled' }, {}]) {
      const res = await request.patch(`${API}/admin/trips/${trip.id}/status`, { headers: auth, data });
      expect(res.status()).toBe(400);
    }
    // Rejected calls left the trip alone.
    const after = (await (await request.get(`${API}/trips/${trip.id}`)).json()).data;
    expect(after.status).toBe(trip.status);

    // A valid status passes validation (unknown trip → 404, so the real trip isn't changed).
    const unknown = await request.patch(`${API}/admin/trips/00000000-0000-0000-0000-000000000000/status`, {
      headers: auth,
      data: { status: 'CANCELLED' },
    });
    expect(unknown.status()).toBe(404);

    // Driver endpoint validates the same way.
    const driver = await registerUser(request);
    await setUserRole(driver.email, 'DRIVER');
    const driverToken = (await loginUser(request, driver.email))!;
    const bad = await request.patch(`${API}/driver/trips/${trip.id}/status`, {
      headers: { Authorization: `Bearer ${driverToken}` },
      data: { status: 'BOGUS' },
    });
    expect(bad.status()).toBe(400);
  });

  test('register rejects a password over 128 characters', async ({ request }) => {
    const res = await request.post(`${API}/auth/register`, {
      data: {
        firstName: 'Test',
        lastName: 'User',
        phone: '+380991234567',
        email: `e2e_${Date.now()}_long@test.com`,
        password: 'A1!' + 'a'.repeat(126),
        preferredLang: 'uk',
      },
    });
    expect(res.status()).toBe(400);
  });

  test('login rejects a password over 128 characters', async ({ request }) => {
    const res = await request.post(`${API}/auth/login`, {
      data: {
        email: `e2e_${Date.now()}_long@test.com`,
        password: 'A1!' + 'a'.repeat(126),
      },
    });
    expect(res.status()).toBe(400);
  });

  test('forgot-password: a second request within the cooldown issues no new token', async ({ request }) => {
    const user = await registerUser(request);
    const send = () => request.post(`${API}/auth/forgot-password`, { data: { email: user.email, locale: 'uk' } });

    const first = await send();
    expect(first.ok()).toBeTruthy();
    // The token is issued after the response is sent.
    await expect.poll(() => countResetTokens(user.email)).toBe(1);

    const second = await send();
    expect(second.ok()).toBeTruthy();
    expect((await second.json()).data).toEqual({ sent: true });
    // Give the background work time to run, then check nothing new was stored.
    await new Promise((r) => setTimeout(r, 1500));
    expect(await countResetTokens(user.email)).toBe(1);
  });

  test('parcel request on a full run: 409 RUN_FULL and the form says to call', async ({ page, request }) => {
    const parcelsOffset = 45;
    const dates = {
      parcelsDate: day(parcelsOffset),
      parcelsCutoff: day(parcelsOffset - 1),
      passengersDate: day(parcelsOffset + 2),
      destinationStart: day(parcelsOffset + 4),
      destinationEnd: day(parcelsOffset + 7),
      returnDate: day(parcelsOffset + 7),
    };
    const month = dates.parcelsDate.toISOString().slice(0, 7);
    let runId = '';
    for (let i = 0; !runId; i++) {
      try {
        runId = await createScheduleRun(month, 900 + Math.floor(Math.random() * 99), dates);
      } catch (e) {
        if (i > 5) throw e;
      }
    }
    createdRunIds.push(runId);

    // One below the cap: the next request still goes through.
    await createParcelRequests(runId, 299);
    const body = (phone: string) => ({
      scheduleRunId: runId,
      direction: 'TO_UKRAINE',
      senderName: 'E2E Full Run',
      phone,
      pickupAddress: 'Ringgata 6, 1890 Rakkestad',
    });
    const last = await request.post(`${API}/parcel-requests`, { data: body(randomPhone()) });
    expect(last.status()).toBe(201);
    expect((await last.json()).data.id).toBeTruthy();

    // At 300 NEW the run is full and the API says so openly.
    const full = await request.post(`${API}/parcel-requests`, { data: body(randomPhone()) });
    expect(full.status()).toBe(409);
    expect((await full.json()).error.code).toBe('RUN_FULL');
    expect(await getParcelRequestsByRun(runId)).toHaveLength(300);

    // The public form shows the runFull message instead of a fake success.
    await page.goto(`${BASE}/parcels/request?run=${runId}`);
    await expect(page.locator('#scheduleRunId')).toHaveValue(runId);
    await page.locator('#senderName').fill('E2E Full Run UI');
    await page.locator('#phone').fill(randomPhone());
    await page.locator('#pickupAddress').fill('Ringgata 6, 1890 Rakkestad');
    await page.getByRole('button', { name: 'Надіслати заявку' }).click();
    await expect(page.getByRole('main').getByRole('alert')).toContainText('Онлайн-заявки на цей рейс тимчасово не приймаються');
    await expect(page.getByRole('heading', { name: 'Заявку надіслано' })).toHaveCount(0);
    expect(await getParcelRequestsByRun(runId)).toHaveLength(300);
  });
});
