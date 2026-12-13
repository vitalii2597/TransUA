import { test, expect, Page, APIRequestContext } from '@playwright/test';
import { registerUser, loginUser, setAuthCookie } from './helpers/auth';
import { setUserRole, resetSiteSettings, createScheduleRun, deleteScheduleRuns } from './helpers/db';

// Admin-edited site settings (contacts + company details): API validation/normalisation, the admin
// page, and the values reaching the public site.
//
// Parallel safety: this spec owns the SiteSettings row (deletes it before and after). It never sets
// supportEmail, which legal.spec.ts asserts as a placeholder, and avoids "90" in values (legal.spec
// checks the privacy retention section doesn't contain it).
//
// The web app caches GET /settings for 30 s (fetchSiteSettings, revalidate: 30), so the public-site
// checks reload until the new values appear (up to ~60 s), as the admin page itself says changes
// appear "within half a minute".

const BASE = 'http://localhost:3000/uk';
const API = 'http://localhost:3001/api';

const S = {
  title: 'Налаштування сайту',
  tab: 'Налаштування',
  adminNav: 'Адмін-панель',
  companyName: 'Назва фірми',
  save: 'Зберегти',
  saved: 'Збережено',
  fromUkraine: 'З України в Норвегію',
  fromNorway: 'З Норвегії в Україну',
  dropoffTitle: 'Можна надіслати поштою на нашу адресу',
};

const FIELDS = [
  'mainPhone',
  'viberPhone',
  'whatsappPhone',
  'telegram',
  'extraContacts',
  'parcelDropoff',
  'companyName',
  'orgNumber',
  'companyAddress',
  'privacyEmail',
  'supportEmail',
];

const DAY = 86400000;
const day = (offset: number) => {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return new Date(d.getTime() + offset * DAY);
};

const putSettings = (request: APIRequestContext, data: Record<string, unknown>, token: string) =>
  request.put(`${API}/admin/settings`, { data, headers: { Authorization: `Bearer ${token}` } });

async function newAdminToken(request: APIRequestContext): Promise<string> {
  const admin = await registerUser(request);
  await setUserRole(admin.email, 'ADMIN');
  const token = await loginUser(request, admin.email);
  expect(token).toBeTruthy();
  return token!;
}

/** Reloads `page` at `url` until `check` passes: the web app's settings cache lags up to 30 s. */
async function eventually(page: Page, url: string, check: () => Promise<void>) {
  await page.goto(url);
  await expect(async () => {
    await page.reload();
    await check();
  }).toPass({ timeout: 70_000, intervals: [0, 2000, 5000] });
}

