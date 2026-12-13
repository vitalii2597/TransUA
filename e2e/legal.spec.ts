import { test, expect, Page } from '@playwright/test';
import { readFileSync } from 'fs';
import path from 'path';
import { clearSiteSettingsFields } from './helpers/db';

const ORIGIN = 'http://localhost:3000';
const LOCALES = ['uk', 'no', 'sv', 'pl'] as const;
type Locale = (typeof LOCALES)[number];
type Messages = Record<string, Record<string, string>>;
const MESSAGES = Object.fromEntries(
  LOCALES.map((l) => [
    l,
    JSON.parse(readFileSync(path.join(__dirname, `../apps/web/src/messages/${l}.json`), 'utf8')) as Messages,
  ]),
) as Record<Locale, Messages>;

const TERMS_SECTIONS = ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10', 's11'];
const NAMESPACES = Object.keys(MESSAGES.uk);
const RAW_KEY = new RegExp(`\\b(?:${NAMESPACES.join('|')})\\.[A-Za-z][A-Za-z0-9_]*\\b`, 'g');
const INTL_ERROR = /MISSING_MESSAGE|INVALID_MESSAGE|INVALID_KEY|INSUFFICIENT_PATH|FORMATTING_ERROR|IntlError/;

function trackIntlErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (INTL_ERROR.test(msg.text())) errors.push(`[console.${msg.type()}] ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`[pageerror] ${err.message}`));
  return errors;
}

/** Raw keys ("termsPage.s1h") and unformatted ICU placeholders ("{company}", "{years, plural") in main. */
async function expectNoRawText(page: Page, errors: string[]) {
  const text = await page.getByRole('main').innerText();
  expect(Array.from(new Set(text.match(RAW_KEY) ?? [])), 'raw next-intl keys').toEqual([]);
  expect(text.match(/\{[a-zA-Z]+[,}]/g), 'unformatted ICU placeholders').toBeNull();
  expect(errors, 'next-intl / page errors').toEqual([]);
}

test.describe('Terms of service — localized', () => {
  // The support email comes from the admin-edited SiteSettings (GET /settings); with the field empty
  // the page shows the placeholder asserted below. Clear just that field (not the whole row, which
  // site-settings.spec.ts may be using in a parallel worker; that spec never sets supportEmail).
  test.beforeAll(async () => {
    await clearSiteSettingsFields(['supportEmail']);
  });

  for (const locale of ['uk', 'sv', 'pl', 'no'] as const) {
    test(`${locale}: title, all 11 section headings and no raw keys`, async ({ page }) => {
      // Up to ~30 s of polling: the web app caches the settings for 30 s, so a value cleared just now may linger.
      test.setTimeout(90_000);
      const errors = trackIntlErrors(page);
      const m = MESSAGES[locale].termsPage;
      await page.goto(`${ORIGIN}/${locale}/terms`);
      const main = page.getByRole('main');
      // Placeholder from legalDetails() in lib/siteSettings.ts while SiteSettings.supportEmail is empty.
      await expect(async () => {
        await page.reload();
        await expect(main).toContainText('support@transua.no', { timeout: 3000 });
      }).toPass({ timeout: 60_000, intervals: [0, 2000, 5000] });
      await expect(main.getByRole('heading', { level: 1 })).toHaveText(m.title);
      await expect(main.getByText(m.updated, { exact: true })).toBeVisible();
      await expect(main.getByRole('heading', { level: 2 })).toHaveText(TERMS_SECTIONS.map((s) => m[`${s}h`]));
      await expect(page).toHaveTitle(new RegExp(MESSAGES[locale].meta.termsTitle));
      await expectNoRawText(page, errors);
    });
  }

  test('uk terms are no longer the old English text', async ({ page }) => {
    await page.goto(`${ORIGIN}/uk/terms`);
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 1 })).toHaveText('Умови користування');
    await expect(main.getByText('Terms of Service')).toHaveCount(0);
    await expect(main.getByText('Governing Law')).toHaveCount(0);
  });

  test('terms page has its own canonical and hreflang', async ({ page }) => {
    await page.goto(`${ORIGIN}/sv/terms`);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/sv\/terms$/);
    await expect(page.locator('link[rel="alternate"][hreflang="uk"]')).toHaveAttribute('href', /\/uk\/terms$/);
  });
});

test.describe('Privacy policy — retention periods', () => {
  // Plural-correct periods from REQUEST_ARCHIVE_YEARS = 3 / REQUEST_UNCONFIRMED_DAYS = 365 (lib/contact.ts).
  const EXPECTED: Record<Locale, { present: string[]; absent: string[] }> = {
    uk: { present: ['3 роки', '365 днів', '1 міс.'], absent: ['3 року', '3 років', '365 дня', '365 дні'] },
    pl: { present: ['3 lata', '365 dni'], absent: ['3 roku', '3 lat'] },
    no: { present: ['3 år', '365 dager'], absent: ['365 dag'] },
    sv: { present: ['3 år', '365 dagar'], absent: ['365 dag'] },
  };

  for (const locale of LOCALES) {
    test(`${locale}: retention section quotes the archive and unconfirmed periods`, async ({ page }) => {
      const errors = trackIntlErrors(page);
      const m = MESSAGES[locale].privacyPolicy;
      await page.goto(`${ORIGIN}/${locale}/privacy`);
      const main = page.getByRole('main');
      await expect(main.getByRole('heading', { level: 1 })).toHaveText(m.title);
      const retention = main.locator('section').filter({ has: page.getByRole('heading', { name: m.s5h }) });
      for (const s of EXPECTED[locale].present) await expect(retention).toContainText(s);
      const text = await retention.innerText();
      // Whole-word check: "365 днів" must not count as "365 дні".
      for (const s of EXPECTED[locale].absent) {
        expect(text, `"${s}" must not appear`).not.toMatch(new RegExp(`${s.trim()}(?![\\p{L}])`, 'u'));
      }
      // The old "deleted 90 days after the run" policy is gone.
      expect(text).not.toContain('90');
      await expectNoRawText(page, errors);
    });
  }
});
