import { getTranslations } from 'next-intl/server';
import { LegalPage } from '@/components/legal/LegalPage';
import { REQUEST_ARCHIVE_YEARS, REQUEST_UNCONFIRMED_DAYS, TELEGRAM_AUTODELETE_MONTHS } from '@/lib/contact';
import { fetchSiteSettings, legalDetails } from '@/lib/siteSettings';

const SECTIONS = ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9'] as const;

export default async function PrivacyPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const [t, settings] = await Promise.all([getTranslations({ locale, namespace: 'privacyPolicy' }), fetchSiteSettings()]);
  const LEGAL = legalDetails(settings);
  const values = {
    company: LEGAL.company,
    city: LEGAL.city,
    email: LEGAL.privacyEmail,
    years: REQUEST_ARCHIVE_YEARS,
    days: REQUEST_UNCONFIRMED_DAYS,
    telegramMonths: TELEGRAM_AUTODELETE_MONTHS,
  };
  return (
    <LegalPage
      title={t('title')}
      updated={t('updated')}
      sections={SECTIONS.map((s) => ({ heading: t(`${s}h`), body: t(`${s}b`, values) }))}
    />
  );
}
