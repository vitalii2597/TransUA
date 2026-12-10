import { test, expect } from '@playwright/test';

const ORIGIN = 'http://localhost:3000';
const BASE = `${ORIGIN}/uk`;

const S = {
  navParcels: 'Посилки',
  orderPickup: 'Замовити забір посилки',
  quickActions: 'Швидкі дії',
  barSeat: 'Місце',
  barParcel: 'Посилка',
  barCall: 'Дзвінок',
  homeTitle: 'TransUA: автобус і посилки Україна ↔ Норвегія, Швеція',
  tripsTitle: 'Розклад рейсів Україна ↔ Норвегія · TransUA',
  noHomeTitle: 'TransUA: buss og pakker Ukraina ↔ Norge, Sverige',
};

test.describe('Parcels links point at the public request form', () => {
  test('navbar "Parcels" goes to /parcels/request', async ({ page }) => {
    await page.goto(BASE);
    const link = page.getByRole('banner').getByRole('link', { name: S.navParcels, exact: true });
    await expect(link).toHaveAttribute('href', '/uk/parcels/request');
    await link.click();
    await page.waitForURL(`${BASE}/parcels/request`);
  });

  test('footer "Parcels" goes to /parcels/request', async ({ page }) => {
    await page.goto(BASE);
    await expect(
      page.getByRole('contentinfo').getByRole('link', { name: S.navParcels, exact: true }),
    ).toHaveAttribute('href', '/uk/parcels/request');
  });

  test('home hero parcel CTA goes to /parcels/request', async ({ page }) => {
    await page.goto(BASE);
    // The hero CTA comes first; the next-run card below repeats the label with ?run=<id>
    // once the schedule loads, so pin the hero one by position.
    const cta = page.getByRole('main').getByRole('link', { name: S.orderPickup }).first();
    await expect(cta).toHaveAttribute('href', '/uk/parcels/request');
    await cta.click();
    await page.waitForURL(`${BASE}/parcels/request`);
  });
});

test.describe('Mobile action bar', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  for (const path of ['', '/trips', '/parcels']) {
    test(`shown on "${path || '/'}" with seat, parcel and call actions`, async ({ page }) => {
      await page.goto(`${BASE}${path}`);
      const bar = page.getByRole('navigation', { name: S.quickActions });
      await expect(bar).toBeVisible();
      await expect(bar.getByRole('link', { name: S.barSeat })).toHaveAttribute('href', '/uk/trips');
      await expect(bar.getByRole('link', { name: S.barParcel })).toHaveAttribute('href', '/uk/parcels/request');
      await expect(bar.getByRole('link', { name: S.barCall })).toHaveAttribute('href', /^tel:/);
    });
  }

  for (const path of ['/parcels/request', '/login']) {
    test(`not shown on form page "${path}"`, async ({ page }) => {
      await page.goto(`${BASE}${path}`);
      await expect(page.getByRole('main')).toBeVisible();
      await expect(page.getByRole('navigation', { name: S.quickActions })).toHaveCount(0);
    });
  }

  test('bar seat action navigates to the schedule', async ({ page }) => {
    await page.goto(BASE);
    // The cookie banner sits at the bottom too; dismiss it so it can't cover the bar.
    await page.evaluate(() => localStorage.setItem('transua_cookie_consent', 'accepted'));
    await page.reload();
    await page.getByRole('navigation', { name: S.quickActions }).getByRole('link', { name: S.barSeat }).click();
    await page.waitForURL(`${BASE}/trips`);
  });
});

test.describe('Desktop', () => {
  test('mobile action bar is hidden on wide screens', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(BASE);
    await expect(page.getByRole('navigation', { name: S.quickActions })).toBeHidden();
  });
});

test.describe('Localized metadata', () => {
  test('home: localized title, canonical and hreflang', async ({ page }) => {
    await page.goto(BASE);
    await expect(page).toHaveTitle(S.homeTitle);
    await expect(page.locator('html')).toHaveAttribute('lang', 'uk');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${ORIGIN}/uk`);
    await expect(page.locator('link[rel="alternate"][hreflang="nb"]')).toHaveAttribute('href', `${ORIGIN}/no`);
    await expect(page.locator('link[rel="alternate"][hreflang="x-default"]')).toHaveAttribute('href', `${ORIGIN}/uk`);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /Україна ↔ Норвегія/);
  });

  test('home in Norwegian has its own title and canonical', async ({ page }) => {
    await page.goto(`${ORIGIN}/no`);
    await expect(page).toHaveTitle(S.noHomeTitle);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${ORIGIN}/no`);
  });

  test('trips: page title uses the site template and its own canonical', async ({ page }) => {
    await page.goto(`${BASE}/trips`);
    await expect(page).toHaveTitle(S.tripsTitle);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${ORIGIN}/uk/trips`);
    await expect(page.locator('link[rel="alternate"][hreflang="sv"]')).toHaveAttribute('href', `${ORIGIN}/sv/trips`);
  });

  test('book form is noindex and has no canonical', async ({ page }) => {
    await page.goto(`${BASE}/book/00000000-0000-4000-8000-000000000000`);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
  });
});
