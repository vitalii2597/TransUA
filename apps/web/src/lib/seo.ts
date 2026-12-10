import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

export const BASE_URL = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
export const LOCALES = ['uk', 'no', 'sv', 'pl'] as const;
const OG_LOCALE: Record<string, string> = { uk: 'uk_UA', no: 'nb_NO', sv: 'sv_SE', pl: 'pl_PL' };
// hreflang wants the language code: Norwegian Bokmål is "nb", not our "no" route segment.
const HREFLANG: Record<string, string> = { uk: 'uk', no: 'nb', sv: 'sv', pl: 'pl' };

/**
 * Localized title/description plus canonical and hreflang links for one public page,
 * so search engines show each language its own page and text.
 * `page` is a key under `meta` in the messages; `path` is the route after the locale ('' = home).
 */
export async function pageMetadata(locale: string, page: string, path: string): Promise<Metadata> {
  const t = await getTranslations({ locale, namespace: 'meta' });
  const title = t(`${page}Title`);
  const description = t(`${page}Description`);
  const languages: Record<string, string> = Object.fromEntries(
    LOCALES.map((l) => [HREFLANG[l], `/${l}${path}`]),
  );
  languages['x-default'] = `/uk${path}`;

  return {
    // The home title already names the brand, so skip the "%s · TransUA" template there.
    title: path === '' ? { absolute: title } : title,
    description,
    alternates: { canonical: `/${locale}${path}`, languages },
    openGraph: {
      title,
      description,
      type: 'website',
      siteName: 'TransUA',
      locale: OG_LOCALE[locale],
      url: `/${locale}${path}`,
    },
  };
}
