import { test, expect } from '@playwright/test';
import { makeRun, mockScheduleRuns } from './helpers/schedule';

const BASE = 'http://localhost:3000/uk';
const EMPTY_TEXT = 'Розклад тимчасово не опубліковано — зателефонуйте нам, і ми підберемо дату.';

// The homepage's "next run" ticket card is fed by GET /schedule-runs. The schedule is mocked
// (helpers/schedule.ts) so each state is covered whatever today's date is.
test.describe('Homepage', () => {
  const PAST = makeRun('11111111-1111-4111-8111-111111111111', 1, -30);
  const NEXT = makeRun('33333333-3333-4333-8333-333333333333', 7, 5);
  const LATER = makeRun('44444444-4444-4444-8444-444444444444', 8, 25);

  test('hero shows the headline and both calls to action', async ({ page }) => {
    await mockScheduleRuns(page, [NEXT]);
    await page.goto(BASE);
    const main = page.getByRole('main');

    await expect(main.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(main.getByRole('heading', { level: 1 })).toHaveText(
      'Автобус і посилки Україна ↔ Норвегія — щомісяця, двері в двері',
    );
    await expect(main.getByRole('link', { name: 'Забронювати місце', exact: true }).first()).toHaveAttribute(
      'href',
      '/uk/trips',
    );
    await expect(main.getByRole('link', { name: 'Замовити забір посилки' }).first()).toHaveAttribute(
      'href',
      '/uk/parcels/request',
    );
  });

  test('next-run card shows the first run that is not finished and links to its booking form', async ({ page }) => {
    await mockScheduleRuns(page, [PAST, NEXT, LATER]);
    await page.goto(BASE);
    const main = page.getByRole('main');

    await expect(main.getByText('Найближчий рейс', { exact: true })).toBeVisible();
    await expect(main.getByRole('heading', { level: 2, name: /Рейс №7/ })).toBeVisible();
    // Neither the finished run nor the one after next is shown.
    await expect(main.getByText(/Рейс №1\b/)).toHaveCount(0);
    await expect(main.getByText(/Рейс №8/)).toHaveCount(0);

    // The four phases of the run.
    for (const label of ['Виїзд з посилками', 'Виїзд з пасажирами', 'У Норвегії', 'Виїзд в Україну']) {
      await expect(main.getByText(label, { exact: true })).toBeVisible();
    }

    const book = main.getByRole('link', { name: /Забронювати місце — Рейс №7/ });
    await expect(book).toHaveCount(1);
    await expect(book).toHaveAttribute('href', `/uk/book/${NEXT.id}`);
    await expect(main.locator('a[href^="/uk/book/"]')).toHaveCount(1);

    // Public seat booking (trunk #37): the booking page opens without login.
    await book.click();
    await page.waitForURL(`${BASE}/book/${NEXT.id}`);
    await expect(page).not.toHaveURL(/\/login/);
  });

  test('"full schedule" link in the card goes to /trips', async ({ page }) => {
    await mockScheduleRuns(page, [NEXT]);
    await page.goto(BASE);
    await page.getByRole('main').getByRole('link', { name: 'Весь розклад' }).first().click();
    await page.waitForURL(`${BASE}/trips`);
  });

  test('no upcoming run → card asks to call instead of offering a booking', async ({ page }) => {
    await mockScheduleRuns(page, [PAST]);
    await page.goto(BASE);
    const main = page.getByRole('main');

    await expect(main.getByText(EMPTY_TEXT)).toBeVisible();
    await expect(main.locator('a[href*="/book/"]')).toHaveCount(0);
    await expect(main.locator('a[href^="tel:"]').first()).toBeVisible();
    await expect(main.getByText(/Рейс №/)).toHaveCount(0);
  });

  test('schedule API failure degrades to the call-us card, page still renders', async ({ page }) => {
    await page.route(/\/api\/schedule-runs(\?.*)?$/, (route) => route.abort());
    await page.goto(BASE);
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(main.getByText(EMPTY_TEXT)).toBeVisible();
  });

  test('placeholder copy ("[…]" stand-ins) is never shown in the page body', async ({ page }) => {
    await mockScheduleRuns(page, [NEXT]);
    await page.goto(BASE);
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 2, name: /Рейс №7/ })).toBeVisible();
    expect(await main.innerText()).not.toMatch(/\[[^\]]*\]/);
  });
});
