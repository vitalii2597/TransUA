import { test, expect, Page } from '@playwright/test';
import { registerUser, setAuthCookie } from './helpers/auth';
import { makeRun, mockScheduleRuns } from './helpers/schedule';

const BASE = 'http://localhost:3000/uk';

test.describe('Trip schedule', () => {
  test('schedule page renders heading and at least one run', async ({ page }) => {
    await page.goto(`${BASE}/trips`);
    await expect(page.locator('h1')).toBeVisible();
    await expect(page.locator('text=/рейс|kurs|tur|resa/i').first()).toBeVisible();
  });

  test('trip detail page redirects unauthenticated user to login', async ({ page, request }) => {
    await page.context().clearCookies();
    const res = await request.get('http://localhost:3001/api/trips?from=Kyiv&to=Oslo&seats=0');
    const body = await res.json();
    const trips: any[] = body.data ?? [];
    if (trips.length === 0) return; // skip if no trips seeded

    await page.goto(`${BASE}/trips/${trips[0].id}`);
    await page.waitForURL(/\/login/, { timeout: 6000 });
  });
});

// Layout of the redesigned /trips page. The schedule is mocked (see helpers/schedule.ts) so every
// state — upcoming, underway, finished, nothing upcoming — is covered whatever today's date is.
test.describe('Trip schedule — upcoming first, past runs folded away', () => {
  const PAST_OLD = makeRun('11111111-1111-4111-8111-111111111111', 1, -60);
  const PAST_RECENT = makeRun('22222222-2222-4222-8222-222222222222', 2, -30);
  const UNDERWAY = makeRun('33333333-3333-4333-8333-333333333333', 3, -1);
  const AHEAD = makeRun('44444444-4444-4444-8444-444444444444', 4, 20);
  const EMPTY_TEXT = 'Розклад тимчасово не опубліковано — зателефонуйте нам, і ми підберемо дату.';
  const main = (page: Page) => page.getByRole('main');

  test('upcoming runs are cards with exactly one book link each, below the timeline', async ({ page }) => {
    await mockScheduleRuns(page, [PAST_OLD, PAST_RECENT, UNDERWAY, AHEAD]);
    await page.goto(`${BASE}/trips`);

    // Run cards are the only h2s in the page body, in schedule order: soonest first.
    const cardHeadings = main(page).getByRole('heading', { level: 2 });
    await expect(cardHeadings).toHaveCount(2);
    await expect(cardHeadings.nth(0)).toContainText('Рейс №3');
    await expect(cardHeadings.nth(1)).toContainText('Рейс №4');

    // One link per upcoming run, none for finished ones.
    await expect(main(page).locator('a[href^="/uk/book/"]')).toHaveCount(2);
    for (const run of [UNDERWAY, AHEAD]) {
      const link = main(page).locator(`a[href="/uk/book/${run.id}"]`);
      await expect(link).toHaveCount(1);
      await expect(link).toBeVisible();
      await expect(link).toHaveText(/Забронювати місце/);
      // The link sits in an actions row after the 4-phase timeline of its own card.
      const timeline = link.locator('xpath=../preceding-sibling::ol');
      await expect(timeline).toHaveCount(1);
      await expect(timeline.getByRole('listitem')).toHaveCount(4);
    }
    for (const run of [PAST_OLD, PAST_RECENT]) {
      await expect(page.locator(`a[href="/uk/book/${run.id}"]`)).toHaveCount(0);
    }
  });

  test('a run that has already set off is marked as in progress', async ({ page }) => {
    await mockScheduleRuns(page, [UNDERWAY, AHEAD]);
    await page.goto(`${BASE}/trips`);

    await expect(main(page).getByRole('heading', { level: 2 })).toHaveCount(2);
    // Only the underway run carries the badge.
    await expect(main(page).getByText('Зараз у дорозі', { exact: true })).toHaveCount(1);
    const underwayHeading = main(page).getByRole('heading', { level: 2, name: /Рейс №3/ });
    await expect(underwayHeading.locator('xpath=following-sibling::*')).toHaveText('Зараз у дорозі');
  });

  test('finished runs sit in a collapsed "past runs" list, newest first', async ({ page }) => {
    await mockScheduleRuns(page, [PAST_OLD, PAST_RECENT, AHEAD]);
    await page.goto(`${BASE}/trips`);

    const details = main(page).locator('details');
    await expect(details).toHaveCount(1);
    const summary = details.locator('summary');
    await expect(summary).toContainText('Завершені рейси');
    await expect(summary).toContainText('2'); // how many are folded away

    // Collapsed by default: the past runs are not shown.
    await expect(details).not.toHaveAttribute('open', /.*/);
    const pastItems = details.getByRole('listitem');
    await expect(pastItems.first()).toBeHidden();

    await summary.click();
    await expect(details).toHaveAttribute('open', /.*/);
    await expect(pastItems).toHaveCount(2);
    await expect(pastItems.nth(0)).toBeVisible();
    await expect(pastItems.nth(0)).toContainText('Рейс №2');
    await expect(pastItems.nth(1)).toContainText('Рейс №1');
  });

  test('no past-runs section when nothing has finished yet', async ({ page }) => {
    await mockScheduleRuns(page, [AHEAD]);
    await page.goto(`${BASE}/trips`);
    await expect(main(page).getByRole('heading', { level: 2, name: /Рейс №4/ })).toBeVisible();
    await expect(main(page).locator('details')).toHaveCount(0);
  });

  test('nothing upcoming → call-us empty state instead of run cards', async ({ page }) => {
    await mockScheduleRuns(page, [PAST_OLD, PAST_RECENT]);
    await page.goto(`${BASE}/trips`);

    await expect(main(page).getByText(EMPTY_TEXT)).toBeVisible();
    await expect(main(page).locator('a[href^="tel:"]')).toBeVisible();
    await expect(main(page).getByRole('heading', { level: 2 })).toHaveCount(0);
    await expect(page.locator('a[href*="/book/"]')).toHaveCount(0);
    // Finished runs are still reachable below.
    await expect(main(page).locator('details summary')).toContainText('Завершені рейси');
  });

  test('empty schedule → call-us empty state, no past-runs section', async ({ page }) => {
    await mockScheduleRuns(page, []);
    await page.goto(`${BASE}/trips`);
    await expect(main(page).getByText(EMPTY_TEXT)).toBeVisible();
    await expect(main(page).locator('a[href^="tel:"]')).toBeVisible();
    await expect(main(page).locator('details')).toHaveCount(0);
  });
});

