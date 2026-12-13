'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import api from '@/lib/api';
import { useToast } from '@/components/Toast';
import { Spinner } from '@/components/Spinner';
import { Container } from '@/components/ui/Container';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input, Field } from '@/components/ui/Input';
import { EMPTY_SETTINGS, type SiteSettings } from '@/lib/siteSettings';

type Form = Record<keyof SiteSettings, string>;

const textareaCls =
  'w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-ink placeholder:text-slate-500 ' +
  'focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30';

const toForm = (s: SiteSettings): Form =>
  Object.fromEntries(Object.keys(EMPTY_SETTINGS).map((k) => [k, s[k as keyof SiteSettings] ?? ''])) as Form;

// Contacts and company details shown on the public site (header, footer, parcel form, privacy
// policy, terms). Empty fields show placeholders on the site.
export default function AdminSettingsPage() {
  const t = useTranslations('admin');
  const toast = useToast();
  const [form, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState(false);

  const load = () => {
    setLoadError(false);
    api
      .get('/admin/settings')
      .then((res) => setForm(toForm(res.data.data)))
      .catch(() => setLoadError(true));
  };
  useEffect(load, []);

  if (!form && loadError) {
    return (
      <div className="flex flex-col items-center gap-4 py-20 text-sm text-slate-600">
        <p>{t('settingsLoadFailed')}</p>
        <Button variant="secondary" onClick={load}>
          {t('settingsRetry')}
        </Button>
      </div>
    );
  }

  if (!form) {
    return (
      <div className="flex justify-center py-20">
        <Spinner />
      </div>
    );
  }

  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => (f ? { ...f, [k]: e.target.value } : f));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setSaving(true);
    try {
      const res = await api.put('/admin/settings', form);
      setForm(toForm(res.data.data));
      toast(t('settingsSaved'), 'success');
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: { message?: string | string[] } } } }).response?.data?.error?.message;
      toast(`${t('settingsSaveFailed')}${msg ? `: ${Array.isArray(msg) ? msg.join(', ') : msg}` : ''}`, 'error');
    } finally {
      setSaving(false);
    }
  }

  const text = (k: keyof Form, label: string, opts: { hint?: string; type?: string; placeholder?: string } = {}) => (
    <Field label={label} htmlFor={k}>
      <Input id={k} type={opts.type ?? 'text'} value={form[k]} onChange={set(k)} placeholder={opts.placeholder} />
      {opts.hint && <p className="mt-1.5 text-xs text-slate-500">{opts.hint}</p>}
    </Field>
  );
  const area = (k: keyof Form, label: string, hint: string) => (
    <Field label={label} htmlFor={k}>
      <textarea id={k} rows={4} maxLength={500} value={form[k]} onChange={set(k)} className={textareaCls} />
      <p className="mt-1.5 text-xs text-slate-500">{hint}</p>
    </Field>
  );

  return (
    <Container className="max-w-7xl py-8">
      <h1 className="mb-2 font-display text-2xl text-ink sm:text-3xl">{t('settingsTitle')}</h1>
      <p className="mb-6 max-w-2xl text-sm text-slate-600">{t('settingsIntro')}</p>

      <form onSubmit={save} className="grid max-w-3xl gap-6">
        <Card className="space-y-4 p-6">
          <h2 className="font-semibold text-ink">{t('settingsContacts')}</h2>
          {text('mainPhone', t('settingsMainPhone'), { type: 'tel', placeholder: '+4712345678', hint: t('settingsMainPhoneHint') })}
          <div className="grid gap-4 sm:grid-cols-2">
            {text('viberPhone', t('settingsViber'), { type: 'tel', hint: t('settingsSameAsMain') })}
            {text('whatsappPhone', t('settingsWhatsapp'), { type: 'tel', hint: t('settingsSameAsMain') })}
          </div>
          {text('telegram', t('settingsTelegram'), { placeholder: 'transua_bot', hint: t('settingsTelegramHint') })}
          {area('extraContacts', t('settingsExtraContacts'), t('settingsExtraContactsHint'))}
        </Card>

        <Card className="space-y-4 p-6">
          <h2 className="font-semibold text-ink">{t('settingsParcels')}</h2>
          {area('parcelDropoff', t('settingsParcelDropoff'), t('settingsParcelDropoffHint'))}
        </Card>

        <Card className="space-y-4 p-6">
          <h2 className="font-semibold text-ink">{t('settingsCompany')}</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {text('companyName', t('settingsCompanyName'))}
            {text('orgNumber', t('settingsOrgNumber'))}
          </div>
          {text('companyAddress', t('settingsCompanyAddress'))}
          <div className="grid gap-4 sm:grid-cols-2">
            {text('privacyEmail', t('settingsPrivacyEmail'), { type: 'email', hint: t('settingsPrivacyEmailHint') })}
            {text('supportEmail', t('settingsSupportEmail'), { type: 'email' })}
          </div>
        </Card>

        <div className="flex items-center gap-4">
          <Button type="submit" disabled={saving}>
            {t('settingsSave')}
          </Button>
          <p className="text-xs text-slate-500">{t('settingsDelay')}</p>
        </div>
      </form>
    </Container>
  );
}
