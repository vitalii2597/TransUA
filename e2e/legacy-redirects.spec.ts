import { test, expect } from '@playwright/test';
import { registerUser, setAuthCookie } from './helpers/auth';

// The seat-map booking (/trips/:id), the fixed-price parcel calculator (/parcels) and
// "My tickets" (/bookings) were removed. Old links (bookmarks, search results, PDFs) must land
// on the page that replaced them instead of a 404 (next.config.mjs redirects, 307).
const ORIGIN = 'http://localhost:3000';
const BASE = `${ORIGIN}/uk`;

test.describe('Removed legacy pages redirect', () => {
  for (const locale of ['uk', 'no', 'sv', 'pl']) {
    test(`${locale}: server answers 307 with the replacement location`, async ({ request }) => {
      const cases: [string, string][] = [
        [`/${locale}/parcels`, `/${locale}/parcels/request`],
        [`/${locale}/trips/abc`, `/${locale}/trips`],
        [`/${locale}/bookings`, `/${locale}/dashboard`],
      ];
      for (const [from, to] of cases) {
        const res = await request.get(`${ORIGIN}${from}`, { maxRedirects: 0 });
        expect(res.status(), from).toBe(307);
        expect(new URL(res.headers()['location'], ORIGIN).pathname, from).toBe(to);
      }
    });
  }

  test('/parcels ends on the parcel request form', async ({ page }) => {
    await page.goto(`${BASE}/parcels`);
    await expect(page).toHaveURL(`${BASE}/parcels/request`);
    await expect(page.locator('#scheduleRunId')).toBeVisible();
  });

  test('/trips/:id ends on the schedule', async ({ page }) => {
    await page.goto(`${BASE}/trips/abc`);
    await expect(page).toHaveURL(`${BASE}/trips`);
    await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
  });

  test('/bookings for a signed-out visitor ends on login', async ({ page }) => {
    await page.context().clearCookies();
    await page.goto(`${BASE}/bookings`);
    await page.waitForURL(/\/uk\/login/, { timeout: 8000 });
  });

  test('/bookings for a signed-in user ends on the dashboard, whose parcel card opens the request form', async ({
    page,
    context,
    request,
  }) => {
    const { accessToken } = await registerUser(request);
    expect(accessToken).toBeTruthy();
    await setAuthCookie(context, accessToken!);
    await page.goto(`${BASE}/bookings`);
    await expect(page).toHaveURL(`${BASE}/dashboard`);
    const card = page.getByRole('main').getByRole('button', { name: /^Посилки/ });
    await expect(card).toContainText('Залишити заявку на посилку');
    await card.click();
    await page.waitForURL(`${BASE}/parcels/request`);
  });
});
