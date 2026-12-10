import { NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import '../globals.css';
import { Inter, Bricolage_Grotesque, JetBrains_Mono } from 'next/font/google';

// Inter/JetBrains Mono ship Cyrillic glyphs — needed for the uk locale. Bricolage Grotesque
// (display font) has no Cyrillic subset on Google Fonts; Cyrillic headings fall through to
// `font-sans` (Inter) via the `display` font-family stack in tailwind.config.ts, by design.
const inter = Inter({ subsets: ['latin', 'cyrillic'], display: 'swap', variable: '--font-sans' });
const bricolage = Bricolage_Grotesque({ subsets: ['latin'], display: 'swap', variable: '--font-display' });
const jetbrains = JetBrains_Mono({ subsets: ['latin', 'cyrillic'], display: 'swap', variable: '--font-mono' });
const fontVars = `${inter.variable} ${bricolage.variable} ${jetbrains.variable}`;

import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import CookieBanner from '@/components/CookieBanner';
import { ToastProvider } from '@/components/Toast';
import NextTopLoader from 'nextjs-toploader';
import MobileActionBar from '@/components/layout/MobileActionBar';
import { BASE_URL } from '@/lib/seo';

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
  const messages = await getMessages();

  return (
    <html lang={locale} className={fontVars}>
      <head>
        <link rel="icon" href="/favicon.svg" />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      </head>
      <body className="min-h-screen flex flex-col overflow-x-clip bg-white font-sans text-ink antialiased">
        <NextIntlClientProvider messages={messages}>
          <NextTopLoader color="#2563eb" height={2} showSpinner={false} />
          <ToastProvider>
            <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-brand-600 focus:px-4 focus:py-2 focus:text-white">Skip to content</a>
            <Navbar />
            <main id="main-content" className="flex-1">{children}</main>
            <Footer />
            <MobileActionBar />
            <CookieBanner />
          </ToastProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