test.describe.serial('Site settings', () => {
  let adminToken: string;
  let passengerToken: string;

  const put = (request: APIRequestContext, data: Record<string, unknown>, token = adminToken) =>
    putSettings(request, data, token);

  test.beforeAll(async ({ request }) => {
    await resetSiteSettings();

    adminToken = await newAdminToken(request);

    const passenger = await registerUser(request);
    passengerToken = passenger.accessToken!;
    expect(passengerToken).toBeTruthy();
  });

  test.afterAll(async () => {
    await resetSiteSettings();
  });

  test('GET /settings returns every field as null while nothing is set', async ({ request }) => {
    const res = await request.get(`${API}/settings`);
    expect(res.status()).toBe(200);
    const { data } = await res.json();
    expect(Object.keys(data).sort()).toEqual([...FIELDS].sort());
    for (const f of FIELDS) expect(data[f], f).toBeNull();
  });

  test('admin settings endpoints need an ADMIN token', async ({ request }) => {
    expect((await request.put(`${API}/admin/settings`, { data: { companyName: 'X' } })).status()).toBe(401);
    expect((await request.get(`${API}/admin/settings`)).status()).toBe(401);
    expect((await put(request, { companyName: 'X' }, passengerToken)).status()).toBe(403);
    expect(
      (await request.get(`${API}/admin/settings`, { headers: { Authorization: `Bearer ${passengerToken}` } })).status(),
    ).toBe(403);
    // Nothing was stored by the rejected calls.
    expect((await (await request.get(`${API}/settings`)).json()).data.companyName).toBeNull();
  });

  test('PUT normalises phones and Telegram names, rejects bad values', async ({ request }) => {
    // Spaces/dashes/brackets stripped; leading 00 becomes +.
    let res = await put(request, { mainPhone: '+47 123 45 678', viberPhone: '0047 (123) 45-678' });
    expect(res.status()).toBe(200);
    let data = (await res.json()).data;
    expect(data.mainPhone).toBe('+4712345678');
    expect(data.viberPhone).toBe('+4712345678');

    // National format (no country code) and wrong lengths are refused.
    for (const bad of ['0671234567', '+12345', '+1234567890123456', 'call me']) {
      res = await put(request, { mainPhone: bad });
      expect(res.status(), bad).toBe(400);
    }

    // Telegram: @name, t.me/name and https://t.me/name all reduce to the bare username.
    for (const [input, stored] of [
      ['@transua_e2e', 'transua_e2e'],
      ['t.me/transua_e2e2', 'transua_e2e2'],
      ['https://t.me/Trans_UA_e2e', 'Trans_UA_e2e'],
    ]) {
      res = await put(request, { telegram: input });
      expect(res.status(), input).toBe(200);
      expect((await res.json()).data.telegram, input).toBe(stored);
    }
    for (const bad of ['abc', 'bad name!', 'https://example.com/transua', 'x'.repeat(33)]) {
      res = await put(request, { telegram: bad });
      expect(res.status(), bad).toBe(400);
    }

    // Emails are validated.
    expect((await put(request, { privacyEmail: 'not-an-email' })).status()).toBe(400);

    // The rejected calls changed nothing.
    data = (await (await request.get(`${API}/settings`)).json()).data;
    expect(data.mainPhone).toBe('+4712345678');
    expect(data.telegram).toBe('Trans_UA_e2e');
    expect(data.privacyEmail).toBeNull();
  });

  test('PUT changes only the fields sent; "" clears a field', async ({ request }) => {
    let res = await put(request, { companyName: '  E2E Fjord AS  ', orgNumber: '123 456 785' });
    expect(res.status()).toBe(200);
    let data = (await res.json()).data;
    expect(data.companyName).toBe('E2E Fjord AS');
    expect(data.orgNumber).toBe('123 456 785');
    // Fields left out keep their values from the previous test.
    expect(data.mainPhone).toBe('+4712345678');
    expect(data.telegram).toBe('Trans_UA_e2e');

    res = await put(request, { orgNumber: '' });
    expect(res.status()).toBe(200);
    data = (await res.json()).data;
    expect(data.orgNumber).toBeNull();
    expect(data.companyName).toBe('E2E Fjord AS');
    expect(data.mainPhone).toBe('+4712345678');

    // Public GET sees the same values.
    const pub = (await (await request.get(`${API}/settings`)).json()).data;
    expect(pub).toEqual(data);
  });

  test('admin settings page loads the values and saving shows a toast', async ({ page, context, request }) => {
    await setAuthCookie(context, adminToken);
    await page.goto(`${BASE}/admin/settings`);
    await expect(page.getByRole('heading', { level: 1, name: S.title })).toBeVisible({ timeout: 15000 });
    // The admin tab bar (its <header> sits inside <main>, so it is not a banner landmark).
    await expect(page.getByRole('navigation', { name: S.adminNav }).getByRole('link', { name: S.tab })).toHaveAttribute(
      'href',
      '/uk/admin/settings',
    );

    const company = page.getByLabel(S.companyName);
    await expect(company).toHaveValue('E2E Fjord AS');
    await expect(page.locator('#mainPhone')).toHaveValue('+4712345678');

    await company.fill('E2E Fjord Transport AS');
    await page.getByRole('button', { name: S.save }).click();
    // Toast text is "✓" + message, so match a substring.
    await expect(page.getByText(S.saved)).toBeVisible();

    const data = (await (await request.get(`${API}/settings`)).json()).data;
    expect(data.companyName).toBe('E2E Fjord Transport AS');
    // Saving the whole form keeps the other fields as they were.
    expect(data.mainPhone).toBe('+4712345678');
    expect(data.telegram).toBe('Trans_UA_e2e');
    expect(data.supportEmail).toBeNull();
  });

  test('admin settings page reports a rejected value', async ({ page, context, request }) => {
    await setAuthCookie(context, adminToken);
    await page.goto(`${BASE}/admin/settings`);
    await expect(page.getByRole('heading', { level: 1, name: S.title })).toBeVisible({ timeout: 15000 });
    await page.locator('#mainPhone').fill('0671234567');
    await page.getByRole('button', { name: S.save }).click();
    await expect(page.getByText(/Не вдалося зберегти/)).toBeVisible();
    expect((await (await request.get(`${API}/settings`)).json()).data.mainPhone).toBe('+4712345678');
  });
});

