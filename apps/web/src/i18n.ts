import { getRequestConfig } from 'next-intl/server';

const locales = ['uk', 'no', 'sv', 'pl'];

// `requestLocale` replaces the deprecated `locale` argument (next-intl 3.22+), which on
// Next 15 is resolved from the [locale] segment asynchronously.
export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = requested && locales.includes(requested) ? requested : 'uk';
  return {
    locale,
    messages: (await import(`./messages/${locale}.json`)).default,
  };
});
