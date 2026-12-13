'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowRight, Bus, Package, MapPin, Banknote, Phone, Ticket } from 'lucide-react';
import { Container } from '@/components/ui/Container';
import { Button } from '@/components/ui/Button';
import { RouteLine } from '@/components/RouteLine';
import { SprinterJourney } from '@/components/SprinterJourney';
import { NordicMountains } from '@/components/NordicMountains';
import { Flag } from '@/components/Flags';
import api from '@/lib/api';
import { useContact } from '@/components/SiteSettingsProvider';
import {
  type Run,
  type ScheduleRunRow,
  toRun,
  PHASE_META,
  fmtDate,
  fmtRange,
  startOfDay,
  parseLocalDate,
  phaseStatus,
  isParcelOpen,
  pickNextRun,
} from '@/lib/scheduleRun';

// Routes staff publish at /admin/routes (GET /routes returns only the active ones).
interface RouteRow {
  id: string;
  originCity: string;
  destinationCity: string;
  durationHours: number;
}
const MAX_ROUTES = 8;

// Copy that still holds a "[…]" stand-in (prices, trust figures) is not shown to visitors.
const isPlaceholder = (s: string) => s.includes('[');

export default function HomePage() {
  const CONTACT = useContact();
  const t = useTranslations('home');
  const tt = useTranslations('trips');
  const { locale } = useParams<{ locale: string }>();
  const intlLocale = { uk: 'uk-UA', no: 'nb-NO', sv: 'sv-SE', pl: 'pl-PL' }[locale] ?? 'en-GB';

  const STEPS = [
    { title: t('step1Title'), desc: t('step1Desc') },
    { title: t('step2Title'), desc: t('step2Desc') },
    { title: t('step3Title'), desc: t('step3Desc') },
    { title: t('step4Title'), desc: t('step4Desc') },
  ];

  const SELLING_POINTS = [
    { icon: Banknote, title: t('cashTitle'), desc: t('cashDesc'), price: t('cashFrom') },
    { icon: Bus, title: t('sprinterTitle'), desc: t('sprinterDesc'), price: null },
    { icon: MapPin, title: t('doorTitle'), desc: t('doorDesc'), price: null },
    { icon: Package, title: t('parcelTitle'), desc: t('parcelDesc'), price: t('parcelFrom') },
  ];

  const TRUST = [t('trustYears'), t('trustTrips'), t('trustReviews')].filter((s) => !isPlaceholder(s));

  const [runs, setRuns] = useState<Run[] | null>(null);
  const [routes, setRoutes] = useState<RouteRow[]>([]);

  useEffect(() => {
    api
      .get('/schedule-runs')
      .then((res) => setRuns((res.data.data as ScheduleRunRow[]).map(toRun)))
      .catch(() => setRuns([]));
    api
      .get('/routes')
      .then((res) => setRoutes((res.data.data as RouteRow[]).slice(0, MAX_ROUTES)))
      .catch(() => setRoutes([]));
  }, []);

  const today = startOfDay(new Date());
  const nextRun = pickNextRun(runs ?? [], today);
  const nextRunMonthLabel = nextRun
    ? parseLocalDate(`${nextRun.month}-01`).toLocaleDateString(intlLocale, { month: 'long', year: 'numeric' })
    : '';
  // Bookable while either passenger leg (outbound or return) hasn't left yet.
  const nextRunBookable =
    !!nextRun &&
    nextRun.phases.some(
      (p) => (p.type === 'passengers' || p.type === 'return') && phaseStatus(p, today) !== 'done',
    );
  const nextRunParcelOpen =
    !!nextRun && (isParcelOpen(nextRun, 'TO_NORWAY', today) || isParcelOpen(nextRun, 'TO_UKRAINE', today));

  return (
    <>
      {/* ── HERO — the night drive north: the one bold surface on the site ── */}
      <section className="relative overflow-hidden bg-night text-white">
        {/* stars */}
        <div className="stars pointer-events-none absolute inset-x-0 top-0 h-80" aria-hidden="true" />
        {/* aurora borealis */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-96 overflow-hidden" aria-hidden="true">
          <div
            className="aurora absolute -top-10 right-[2%] h-64 w-[58%] rounded-[50%] blur-3xl"
            style={{
              background:
                'linear-gradient(160deg, rgba(45,212,191,0.50), rgba(52,211,153,0.34) 40%, rgba(56,189,248,0.16) 70%, transparent 88%)',
            }}
          />
          <div
            className="aurora absolute top-16 right-[26%] h-48 w-[38%] rounded-[50%] blur-3xl"
            style={{
              animationDelay: '-7s',
              background: 'linear-gradient(200deg, rgba(139,92,246,0.30), rgba(56,189,248,0.18) 55%, transparent 85%)',
            }}
          />
        </div>

        {/* fjord range + the road the van drives */}
        <div className="pointer-events-none absolute inset-x-0 bottom-12 h-36 sm:h-44" aria-hidden="true">
          <NordicMountains night className="!h-full" />
        </div>
        <div className="absolute inset-x-0 bottom-0 h-12 bg-black/30" aria-hidden="true">
          <SprinterJourney />
        </div>

        <Container className="relative pb-52 pt-12 sm:pb-60 sm:pt-16">
          <div className="grid items-start gap-10 lg:grid-cols-[1.15fr_1fr] lg:gap-14">
            <div>
              <p className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-slate-300">
                <span className="flex items-center gap-1.5">
                  <Flag code="ua" />
                  <Flag code="pl" />
                  <Flag code="se" />
                  <Flag code="no" />
                </span>
                {t('corridor')}
              </p>

              <h1 className="mt-5 text-balance font-display text-[1.7rem] leading-[1.2] sm:text-4xl sm:leading-[1.18]">
                {t('headline')}
              </h1>
              <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-300 sm:text-lg">{t('tagline')}</p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Button href={`/${locale}/trips`} size="lg" variant="accent" className="w-full sm:w-auto">
                  {t('bookSeat')} <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
                <Button href={`/${locale}/parcels/request`} size="lg" variant="onDark" className="w-full sm:w-auto">
                  {t('orderPickup')}
                </Button>
              </div>
            </div>

            {/* Next run — real data from the published schedule, shaped like a ticket */}
            <div className="overflow-hidden rounded-2xl bg-white text-ink shadow-lift">
              <div className="px-6 pb-5 pt-6">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-sm font-medium text-slate-500">{t('nextRunEyebrow')}</p>
                  <Link
                    href={`/${locale}/trips`}
                    className="text-sm font-medium text-brand-600 underline-offset-4 hover:underline"
                  >
                    {t('viewFullSchedule')}
                  </Link>
                </div>

                {runs === null && <p className="mt-4 text-sm text-slate-500">{t('nextRunLoading')}</p>}

                {runs !== null && !nextRun && (
                  <p className="mt-4 text-pretty text-base text-slate-700">{t('nextRunEmpty')}</p>
                )}

                {nextRun && (
                  <>
                    <h2 className="mt-1 font-display text-xl text-ink">
                      {t('nextRunTitle', { number: nextRun.number, month: nextRunMonthLabel })}
                    </h2>
                    <ol className="mt-4 divide-y divide-slate-100">
                      {nextRun.phases.map((phase) => {
                        const meta = PHASE_META[phase.type];
                        const Icon = meta.icon;
                        const status = phaseStatus(phase, today);
                        const dateText =
                          phase.type === 'destination' && phase.endDate
                            ? fmtRange(phase.date, phase.endDate)
                            : fmtDate(phase.date);
                        return (
                          <li key={phase.type} className="flex items-center gap-3 py-2.5">
                            <span
                              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                                status === 'done'
                                  ? 'bg-slate-100 text-slate-400'
                                  : status === 'current'
                                    ? 'bg-brand-600 text-white'
                                    : 'bg-brand-50 text-brand-600'
                              }`}
                            >
                              <Icon className="h-4 w-4" aria-hidden="true" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className={`text-sm font-medium ${status === 'done' ? 'text-slate-500' : 'text-ink'}`}>
                                {tt(meta.labelKey)}
                              </p>
                              {phase.cutoff && (
                                <p className="text-xs text-slate-500">
                                  {tt('parcelCutoff', { date: fmtDate(phase.cutoff) })}
                                </p>
                              )}
                            </div>
                            <span
                              className={`font-mono text-sm font-semibold tabular ${
                                status === 'done' ? 'text-slate-500' : 'text-ink'
                              }`}
                            >
                              {dateText}
                            </span>
                          </li>
                        );
                      })}
                    </ol>
                  </>
                )}
              </div>

              {/* ticket perforation */}
              <div className="relative border-t border-dashed border-slate-300" aria-hidden="true">
                <span className="absolute -left-2.5 -top-2.5 h-5 w-5 rounded-full bg-night" />
                <span className="absolute -right-2.5 -top-2.5 h-5 w-5 rounded-full bg-night" />
              </div>

              <div className={`gap-2.5 px-6 py-5 ${nextRun ? 'grid sm:grid-cols-2' : 'flex'}`}>
                {nextRun ? (
                  <>
                  <Button
                    href={nextRunBookable ? `/${locale}/book/${nextRun.id}` : `/${locale}/trips`}
                    className="w-full"
                    aria-label={`${t('bookSeat')} — ${t('nextRunTitle', { number: nextRun.number, month: nextRunMonthLabel })}`}
                  >
                    <Ticket className="h-4 w-4" aria-hidden="true" />
                    {t('bookSeat')}
                  </Button>
                  <Button
                    href={nextRunParcelOpen ? `/${locale}/parcels/request?run=${nextRun.id}` : `/${locale}/parcels/request`}
                    variant="secondary"
                    className="w-full"
                  >
                    <Package className="h-4 w-4" aria-hidden="true" />
                    {t('orderPickup')}
                  </Button>
                  </>
                ) : (
                  <a
                    href={CONTACT.phoneHref}
                    className="inline-flex h-11 items-center gap-2 rounded-lg bg-brand-600 px-5 text-sm font-medium text-white transition-colors hover:bg-brand-700"
                  >
                    <Phone className="h-4 w-4" aria-hidden="true" />
                    <span className="font-mono tabular">{CONTACT.phoneDisplay}</span>
                  </a>
                )}
              </div>
            </div>
          </div>
        </Container>
      </section>

      {/* ── WHY US ── */}
      <section className="border-b border-slate-200">
        <Container className="py-16 sm:py-20">
          <div className="grid gap-10 lg:grid-cols-[1fr_2fr] lg:gap-14">
            <h2 className="text-balance font-display text-2xl leading-tight text-ink sm:text-3xl">
              {t('sellingPointsEyebrow')}
            </h2>
            <div className="grid gap-x-10 gap-y-9 sm:grid-cols-2">
              {SELLING_POINTS.map((f) => (
                <div key={f.title} className="flex items-start gap-4">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-sun-400 text-night">
                    <f.icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className="font-semibold text-ink">{f.title}</h3>
                    <p className="mt-1 text-sm leading-relaxed text-slate-600">{f.desc}</p>
                    {f.price && !isPlaceholder(f.price) && (
                      <p className="mt-1.5 font-mono text-sm font-semibold text-brand-700">{f.price}</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Container>
      </section>

      {/* ── HOW IT WORKS — a real sequence, so it is numbered ── */}
      <section className="bg-slate-50">
        <Container className="py-16 sm:py-20">
          <h2 className="max-w-2xl text-balance font-display text-2xl leading-tight text-ink sm:text-3xl">
            {t('howItWorksTitle')}
          </h2>
          <ol className="mt-12 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s, i) => (
              <li key={s.title} className="relative border-t border-slate-300 pt-6">
                <span
                  className="absolute -top-[5px] left-0 h-[9px] w-[9px] rounded-full bg-brand-600"
                  aria-hidden="true"
                />
                <span className="font-display text-3xl text-brand-600" aria-hidden="true">
                  {i + 1}
                </span>
                <h3 className="mt-3 font-semibold text-ink">{s.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{s.desc}</p>
              </li>
            ))}
          </ol>
        </Container>
      </section>

      {/* ── ROUTES — a departure-board list, not a card grid; hidden until staff add routes ── */}
      {routes.length > 0 && (
      <section>
        <Container className="py-16 sm:py-20">
          <div className="grid gap-10 lg:grid-cols-[1fr_2fr] lg:gap-14">
            <div>
              <h2 className="text-balance font-display text-2xl leading-tight text-ink sm:text-3xl">
                {t('popularRoutesTitle')}
              </h2>
              <Link
                href={`/${locale}/trips`}
                className="mt-5 inline-block text-sm font-medium text-brand-600 underline-offset-4 hover:underline"
              >
                {t('allRoutes')}
              </Link>
            </div>
            <ul className="divide-y divide-slate-200 border-y border-slate-200">
              {routes.map((r) => (
                <li key={r.id}>
                  <Link
                    href={`/${locale}/trips`}
                    className="group flex items-center gap-5 py-5"
                  >
                    <RouteLine
                      from={r.originCity}
                      to={r.destinationCity}
                      middle={t('routeHours', { hours: r.durationHours })}
                      className="min-w-0 flex-1 sm:text-lg"
                    />
                    <span className="hidden w-36 text-sm text-slate-500 md:block">Mercedes Sprinter</span>
                    <ArrowRight
                      className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-brand-600"
                      aria-hidden="true"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </Container>
      </section>
      )}

      {/* ── TRUST — rendered only once real figures replace the placeholders ── */}
      {TRUST.length > 0 && (
        <section className="border-t border-slate-200">
          <Container className="py-12">
            <h2 className="sr-only">{t('trustEyebrow')}</h2>
            <div className="flex flex-wrap items-center justify-center gap-x-12 gap-y-3 text-center">
              {TRUST.map((line) => (
                <p key={line} className="font-display text-lg text-ink">
                  {line}
                </p>
              ))}
            </div>
          </Container>
        </section>
      )}

      {/* ── CTA — returns to the night surface and runs into the footer ── */}
      <section className="bg-night">
        <Container className="py-16 sm:py-20">
          <div className="flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h2 className="max-w-xl text-balance font-display text-3xl leading-tight text-white sm:text-4xl">
                {t('ctaTitle')}
              </h2>
              <p className="mt-4 max-w-lg text-slate-300">{t('ctaSubtitle')}</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button href={`/${locale}/trips`} size="lg" variant="accent">
                {t('ctaButton')} <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
              <a
                href={CONTACT.phoneHref}
                className="inline-flex h-12 items-center gap-2 rounded-lg border border-white/25 px-6 text-base font-medium text-white transition-colors hover:bg-white/10"
              >
                <Phone className="h-4 w-4" aria-hidden="true" />
                <span className="font-mono tabular">{CONTACT.phoneDisplay}</span>
              </a>
            </div>
          </div>
        </Container>
      </section>
    </>
  );
}
