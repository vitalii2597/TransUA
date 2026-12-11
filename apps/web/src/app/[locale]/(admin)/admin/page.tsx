'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useParams } from 'next/navigation';
import { Package, Users, ArrowRight, CalendarPlus } from 'lucide-react';
import api from '@/lib/api';
import { useToast } from '@/components/Toast';
import { Spinner } from '@/components/Spinner';
import { Container } from '@/components/ui/Container';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { fmtDate } from '@/lib/scheduleRun';
import { type Overview, type OverviewCounts, useRunLabel } from '@/components/admin/adminUi';

// "What needs doing now": new requests waiting for a call, then each upcoming run at a glance.
export default function AdminPage() {
  const t = useTranslations('admin');
  const tt = useTranslations('trips');
  const { locale } = useParams<{ locale: string }>();
  const toast = useToast();
  const runLabel = useRunLabel();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    api
      .get('/admin/overview')
      .then((res) => setOverview(res.data.data))
      .catch(() => {
        setFailed(true);
        toast(t('overviewLoadFailed'), 'error');
      });
  }, []);

  const base = `/${locale}/admin`;

  if (!overview)
    return failed ? (
      <Container className="max-w-5xl py-10 text-sm text-slate-500">{t('overviewLoadFailed')}</Container>
    ) : (
      <div className="flex justify-center py-20">
        <Spinner />
      </div>
    );

  const waiting = [
    { n: overview.newParcels, label: t('newParcelRequests'), href: `${base}/parcel-requests?status=NEW`, icon: Package },
    { n: overview.newBookings, label: t('newSeatRequests'), href: `${base}/booking-requests?status=NEW`, icon: Users },
  ];

  const line = (c: OverviewCounts, confirmedKey: string) => (
    <span>
      <strong className={c.NEW > 0 ? 'text-amber-700' : 'text-ink'}>{t('countNew', { n: c.NEW })}</strong>
      {' · '}
      {t(confirmedKey, { n: c.CONFIRMED })}
    </span>
  );

  return (
    <Container className="max-w-5xl py-8">
      <h1 className="mb-6 font-display text-2xl text-ink sm:text-3xl">{t('overviewTitle')}</h1>

      {/* Waiting for a call back */}
      <div className="mb-8 grid gap-3 sm:grid-cols-2">
        {waiting.map((w) => (
          <Link key={w.href} href={w.href} className="group">
            <Card
              className={`flex items-center gap-4 p-5 transition-colors group-hover:border-brand-300 ${
                w.n > 0 ? 'border-amber-200 bg-amber-50/60' : ''
              }`}
            >
              <span
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                  w.n > 0 ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-500'
                }`}
              >
                <w.icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="flex-1">
                <span className="block font-mono text-3xl tabular text-ink">{w.n}</span>
                <span className="text-sm text-slate-600">{w.label}</span>
              </span>
              <ArrowRight className="h-5 w-5 text-slate-400 group-hover:text-brand-600" aria-hidden="true" />
            </Card>
          </Link>
        ))}
      </div>

      <h2 className="mb-3 font-display text-lg text-ink">{t('upcomingRuns')}</h2>
      {overview.runs.length === 0 ? (
        <Card className="flex flex-col items-start gap-3 p-6 text-sm text-slate-600">
          {t('noUpcomingRuns')}
          <Button href={`${base}/schedule-runs`} size="sm">
            <CalendarPlus className="h-4 w-4" aria-hidden="true" />
            {t('addRun')}
          </Button>
        </Card>
      ) : (
        <div className="space-y-3">
          {overview.runs.map(({ run, parcels, passengers }) => (
            <Card key={run.id} className="p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h3 className="font-display text-base text-ink">{runLabel(run)}</h3>
                <p className="font-mono text-xs tabular text-slate-500">
                  {tt('parcelDeparture')} {fmtDate(run.parcelsDate.slice(0, 10))} · {tt('passengerDeparture')}{' '}
                  {fmtDate(run.passengersDate.slice(0, 10))} · {tt('returnDeparture')} {fmtDate(run.returnDate.slice(0, 10))}
                </p>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <Link
                  href={`${base}/parcel-requests?run=${run.id}`}
                  className="rounded-xl border border-slate-200 p-4 text-sm hover:border-brand-300 hover:bg-brand-50/40"
                >
                  <span className="mb-1 flex items-center gap-2 font-medium text-ink">
                    <Package className="h-4 w-4 text-slate-500" aria-hidden="true" /> {t('tabParcels')}
                  </span>
                  <span className="block text-slate-600">{line(parcels, 'countScheduled')}</span>
                  <span className="mt-1 block text-xs text-slate-500">
                    {t('fromUkraineN', { n: parcels.TO_NORWAY })} · {t('fromNorwayN', { n: parcels.TO_UKRAINE })}
                  </span>
                </Link>
                <Link
                  href={`${base}/booking-requests?run=${run.id}`}
                  className="rounded-xl border border-slate-200 p-4 text-sm hover:border-brand-300 hover:bg-brand-50/40"
                >
                  <span className="mb-1 flex items-center gap-2 font-medium text-ink">
                    <Users className="h-4 w-4 text-slate-500" aria-hidden="true" /> {t('tabPassengers')}
                    <span className="text-xs font-normal text-slate-400">({t('peopleNote')})</span>
                  </span>
                  <span className="block text-slate-600">{line(passengers, 'countConfirmed')}</span>
                  <span className="mt-1 block text-xs text-slate-500">
                    {t('toNorwayN', { n: passengers.TO_NORWAY })} · {t('toUkraineN', { n: passengers.TO_UKRAINE })}
                  </span>
                </Link>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Older sections from the seat-map booking model, kept reachable but out of the way */}
      <p className="mt-10 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-500">
        <span>{t('otherSections')}:</span>
        <Link href={`${base}/users`} className="hover:text-ink hover:underline">{t('users')}</Link>
        <Link href={`${base}/trips`} className="hover:text-ink hover:underline">{t('trips')}</Link>
        <Link href={`${base}/parcels`} className="hover:text-ink hover:underline">{t('parcels')}</Link>
      </p>
    </Container>
  );
}
