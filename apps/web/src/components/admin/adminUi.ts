'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useParams } from 'next/navigation';
import { parseLocalDate } from '@/lib/scheduleRun';

export type RequestStatus = 'NEW' | 'CONFIRMED' | 'CANCELLED';

export const STATUS_CLS: Record<RequestStatus, string> = {
  NEW: 'border-amber-200 bg-amber-50 text-amber-800',
  CONFIRMED: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  CANCELLED: 'border-slate-200 bg-slate-50 text-slate-600',
};

export const INTL_LOCALE: Record<string, string> = { uk: 'uk-UA', no: 'nb-NO', sv: 'sv-SE', pl: 'pl-PL' };

/** "Рейс №2 · грудень 2026 р." for a run, instead of the raw "2026-12 #2". */
export function useRunLabel() {
  const th = useTranslations('home');
  const { locale } = useParams<{ locale: string }>();
  const intl = INTL_LOCALE[locale] ?? 'en-GB';
  return (run: { month: string; number: number }) =>
    th('nextRunTitle', {
      number: run.number,
      month: parseLocalDate(`${run.month}-01`).toLocaleDateString(intl, { month: 'long', year: 'numeric' }),
    });
}

/** Phone-width screens get cards instead of wide tables. Renders the table until mounted. */
export function useIsMobile(query = '(max-width: 767px)') {
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const update = () => setMobile(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, [query]);
  return mobile;
}

/** Run/status filters from the URL (?run=…&status=…), e.g. deep links from the admin overview. */
export function filtersFromQuery(q: URLSearchParams | null): { runId: string; status: '' | RequestStatus } {
  const status = q?.get('status');
  return {
    runId: q?.get('run') ?? '',
    status: status === 'NEW' || status === 'CONFIRMED' || status === 'CANCELLED' ? status : '',
  };
}

export interface OverviewCounts {
  NEW: number;
  CONFIRMED: number;
  CANCELLED: number;
  TO_NORWAY: number;
  TO_UKRAINE: number;
}

export interface OverviewRun {
  run: {
    id: string;
    month: string;
    number: number;
    parcelsDate: string;
    parcelsCutoff: string;
    passengersDate: string;
    destinationStart: string;
    destinationEnd: string;
    returnDate: string;
  };
  parcels: OverviewCounts;
  passengers: OverviewCounts;
  bookingRequests: OverviewCounts;
}

export interface Overview {
  runs: OverviewRun[];
  newParcels: number;
  newBookings: number;
}
