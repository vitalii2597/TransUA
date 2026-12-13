import { getTranslations } from 'next-intl/server';
import { LegalPage } from '@/components/legal/LegalPage';
import { fetchSiteSettings, legalDetails } from '@/lib/siteSettings';

const SECTIONS = ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10', 's11'] as const;

export default async function TermsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const [t, settings] = await Promise.all([getTranslations({ locale, namespace: 'termsPage' }), fetchSiteSettings()]);
  const LEGAL = legalDetails(settings);
  const values = { company: LEGAL.company, city: LEGAL.city, email: LEGAL.supportEmail };
  return (
    <LegalPage
      title={t('title')}
      updated={t('updated')}
      sections={SECTIONS.map((s) => ({ heading: t(`${s}h`), body: t(`${s}b`, values) }))}
    />
  );
}
