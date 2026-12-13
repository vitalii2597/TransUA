import { NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import '../globals.css';
import { Inter, Unbounded, JetBrains_Mono } from 'next/font/google';

// All three faces ship Cyrillic — required, since uk is the primary locale. Unbounded (display)
// is loaded at a single weight on purpose: it is a wide face that turns heavy at 700, so every
// `font-display` heading renders at 600 whatever font-weight utility sits next to it.
const inter = Inter({ subsets: ['latin', 'cyrillic'], display: 'swap', variable: '--font-sans' });
const unbounded = Unbounded({ subsets: ['latin', 'cyrillic'], weight: '600', display: 'swap', variable: '--font-display' });
const jetbrains = JetBrains_Mono({ subsets: ['latin', 'cyrillic'], display: 'swap', variable: '--font-mono' });
const fontVars = `${inter.variable} ${unbounded.variable} ${jetbrains.variable}`;

import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import { ToastProvider } from '@/components/Toast';
import NextTopLoader from 'nextjs-toploader';
import MobileActionBar from '@/components/layout/MobileActionBar';
import { BASE_URL } from '@/lib/seo';
import { fetchSiteSettings } from '@/lib/siteSettings';
import { SiteSettingsProvider } from '@/components/SiteSettingsProvider';

const locales = ['uk', 'no', 'sv', 'pl'];

// Site-wide defaults in the visitor's language. Canonical/hreflang are per page (see lib/seo.ts),
// set only in the layouts of indexable pages, so no page inherits another page's canonical.
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'meta' });
  return {
    metadataBase: new URL(BASE_URL),
    title: { default: t('homeTitle'), template: '%s · TransUA' },
    description: t('homeDescription'),
    openGraph: { siteName: 'TransUA', type: 'website', title: t('homeTitle'), description: t('homeDescription') },
  };
}

const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'TravelAgency',
  name: 'TransUA',
  description: 'Bus trips and parcel delivery between Ukraine and Scandinavia',
  url: BASE_URL,
  areaServed: ['Ukraine', 'Norway', 'Sweden'],
  availableLanguage: ['Ukrainian', 'Norwegian', 'Swedish', 'Polish'],
};

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!locales.includes(locale)) notFound();
  const [messages, settings] = await Promise.all([getMessages(), fetchSiteSettings()]);

  return (
    <html lang={locale} className={fontVars}>
      <head>
        <link rel="icon" href="/favicon.svg" />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      </head>
      <body className="min-h-screen flex flex-col overflow-x-clip bg-white font-sans text-ink antialiased">
        <NextIntlClientProvider messages={messages}>
          <SiteSettingsProvider value={settings}>
          <NextTopLoader color="#2563eb" height={2} showSpinner={false} />
          <ToastProvider>
            <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-brand-600 focus:px-4 focus:py-2 focus:text-white">Skip to content</a>
            <Navbar />
            <main id="main-content" className="flex-1">{children}</main>
            <Footer />
            <MobileActionBar />
          </ToastProvider>
          </SiteSettingsProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