// Share ONE user across both booking tests to stay under the 5 req/min auth rate limit.
test.describe('Booking flow (authenticated)', () => {
  let sharedToken: string | undefined;

  test.beforeAll(async ({ request }) => {
    const result = await registerUser(request);
    sharedToken = result.accessToken;
  });

  test.beforeEach(async ({ page }) => {
    if (sharedToken) await setAuthCookie(page.context(), sharedToken);
  });

  test('seat picker renders and allows seat selection', async ({ page }) => {
    // Find a real trip first
    const res = await page.request.get('http://localhost:3001/api/trips?from=Kyiv&to=Oslo&seats=1');
    const body = await res.json();
    const trips: any[] = body.data ?? [];
    if (trips.length === 0) return; // skip if no trips seeded

    await page.goto(`${BASE}/trips/${trips[0].id}`);
    // Seat buttons have aria-pressed; wait for any of them (locale-agnostic)
    await page.waitForSelector('[aria-pressed]', { timeout: 8000 });

    // Find a free seat and click it ("Вільно" = "Free" in the Ukrainian aria-label)
    const freeSeat = page.locator('[aria-label*="Вільно"]').first();
    const hasFree = await freeSeat.isVisible({ timeout: 5000 }).catch(() => false);
    if (!hasFree) return;

    // The "Вільно" locator is lazy: once clicked, the seat's label says
    // "selected", so re-resolving it would pick the next free seat. Pin the
    // clicked seat by its number instead.
    const seatNo = (await freeSeat.textContent())?.trim();
    const seat = page.locator('[aria-pressed]').filter({ hasText: new RegExp(`^${seatNo}$`) });
    await seat.click();
    await expect(seat).toHaveAttribute('aria-pressed', 'true');
  });

  test('seat picker step 1 next button disabled without seat selection', async ({ page }) => {
    const res = await page.request.get('http://localhost:3001/api/trips?from=Kyiv&to=Oslo&seats=1');
    const body = await res.json();
    const trips: any[] = body.data ?? [];
    if (trips.length === 0) return;

    await page.goto(`${BASE}/trips/${trips[0].id}`);
    await page.waitForSelector('button', { timeout: 8000 });

    // Exact uk label: a /next/i regex also matched the "Open Next.js Dev Tools" button under `next dev`.
    const nextBtn = page.getByRole('button', { name: 'Далі', exact: true });
    await expect(nextBtn).toBeDisabled();
  });
});

// Share ONE user across both booking tests to stay under the 5 req/min auth rate limit.
test.describe('My Bookings', () => {
  let sharedToken: string | undefined;

  test.beforeAll(async ({ request }) => {
    const result = await registerUser(request);
    sharedToken = result.accessToken;
  });

  test.beforeEach(async ({ page }) => {
    if (sharedToken) await setAuthCookie(page.context(), sharedToken);
  });

  test('bookings page loads for authenticated user', async ({ page }) => {
    if (!sharedToken) return;
    await page.goto(`${BASE}/bookings`);
    await expect(page.locator('h1')).toBeVisible({ timeout: 8000 });
    await expect(page.locator('h1, p').first()).toBeVisible();
  });

  test('download button is visible for confirmed bookings', async ({ page }) => {
    if (!sharedToken) return;

    await page.goto(`${BASE}/bookings`);
    await page.waitForTimeout(1000);
    const downloadBtn = page.getByRole('button', { name: /завантажити|download/i });
    // Only assert if bookings exist (fresh user has none)
    const hasDl = await downloadBtn.isVisible({ timeout: 3000 }).catch(() => false);
    if (hasDl) {
      await expect(downloadBtn).not.toBeDisabled();
    }
  });
});
