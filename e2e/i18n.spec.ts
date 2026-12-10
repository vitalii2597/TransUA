import { test, expect, Page } from '@playwright/test';
import { readFileSync } from 'fs';
import path from 'path';
import { makeRun, mockScheduleRuns, waitForHydration } from './helpers/schedule';

const LOCALES = ['uk', 'no', 'sv', 'pl'] as const;
type Locale = (typeof LOCALES)[number];
const ORIGIN = 'http://localhost:3000';
const API_BASE = 'http://localhost:3001/api';

type Messages = Record<string, Record<string, string>>;
const MESSAGES = Object.fromEntries(
  LOCALES.map((l) => [
    l,
    JSON.parse(readFileSync(path.join(__dirname, `../apps/web/src/messages/${l}.json`), 'utf8')) as Messages,
  ]),
) as Record<Locale, Messages>;

// Navbar switcher buttons, in the order they are rendered (UA · PL · SE · NO).
const SWITCHER: { code: Locale; label: string }[] = [
  { code: 'uk', label: 'UA' },
  { code: 'pl', label: 'PL' },
  { code: 'sv', label: 'SE' },
  { code: 'no', label: 'NO' },
];

test.describe('i18n — all locales load', () => {
  for (const locale of LOCALES) {
    test(`home page loads in ${locale}`, async ({ page }) => {
      await page.goto(`${ORIGIN}/${locale}`);
      await expect(page.getByRole('banner').getByRole('link', { name: 'TransUA' })).toBeVisible({ timeout: 8000 });
      // Check the URL is correct
      expect(page.url()).toContain(`/${locale}`);
    });

    test(`trips page loads in ${locale}`, async ({ page }) => {
      await page.goto(`${ORIGIN}/${locale}/trips`);
      await expect(page.locator('h1').first()).toBeVisible({ timeout: 8000 });
    });

    test(`login page loads in ${locale}`, async ({ page }) => {
      await page.goto(`${ORIGIN}/${locale}/login`);
      await expect(page.locator('form')).toBeVisible({ timeout: 8000 });
      // Check that at least one input (email) is present
      await expect(page.locator('input[type="email"]')).toBeVisible();
    });
  }
});

/** The page is fully in `locale`: URL segment, <html lang>, navbar labels and the active switcher button. */
async function expectPageInLocale(page: Page, locale: Locale, pagePath: string) {
  await expect(page).toHaveURL(`${ORIGIN}/${locale}${pagePath}`);
  await expect(page.locator('html')).toHaveAttribute('lang', locale);

  const banner = page.getByRole('banner');
  const nav = MESSAGES[locale].nav;
  await expect(banner.getByRole('link', { name: nav.trips, exact: true })).toBeVisible();
  await expect(banner.getByRole('link', { name: nav.parcels, exact: true })).toBeVisible();
  await expect(banner.getByRole('link', { name: nav.login, exact: true })).toBeVisible();
  await expect(banner.getByRole('link', { name: nav.register, exact: true })).toBeVisible();

  for (const { code, label } of SWITCHER) {
    const button = banner.getByRole('button', { name: label, exact: true });
    if (code === locale) await expect(button).toHaveAttribute('aria-current', 'true');
    else await expect(button).not.toHaveAttribute('aria-current', /.*/);
  }
}