// Separate from the serial block above so one failing page doesn't skip the others. Runs after it in
// the same worker (fullyParallel: false) and sets every value it checks itself.
test.describe('Site settings reach the public site', () => {
  const dropoff = 'Нова Пошта, відділення 12, Київ\nОтримувач: E2E Тест, +380671234567';
  const runIds: string[] = [];
  let runId: string;

  test.beforeAll(async ({ request }) => {
    const token = await newAdminToken(request);
    const res = await putSettings(
      request,
      {
        mainPhone: '+47 123 45 678',
        companyName: 'E2E Fjord Transport AS',
        orgNumber: '123 456 785',
        privacyEmail: 'e2e-privacy@example.com',
        parcelDropoff: dropoff,
      },
      token,
    );
    expect(res.status()).toBe(200);

    // A run whose parcel windows are both open, so the form offers TO_NORWAY.
    const p = 25;
    const dates = {
      parcelsDate: day(p),
      parcelsCutoff: day(p - 1),
      passengersDate: day(p + 2),
      destinationStart: day(p + 4),
      destinationEnd: day(p + 7),
      returnDate: day(p + 7),
    };
    const month = dates.parcelsDate.toISOString().slice(0, 7);
    for (let i = 0; ; i++) {
      try {
        runId = await createScheduleRun(month, 900 + Math.floor(Math.random() * 99), dates);
        runIds.push(runId);
        break;
      } catch (e) {
        if (i > 5) throw e;
      }
    }
  });

  test.afterAll(async () => {
    await resetSiteSettings();
    await deleteScheduleRuns(runIds);
  });

  test('header and footer show the saved phone and company', async ({ page }) => {
    test.setTimeout(120_000);
    const banner = page.getByRole('banner');
    // Earlier tests in this file save the same phone with other company values, so a cached page can
    // already show the phone while the company is stale: wait for both from the same fetch.
    await eventually(page, BASE, async () => {
      await expect(banner.locator('a[href="tel:+4712345678"]').first()).toBeAttached({ timeout: 3000 });
      await expect(page.getByRole('contentinfo')).toContainText('E2E Fjord Transport AS', { timeout: 3000 });
    });
    // Grouped as the admin hint and lib/siteSettings.ts displayPhone() document it: "+47 123 45 678".
    await expect(banner).toContainText('+47 123 45 678');
  });

  test('privacy policy shows the saved company, org number and privacy email', async ({ page }) => {
    test.setTimeout(120_000);
    const main = page.getByRole('main');
    await eventually(page, `${BASE}/privacy`, async () => {
      await expect(main).toContainText('E2E Fjord Transport AS (org.nr 123 456 785)', { timeout: 3000 });
    });
    await expect(main).toContainText('e2e-privacy@example.com');
  });

  test('parcel form shows the drop-off address only for parcels from Ukraine', async ({ page }) => {
    test.setTimeout(120_000);
    const main = page.getByRole('main');
    await eventually(page, `${BASE}/parcels/request?run=${runId}`, async () => {
      await main.getByText(S.fromUkraine).click({ timeout: 5000 });
      await expect(main.getByText(S.dropoffTitle)).toBeVisible({ timeout: 3000 });
    });
    await expect(main).toContainText('Нова Пошта, відділення 12, Київ');
    await expect(main).toContainText('Отримувач: E2E Тест, +380671234567');

    await main.getByText(S.fromNorway).click();
    await expect(main.getByText(S.dropoffTitle)).toHaveCount(0);
  });
});
