import { getTranslations } from 'next-intl/server';
import { LegalPage } from '@/components/legal/LegalPage';
import { LEGAL, REQUEST_RETENTION_DAYS } from '@/lib/contact';

const SECTIONS = ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9'] as const;

export default async function PrivacyPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'privacyPolicy' });
  const values = {
    company: LEGAL.company,
    city: LEGAL.city,
    email: LEGAL.privacyEmail,
    days: REQUEST_RETENTION_DAYS,
  };
  return (
    <LegalPage
      title={t('title')}
      updated={t('updated')}
      sections={SECTIONS.map((s) => ({ heading: t(`${s}h`), body: t(`${s}b`, values) }))}
    />
  );
}