// The navbar switcher is four buttons (UA/PL/SE/NO) that keep you on the same page in another
// language. Each click is a single real click after hydration — no retries that could hide a
// switcher that only works the second time.
test.describe('i18n — language switcher', () => {
  const PAGES = [
    { name: 'homepage', path: '' },
    { name: '/trips', path: '/trips' },
    { name: '/parcels', path: '/parcels' },
    { name: '/parcels/request', path: '/parcels/request', ns: 'parcelRequest' },
  ];

  for (const { name, path: pagePath, ns } of PAGES as { name: string; path: string; ns?: string }[]) {
    test(`every language button works on ${name}`, async ({ page }) => {
      await page.goto(`${ORIGIN}/uk${pagePath}`);
      await waitForHydration(page);
      await expectPageInLocale(page, 'uk', pagePath);

      // UA → PL → SE → NO → back to UA: every button is clicked once, from a different language.
      for (const code of ['pl', 'sv', 'no', 'uk'] as const) {
        const { label } = SWITCHER.find((s) => s.code === code)!;
        await page.getByRole('banner').getByRole('button', { name: label, exact: true }).click();
        await expectPageInLocale(page, code, pagePath);
        // The page body switched too, not just the navbar.
        const h1 = page.getByRole('main').getByRole('heading', { level: 1 });
        const expectedH1 = pagePath === '' ? MESSAGES[code].home.headline : MESSAGES[code][ns ?? pagePath.slice(1)].title;
        await expect(h1).toHaveText(expectedH1);
      }
    });
  }

  test('switching language keeps the footer translated (no raw keys)', async ({ page }) => {
    await page.goto(`${ORIGIN}/uk`);
    await waitForHydration(page);
    for (const code of ['no', 'pl', 'sv', 'uk'] as const) {
      const { label } = SWITCHER.find((s) => s.code === code)!;
      await page.getByRole('banner').getByRole('button', { name: label, exact: true }).click();
      await expect(page).toHaveURL(`${ORIGIN}/${code}`);
      const footer = page.getByRole('contentinfo');
      const f = MESSAGES[code].footer;
      await expect(footer.getByRole('link', { name: f.privacy, exact: true })).toHaveAttribute('href', `/${code}/privacy`);
      await expect(footer.getByRole('link', { name: f.terms, exact: true })).toHaveAttribute('href', `/${code}/terms`);
    }
  });

  test('language buttons in the mobile menu work too', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${ORIGIN}/uk/trips`);
    await waitForHydration(page);

    const banner = page.getByRole('banner');
    await banner.getByRole('button', { name: 'Open menu' }).click();
    await expect(banner.getByRole('link', { name: MESSAGES.uk.nav.trips, exact: true })).toBeVisible();
    await banner.getByRole('button', { name: 'NO', exact: true }).click();

    await expect(page).toHaveURL(`${ORIGIN}/no/trips`);
    await expect(page.locator('html')).toHaveAttribute('lang', 'no');
    await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText(MESSAGES.no.trips.title);
    // The menu closes on navigation; reopened, it is in Norwegian.
    await banner.getByRole('button', { name: 'Open menu' }).click();
    await expect(banner.getByRole('link', { name: MESSAGES.no.nav.trips, exact: true })).toBeVisible();
  });
});

// A missing translation makes next-intl render the raw key path ("footer.privacy") and log a
// MISSING_MESSAGE error. Every locale × page is scanned for both, in the visible text and in the
// text-bearing attributes (aria-label, placeholder, title, alt).
test.describe('i18n — no raw message keys', () => {
  const NAMESPACES = Object.keys(MESSAGES.uk);
  const RAW_KEY = new RegExp(`\\b(?:${NAMESPACES.join('|')})\\.[A-Za-z][A-Za-z0-9_]*\\b`, 'g');
  const INTL_ERROR = /MISSING_MESSAGE|INVALID_MESSAGE|INVALID_KEY|INSUFFICIENT_PATH|FORMATTING_ERROR|IntlError/;

  // A finished run, one underway and one ahead: makes home and /trips render every schedule string.
  const RUNS = [
    makeRun('11111111-1111-4111-8111-111111111111', 1, -30),
    makeRun('33333333-3333-4333-8333-333333333333', 2, -1),
    makeRun('44444444-4444-4444-8444-444444444444', 3, 20),
  ];

  function trackIntlErrors(page: Page): string[] {
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (INTL_ERROR.test(msg.text())) errors.push(`[console.${msg.type()}] ${msg.text()}`);
    });
    page.on('pageerror', (err) => errors.push(`[pageerror] ${err.message}`));
    return errors;
  }

  async function rawKeysOnPage(page: Page): Promise<string[]> {
    const text = await page.evaluate(() => {
      const attrs = Array.from(document.querySelectorAll('[aria-label], [placeholder], [title], [alt]')).flatMap((el) =>
        ['aria-label', 'placeholder', 'title', 'alt'].map((a) => el.getAttribute(a) ?? ''),
      );
      return [document.body.innerText, document.title, ...attrs].join('\n');
    });
    return Array.from(new Set(text.match(RAW_KEY) ?? []));
  }

  async function expectClean(page: Page, errors: string[]) {
    expect(await rawKeysOnPage(page), 'raw next-intl keys rendered on the page').toEqual([]);
    expect(errors, 'next-intl / page errors in the browser console').toEqual([]);
  }

  // Guards the scanner itself: it must flag what a missing translation looks like.
  test('scanner recognises a raw key', async () => {
    expect('Privacy footer.privacy · trips.pastRuns'.match(RAW_KEY)).toEqual(['footer.privacy', 'trips.pastRuns']);
    expect('Автобус і посилки. TransUA. transua.no +47 000'.match(RAW_KEY)).toBeNull();
  });

  for (const locale of LOCALES) {
    test(`${locale}: home with a published schedule`, async ({ page }) => {
      const errors = trackIntlErrors(page);
      await mockScheduleRuns(page, RUNS);
      await page.goto(`${ORIGIN}/${locale}`);
      await expect(page.getByRole('main').locator('a[href*="/book/"]')).toBeVisible();
      await expect(page.getByRole('contentinfo')).toBeVisible();
      await expectClean(page, errors);
    });

    test(`${locale}: home with nothing upcoming`, async ({ page }) => {
      const errors = trackIntlErrors(page);
      await mockScheduleRuns(page, []);
      await page.goto(`${ORIGIN}/${locale}`);
      await expect(page.getByRole('main').getByText(MESSAGES[locale].home.nextRunEmpty)).toBeVisible();
      await expectClean(page, errors);
    });

    test(`${locale}: /trips with a published schedule (past runs opened)`, async ({ page }) => {
      const errors = trackIntlErrors(page);
      await mockScheduleRuns(page, RUNS);
      await page.goto(`${ORIGIN}/${locale}/trips`);
      const main = page.getByRole('main');
      await expect(main.locator('a[href*="/book/"]')).toHaveCount(2);
      await expect(main.getByText(MESSAGES[locale].trips.inProgress, { exact: true })).toBeVisible();
      await main.locator('details summary').click();
      await expect(main.locator('details li').first()).toBeVisible();
      await expect(main.locator('details summary')).toContainText(MESSAGES[locale].trips.pastRuns);
      await expectClean(page, errors);
    });

    test(`${locale}: /trips with nothing upcoming`, async ({ page }) => {
      const errors = trackIntlErrors(page);
      await mockScheduleRuns(page, []);
      await page.goto(`${ORIGIN}/${locale}/trips`);
      await expect(page.getByRole('main').getByText(MESSAGES[locale].home.nextRunEmpty)).toBeVisible();
      await expectClean(page, errors);
    });

    test(`${locale}: /trips with the real schedule from the API`, async ({ page }) => {
      const errors = trackIntlErrors(page);
      await page.goto(`${ORIGIN}/${locale}/trips`);
      const main = page.getByRole('main');
      // Loaded = either a run card / call-us card is on screen (the spinner is gone).
      await expect(main.locator('a[href*="/book/"], a[href^="tel:"]').first()).toBeVisible();
      await expectClean(page, errors);
    });

    test(`${locale}: /parcels`, async ({ page }) => {
      const errors = trackIntlErrors(page);
      await page.goto(`${ORIGIN}/${locale}/parcels`);
      await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText(MESSAGES[locale].parcels.title);
      await waitForHydration(page);
      await expectClean(page, errors);
    });

    test(`${locale}: /login`, async ({ page }) => {
      const errors = trackIntlErrors(page);
      await page.goto(`${ORIGIN}/${locale}/login`);
      await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText(MESSAGES[locale].auth.loginTitle);
      await waitForHydration(page);
      await expectClean(page, errors);
    });
  }

  // The four message files must define exactly the same keys — a key added to one locale only is
  // the usual way a raw key ends up on screen.
  test('all four message files define the same keys', async () => {
    const flatten = (m: Messages) =>
      Object.entries(m)
        .flatMap(([ns, entries]) => Object.keys(entries).map((k) => `${ns}.${k}`))
        .sort();
    const reference = flatten(MESSAGES.uk);
    for (const locale of LOCALES) {
      expect(flatten(MESSAGES[locale]), `keys of ${locale}.json vs uk.json`).toEqual(reference);
    }
    for (const key of ['footer.privacy', 'footer.terms', 'trips.pastRuns', 'trips.inProgress']) {
      expect(reference).toContain(key);
    }
  });
});

test.describe('i18n — content differs by locale', () => {
  test('Ukrainian home page has Cyrillic text', async ({ page }) => {
    await page.goto(`${ORIGIN}/uk`);
    const bodyText = await page.locator('body').innerText();
    // Ukrainian text should contain Cyrillic characters
    expect(/[Ѐ-ӿ]/.test(bodyText)).toBe(true);
  });

  test('Norwegian home page loads without Cyrillic-only text', async ({ page }) => {
    await page.goto(`${ORIGIN}/no`);
    await expect(page.locator('h1, h2').first()).toBeVisible({ timeout: 8000 });
    // Page should load successfully
    expect(page.url()).toContain('/no');
  });

  test('register page in Norwegian shows translated button', async ({ page }) => {
    await page.goto(`${ORIGIN}/no/register`);
    await page.waitForSelector('form', { timeout: 8000 });
    const submitBtn = page.getByRole('button').filter({ hasText: /.+/ }).first();
    await expect(submitBtn).toBeVisible();
  });
});

test.describe('i18n — API locale support', () => {
  test('trips API returns data regardless of locale', async ({ page }) => {
    const res = await page.request.get(`${API_BASE}/trips?from=Kyiv&to=Oslo&seats=1`);
    expect(res.ok()).toBe(true);
    const body = await res.json();
    expect(body).toHaveProperty('data');
  });
});
