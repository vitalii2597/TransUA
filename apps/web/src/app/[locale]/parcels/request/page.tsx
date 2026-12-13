'use client';

import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useTranslations } from 'next-intl';
import { useSiteSettings } from '@/components/SiteSettingsProvider';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { CheckCircle2 } from 'lucide-react';
import api from '@/lib/api';
import { isAuthenticated } from '@/lib/auth';
import { useToast } from '@/components/Toast';
import { Spinner } from '@/components/Spinner';
import { Container } from '@/components/ui/Container';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input, Field } from '@/components/ui/Input';
import {
  type Run,
  type ScheduleRunRow,
  type ParcelDirection,
  toRun,
  fmtDate,
  startOfDay,
  parseLocalDate,
  parcelLastDay,
  isParcelOpen,
} from '@/lib/scheduleRun';

type FormData = {
  direction: ParcelDirection;
  scheduleRunId: string;
  senderName: string;
  phone: string;
  extraPhone?: string;
  pickupAddress: string;
  comment?: string;
  website?: string;
};

// Same normalisation as the API: people paste "+380 (95) 324 10 20".
const normalizePhone = (v: string) => v.replace(/[\s\-().]/g, '').replace(/^00/, '+');
const PHONE = /^\+?[0-9]{9,15}$/;

const selectCls =
  'h-11 w-full rounded-lg border border-slate-200 bg-white px-3.5 text-sm text-ink ' +
  'transition-colors focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30';

// Customers are mostly in Scandinavia sending home, so "from Norway" comes first.
const DIRECTIONS: ParcelDirection[] = ['TO_UKRAINE', 'TO_NORWAY'];

