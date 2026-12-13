'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import api from '@/lib/api';
import { useToast } from '@/components/Toast';
import { Spinner } from '@/components/Spinner';
import { Container } from '@/components/ui/Container';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ChevronDown, Package, Phone, Ticket } from 'lucide-react';
import { useContact } from '@/components/SiteSettingsProvider';
import {
  type Run,
  type ScheduleRunRow,
  toRun,
  PHASE_META,
  parseLocalDate,
  startOfDay,
  fmtDate,
  fmtRange,
  phaseStatus,
  isRunDone,
  isParcelOpen,
} from '@/lib/scheduleRun';

export default function TripsPage() {
  const CONTACT = useContact();
  const t = useTranslations('trips');
  const th = useTranslations('home');
  const tc = useTranslations('common');
  const { locale } = useParams<{ locale: string }>();
  const toast = useToast();
  const intlLocale = { uk: 'uk-UA', no: 'nb-NO', sv: 'sv-SE', pl: 'pl-PL' }[locale] ?? 'en-GB';

  const [runs, setRuns] = useState<Run[] | null>(null);

  useEffect(() => {
    api.get('/schedule-runs')
      .then((res) => setRuns((res.data.data as ScheduleRunRow[]).map(toRun)))
      .catch(() => {
        setRuns([]);
        toast(tc('error'), 'error');
      });
  }, []);

  const today = startOfDay(new Date());
  // What a visitor came for — runs still ahead — leads; finished runs fold away below, newest first.
  const upcoming = (runs ?? []).filter((r) => !isRunDone(r, today));
  const past = (runs ?? []).filter((r) => isRunDone(r, today)).reverse();

  const monthLabel = (run: Run) =>
    parseLocalDate(`${run.month}-01`).toLocaleDateString(intlLocale, { month: 'long', year: 'numeric' });

  return (
    <>
      <div className="border-b border-slate-200 bg-slate-50">
        <Container className="max-w-4xl py-10 sm:py-14">
          <h1 className="text-balance font-display text-2xl leading-tight text-ink sm:text-4xl">{t('title')}</h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-slate-600">{t('subtitle')}</p>
        </Container>
      </div>

      <Container className="max-w-4xl py-10 sm:py-12">
        {runs === null ? (
          <div className="flex justify-center py-16">
            <Spinner />
          </div>
        ) : (
          <>
            {upcoming.length === 0 && (
              <Card className="p-6 sm:p-8">
                <p className="max-w-xl text-pretty text-base text-slate-700">{th('nextRunEmpty')}</p>
                <a
                  href={CONTACT.phoneHref}
                  className="mt-5 inline-flex h-11 items-center gap-2 rounded-lg bg-brand-600 px-5 text-sm font-medium text-white transition-colors hover:bg-brand-700"
                >
                  <Phone className="h-4 w-4" aria-hidden="true" />
                  <span className="font-mono tabular">{CONTACT.phoneDisplay}</span>
                </a>
              </Card>
            )}

            <div className="space-y-5">
              {upcoming.map((run) => {
                // Bookable while either passenger leg (outbound or return) hasn't left yet.
                const bookable = run.phases.some(
                  (p) => (p.type === 'passengers' || p.type === 'return') && phaseStatus(p, today) !== 'done',
                );
                const parcelOpen = isParcelOpen(run, 'TO_NORWAY', today) || isParcelOpen(run, 'TO_UKRAINE', today);
                const underway = run.phases.some((p) => phaseStatus(p, today) !== 'upcoming');

                return (
                  <Card key={run.id} className="p-6 sm:p-7">
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
                      <div className="flex flex-wrap items-center gap-3">
                        <h2 className="font-display text-lg text-ink sm:text-xl">
                          {th('nextRunTitle', { number: run.number, month: monthLabel(run) })}
                        </h2>
                        {underway && <Badge tone="brand">{t('inProgress')}</Badge>}
                      </div>
                    </div>

                    {/* The run as a timeline: a vertical rail on phones, a 4-stop line from sm up. */}
                    <ol className="mt-6 sm:mt-7 sm:grid sm:grid-cols-4">
                      {run.phases.map((phase, i) => {
                        const meta = PHASE_META[phase.type];
                        const Icon = meta.icon;
                        const status = phaseStatus(phase, today);
                        const isLast = i === run.phases.length - 1;
                        const dateText =
                          phase.type === 'destination' && phase.endDate
                            ? fmtRange(phase.date, phase.endDate)
                            : fmtDate(phase.date);

                        return (
                          <li key={phase.type} className="relative flex gap-4 pb-6 last:pb-0 sm:block sm:pb-0 sm:pr-4">
                            {!isLast && (
                              <span
                                className="absolute left-[18px] top-10 h-[calc(100%-2.5rem)] border-l border-dashed border-slate-300 sm:left-11 sm:right-0 sm:top-[18px] sm:h-0 sm:border-l-0 sm:border-t"
                                aria-hidden="true"
                              />
                            )}
                            <span className="relative shrink-0 sm:block">
                              {status === 'current' && (
                                <span className="absolute inline-flex h-9 w-9 animate-ping rounded-full bg-brand-400 opacity-40" />
                              )}
                              <span
                                className={`relative flex h-9 w-9 items-center justify-center rounded-full ${
                                  status === 'done'
                                    ? 'bg-slate-100 text-slate-400'
                                    : status === 'current'
                                      ? 'bg-brand-600 text-white'
                                      : 'bg-brand-50 text-brand-600'
                                }`}
                              >
                                <Icon className="h-4 w-4" aria-hidden="true" />
                              </span>
                            </span>
                            <div className="min-w-0 flex-1 sm:mt-3">
                              <p
                                className={`font-mono text-lg font-semibold tabular ${
                                  status === 'done' ? 'text-slate-500' : 'text-ink'
                                }`}
                              >
                                {dateText}
                              </p>
                              <p className={`text-sm ${status === 'done' ? 'text-slate-500' : 'text-slate-700'}`}>
                                {t(meta.labelKey)}
                              </p>
                              {phase.cutoff && (
                                <p className="mt-1 text-xs text-slate-500">
                                  {t('parcelCutoff', { date: fmtDate(phase.cutoff) })}
                                </p>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ol>

                    {(bookable || parcelOpen) && (
                      <div className="mt-6 flex flex-col gap-3 sm:mt-7 sm:flex-row">
                        {bookable && (
                          <Button href={`/${locale}/book/${run.id}`} className="w-full sm:w-auto">
                            <Ticket className="h-4 w-4" aria-hidden="true" />
                            {t('bookSeat')}
                          </Button>
                        )}
                        {parcelOpen && (
                          <Button
                            href={`/${locale}/parcels/request?run=${run.id}`}
                            variant="secondary"
                            className="w-full sm:w-auto"
                          >
                            <Package className="h-4 w-4" aria-hidden="true" />
                            {t('requestParcel')}
                          </Button>
                        )}
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>

            {past.length > 0 && (
              <details className="group mt-10 border-t border-slate-200 pt-6">
                <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium text-slate-600 hover:text-ink [&::-webkit-details-marker]:hidden">
                  <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" aria-hidden="true" />
                  {t('pastRuns')}
                  <span className="font-mono text-slate-500 tabular">{past.length}</span>
                </summary>
                <ul className="mt-4 divide-y divide-slate-100">
                  {past.map((run) => (
                    <li key={run.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3 text-slate-500">
                      <span className="text-sm">{th('nextRunTitle', { number: run.number, month: monthLabel(run) })}</span>
                      <span className="font-mono text-sm tabular">
                        {fmtRange(run.phases[0].date, run.phases[run.phases.length - 1].date)}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
      </Container>
    </>
  );
}
