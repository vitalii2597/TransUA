import { test, expect } from '@playwright/test';
import { registerUser, loginUser, setAuthCookie } from './helpers/auth';
import { setUserRole, createScheduleRun, deleteScheduleRuns, createBookingRequests, createParcelRequestRows, E2eRunDates } from './helpers/db';

// Archived requests: the retention job keeps old requests but strips their contact details
// (name -> "Анонімізовано", phone(s)/address emptied). Staff lists must show them without a call button.
const BASE = 'http://localhost:3000/uk';
const DAY = 86400000;
const todayUtc = () => {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d;
};
const day = (offset: number) => new Date(todayUtc().getTime() + offset * DAY);
const randomPhone = () => `+47${Math.floor(10000000 + Math.random() * 89999999)}`;
const MARKER = `e2earch${Date.now()}`;
const ANONYMIZED = 'Анонімізовано'; // ANONYMIZED_NAME in apps/api/src/retention/retention.service.ts
const CALL = 'Подзвонити';

const runDates: E2eRunDates = {
  parcelsDate: day(10),
  parcelsCutoff: day(9),
  passengersDate: day(12),
  destinationStart: day(14),
  destinationEnd: day(17),
  returnDate: day(17),
};

test.describe.serial('Admin lists: anonymized (archived) requests', () => {
  let runId: string;
  let adminEmail: string;
  let adminToken: string;
  let seatIds: string[];
  let parcelIds: string[];
  const live = { seat: `Живий Seat ${MARKER}`, parcel: `Живий Parcel ${MARKER}`, seatPhone: randomPhone(), parcelPhone: randomPhone() };

  test.beforeAll(async ({ request }) => {
    const month = runDates.parcelsDate.toISOString().slice(0, 7);
    for (let i = 0; !runId; i++) {
      try {
        runId = await createScheduleRun(month, 900 + Math.floor(Math.random() * 99), runDates);
      } catch (e) {
        if (i > 5) throw e;
      }
    }
    seatIds = await createBookingRequests(runId, [
      { direction: 'TO_NORWAY', passengers: 2, status: 'NEW', contactName: live.seat, phone: live.seatPhone },
      { direction: 'TO_NORWAY', passengers: 1, status: 'CANCELLED', contactName: ANONYMIZED, phone: '', comment: null, anonymizedAt: new Date() },
    ]);
    parcelIds = await createParcelRequestRows(runId, [
      { direction: 'TO_UKRAINE', status: 'NEW', senderName: live.parcel, phone: live.parcelPhone },
      { direction: 'TO_UKRAINE', status: 'CONFIRMED', senderName: ANONYMIZED, phone: '', pickupAddress: '', anonymizedAt: new Date() },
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

  test('phone width, seat requests: archived card shows the placeholder name and no call button', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setAuthCookie(page.context(), adminToken);
    await page.goto(`${BASE}/admin/booking-requests?run=${runId}`);
    const main = page.getByRole('main');
    await expect(main.getByRole('link', { name: `${CALL} ${live.seat}` })).toHaveAttribute('href', `tel:${live.seatPhone}`);
    await expect(main.getByText(ANONYMIZED, { exact: true })).toBeVisible();
    await expect(main.getByRole('link', { name: `${CALL} ${ANONYMIZED}` })).toHaveCount(0);
    // Only the live request can be called.
    await expect(main.getByRole('link', { name: new RegExp(`^${CALL} `) })).toHaveCount(1);
  });

  test('phone width, parcel requests: archived card shows the placeholder name and no call button', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setAuthCookie(page.context(), adminToken);
    await page.goto(`${BASE}/admin/parcel-requests?run=${runId}`);
    const main = page.getByRole('main');
    await expect(main.getByRole('link', { name: `${CALL} ${live.parcel}` })).toHaveAttribute('href', `tel:${live.parcelPhone}`);
    await expect(main.getByText(ANONYMIZED, { exact: true })).toBeVisible();
    await expect(main.getByRole('link', { name: `${CALL} ${ANONYMIZED}` })).toHaveCount(0);
    await expect(main.getByRole('link', { name: new RegExp(`^${CALL} `) })).toHaveCount(1);
  });

  test('desktop, seat requests: archived row is listed next to the live one', async ({ page }) => {
    await setAuthCookie(page.context(), adminToken);
    await page.goto(`${BASE}/admin/booking-requests?run=${runId}`);
    const main = page.getByRole('main');
    await expect(main.getByRole('row').filter({ hasText: live.seat })).toHaveCount(1);
    await expect(main.getByRole('row').filter({ hasText: ANONYMIZED })).toHaveCount(1);
  });

  test('API: changing an archived request is refused with 409 REQUEST_ARCHIVED, live ones still change', async ({ request }) => {
    const API = 'http://localhost:3001/api';
    const headers = { Authorization: `Bearer ${adminToken}` };
    const [liveSeat, archivedSeat] = seatIds;
    const [liveParcel, archivedParcel] = parcelIds;

    // Archived seat request: reopening it (CANCELLED -> NEW) must not work.
    const seatRes = await request.patch(`${API}/admin/booking-requests/${archivedSeat}/status`, { headers, data: { status: 'NEW' } });
    expect(seatRes.status()).toBe(409);
    expect((await seatRes.json()).error?.code).toBe('REQUEST_ARCHIVED');

    // Archived parcel request: neither a status change nor a pickup date.
    const parcelStatus = await request.patch(`${API}/admin/parcel-requests/${archivedParcel}`, { headers, data: { status: 'NEW' } });
    expect(parcelStatus.status()).toBe(409);
    expect((await parcelStatus.json()).error?.code).toBe('REQUEST_ARCHIVED');
    const parcelDate = await request.patch(`${API}/admin/parcel-requests/${archivedParcel}`, {
      headers,
      data: { pickupDate: runDates.parcelsCutoff.toISOString().slice(0, 10) },
    });
    expect(parcelDate.status()).toBe(409);
    expect((await parcelDate.json()).error?.code).toBe('REQUEST_ARCHIVED');

    // Nothing changed on the archived rows.
    const seats = (await (await request.get(`${API}/admin/booking-requests?runId=${runId}`, { headers })).json()).data as any[];
    expect(seats.find((r) => r.id === archivedSeat)?.status).toBe('CANCELLED');
    const parcels = (await (await request.get(`${API}/admin/parcel-requests?runId=${runId}`, { headers })).json()).data as any[];
    const archived = parcels.find((r) => r.id === archivedParcel);
    expect(archived?.status).toBe('CONFIRMED');
    expect(archived?.pickupDate ?? null).toBeNull();

    // Control: the same calls on live rows succeed, so the 409 is about the archive flag.
    const liveSeatRes = await request.patch(`${API}/admin/booking-requests/${liveSeat}/status`, { headers, data: { status: 'CONFIRMED' } });
    expect(liveSeatRes.status()).toBe(200);
    const liveParcelRes = await request.patch(`${API}/admin/parcel-requests/${liveParcel}`, { headers, data: { status: 'CONFIRMED' } });
    expect(liveParcelRes.status()).toBe(200);
  });
});