export default function ParcelRequestPage() {
  const { parcelDropoff } = useSiteSettings();
  const t = useTranslations('parcelRequest');
  const tc = useTranslations('common');
  const th = useTranslations('home');
  const { locale } = useParams<{ locale: string }>();
  const toast = useToast();
  const intlLocale = { uk: 'uk-UA', no: 'nb-NO', sv: 'sv-SE', pl: 'pl-PL' }[locale] ?? 'en-GB';

  const [runs, setRuns] = useState<Run[] | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState('');

  const phoneField = z
    .string()
    .transform(normalizePhone)
    .refine((v) => PHONE.test(v), t('invalidPhone'));

  const schema = z.object({
    direction: z.enum(['TO_NORWAY', 'TO_UKRAINE']),
    scheduleRunId: z.string().min(1, t('required')),
    senderName: z.string().trim().min(1, t('required')).max(100),
    phone: phoneField,
    extraPhone: z
      .string()
      .optional()
      .transform((v) => (v ? normalizePhone(v) : ''))
      .refine((v) => v === '' || PHONE.test(v), t('invalidPhone')),
    pickupAddress: z.string().trim().min(1, t('required')).max(300),
    comment: z.string().max(500).optional(),
    website: z.string().optional(),
  });

  const { register, handleSubmit, reset, watch, setValue, formState: { errors, isSubmitting } } = useForm<FormData>({
    resolver: zodResolver(schema),
    defaultValues: {
      direction: 'TO_UKRAINE',
      scheduleRunId: '',
      senderName: '',
      phone: '',
      extraPhone: '',
      pickupAddress: '',
      comment: '',
      website: '',
    },
  });
  const direction = watch('direction');
  const scheduleRunId = watch('scheduleRunId');

  const today = startOfDay(new Date());
  const openRuns = (d: ParcelDirection) => (runs ?? []).filter((r) => isParcelOpen(r, d, today));

  useEffect(() => {
    // Read ?run= directly: useSearchParams would force a Suspense boundary for this page.
    const preselected = new URLSearchParams(window.location.search).get('run');
    const me = isAuthenticated() ? api.get('/users/me').then((r) => r.data.data).catch(() => null) : Promise.resolve(null);

    Promise.all([api.get('/schedule-runs'), me])
      .then(([runsRes, user]) => {
        const all = (runsRes.data.data as ScheduleRunRow[]).map(toRun);
        setRuns(all);
        const todayNow = startOfDay(new Date());
        const pre = all.find((r) => r.id === preselected);
        // Prefer the preselected run; pick the first direction that is still open for it.
        const dir =
          DIRECTIONS.find((d) => (pre ? isParcelOpen(pre, d, todayNow) : all.some((r) => isParcelOpen(r, d, todayNow)))) ??
          'TO_UKRAINE';
        const runId =
          pre && isParcelOpen(pre, dir, todayNow) ? pre.id : (all.find((r) => isParcelOpen(r, dir, todayNow))?.id ?? '');
        reset({
          direction: dir,
          scheduleRunId: runId,
          senderName: user ? `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim() : '',
          phone: user?.phone ?? '',
          extraPhone: '',
          pickupAddress: '',
          comment: '',
          website: '',
        });
      })
      .catch(() => {
        setRuns([]);
        toast(tc('error'), 'error');
      });
  }, []);

  // Switching direction can leave a run selected that is closed for it; move to the first open one.
  useEffect(() => {
    if (!runs) return;
    const open = openRuns(direction);
    if (!open.some((r) => r.id === scheduleRunId)) setValue('scheduleRunId', open[0]?.id ?? '');
  }, [direction, runs]);

  async function onSubmit(data: FormData) {
    setError('');
    try {
      await api.post('/parcel-requests', {
        ...data,
        extraPhone: data.extraPhone || undefined,
        comment: data.comment?.trim() || undefined,
        website: data.website || undefined,
      });
      setSentTo(data.phone);
    } catch (err: any) {
      const code = err.response?.data?.error?.code;
      setError(
        code === 'RUN_CLOSED'
          ? t('runClosed')
          : code === 'RUN_FULL'
            ? t('runFull')
            : err.response?.status === 429
              ? t('tooManyAttempts')
              : tc('error'),
      );
    }
  }

  if (runs === null)
    return (
      <div className="flex justify-center py-24">
        <Spinner />
      </div>
    );

  if (sentTo)
    return (
      <Container className="max-w-xl py-16">
        <Card className="p-8 text-center">
          <div role="status">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" aria-hidden="true" />
            <h1 className="mt-4 font-display text-2xl font-semibold text-ink">{t('successTitle')}</h1>
            <p className="mt-2 text-slate-600">{t('successText', { phone: sentTo })}</p>
          </div>
          <Button href={`/${locale}/trips`} variant="secondary" className="mt-6">
            {t('backToSchedule')}
          </Button>
        </Card>
      </Container>
    );

  const noOpenRuns = DIRECTIONS.every((d) => openRuns(d).length === 0);
  const runLabel = (r: Run) => {
    const month = parseLocalDate(`${r.month}-01`).toLocaleDateString(intlLocale, { month: 'long', year: 'numeric' });
    // same "Рейс №N · month" label as the home page, /trips and the admin
    return th('nextRunTitle', { number: r.number, month });
  };
  const selectedRun = openRuns(direction).find((r) => r.id === scheduleRunId);
  const fromNorway = direction === 'TO_UKRAINE';

  return (
    <Container className="max-w-xl py-12">
      <p className="font-mono text-xs font-semibold uppercase tracking-wider text-brand-600">{t('eyebrow')}</p>
      <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-ink">{t('title')}</h1>
      <p className="mt-2 text-slate-500">{t('subtitle')}</p>

      <Card className="mt-8 p-6">
        {noOpenRuns ? (
          <div className="text-center">
            <p className="text-slate-600">{t('noRuns')}</p>
            <Button href={`/${locale}/trips`} variant="secondary" className="mt-6">
              {t('backToSchedule')}
            </Button>
          </div>
        ) : (
          <>
            {error && (
              <div role="alert" className="mb-5 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
              <fieldset>
                <legend className="mb-1.5 block text-sm font-medium text-slate-700">{t('direction')}</legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  {DIRECTIONS.map((d) => {
                    const closed = openRuns(d).length === 0;
                    return (
                      <label
                        key={d}
                        className={`flex cursor-pointer flex-col rounded-lg border p-3.5 transition-colors has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-500/40 ${
                          closed ? 'cursor-not-allowed opacity-50' : 'border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <input type="radio" value={d} disabled={closed} className="sr-only" {...register('direction')} />
                        <span className="font-medium text-ink">{t(d === 'TO_UKRAINE' ? 'fromNorway' : 'fromUkraine')}</span>
                        <span className="mt-0.5 text-sm text-slate-500">
                          {closed ? t('noRunsDirection') : t(d === 'TO_UKRAINE' ? 'fromNorwayHint' : 'fromUkraineHint')}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <Field label={t('run')} htmlFor="scheduleRunId" error={errors.scheduleRunId?.message}>
                <select id="scheduleRunId" className={selectCls} {...register('scheduleRunId')}>
                  {openRuns(direction).map((r) => (
                    <option key={r.id} value={r.id}>
                      {runLabel(r)}
                    </option>
                  ))}
                </select>
                {selectedRun && (
                  <p className="mt-1.5 text-xs text-slate-500">
                    {t('until', { date: fmtDate(parcelLastDay(selectedRun, direction)) })}
                  </p>
                )}
              </Field>

              {/* Parcels from Ukraine can also be sent to the team by post (e.g. Nova Poshta): set in /admin/settings. */}
              {direction === 'TO_NORWAY' && parcelDropoff && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
                  <p className="font-medium text-ink">{t('dropoffTitle')}</p>
                  <p className="mt-1 whitespace-pre-line text-slate-600">{parcelDropoff}</p>
                </div>
              )}

              <Field label={t('senderName')} htmlFor="senderName" error={errors.senderName?.message}>
                <Input id="senderName" autoComplete="name" {...register('senderName')} />
              </Field>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={t('phone')} htmlFor="phone" error={errors.phone?.message}>
                  <Input
                    id="phone"
                    type="tel"
                    autoComplete="tel"
                    placeholder={fromNorway ? '+47 …' : '+380 …'}
                    className="font-mono"
                    {...register('phone')}
                  />
                </Field>
                <Field label={t('extraPhone')} htmlFor="extraPhone" error={errors.extraPhone?.message}>
                  <Input
                    id="extraPhone"
                    type="tel"
                    placeholder={fromNorway ? '+380 …' : '+47 …'}
                    className="font-mono"
                    {...register('extraPhone')}
                  />
                </Field>
              </div>

              <Field label={t('pickupAddress')} htmlFor="pickupAddress" error={errors.pickupAddress?.message}>
                <Input
                  id="pickupAddress"
                  autoComplete="street-address"
                  placeholder={t(fromNorway ? 'pickupPlaceholderNo' : 'pickupPlaceholderUa')}
                  {...register('pickupAddress')}
                />
              </Field>

              <Field label={t('comment')} htmlFor="comment" error={errors.comment?.message}>
                <textarea
                  id="comment"
                  rows={3}
                  maxLength={500}
                  placeholder={t('commentPlaceholder')}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-ink placeholder:text-slate-500 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
                  {...register('comment')}
                />
              </Field>

              {/* Honeypot: hidden from people and screen readers; bots that fill it get a fake success. */}
              <div className="absolute -left-[9999px] h-px w-px overflow-hidden" aria-hidden="true">
                <label htmlFor="website">Website</label>
                <input id="website" type="text" tabIndex={-1} autoComplete="off" {...register('website')} />
              </div>

              <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
                {isSubmitting ? tc('loading') : t('submit')}
              </Button>
              <p className="text-center text-xs text-slate-500">
                {t('privacyNote')}{' '}
                <Link href={`/${locale}/privacy`} className="underline hover:text-ink">
                  {t('privacyLink')}
                </Link>
              </p>
            </form>
          </>
        )}
      </Card>
    </Container>
  );
}
