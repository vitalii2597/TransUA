'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { ScheduleRunRow } from '@/lib/scheduleRun';
import { type RequestStatus, useRunLabel } from './adminUi';

const filterCls =
  'h-10 max-w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-ink focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30';

/** Run + status filters and a name/phone search, shared by the parcel and passenger request pages. */
export function RunFilterBar({
  runs,
  runId,
  status,
  statusLabels,
  onRun,
  onStatus,
  onSearch,
}: {
  runs: ScheduleRunRow[];
  runId: string;
  status: '' | RequestStatus;
  statusLabels: Record<RequestStatus, string>;
  onRun: (id: string) => void;
  onStatus: (s: '' | RequestStatus) => void;
  /** Called with the trimmed text 300 ms after typing stops (also to find one person's data for a GDPR request). */
  onSearch: (q: string) => void;
}) {
  const t = useTranslations('admin');
  const [text, setText] = useState('');
  const sent = useRef('');
  useEffect(() => {
    const id = setTimeout(() => {
      const next = text.trim();
      if (next !== sent.current) {
        sent.current = next;
        onSearch(next);
      }
    }, 300);
    return () => clearTimeout(id);
    // onSearch is a fresh closure every render; only typing should restart the timer.
  }, [text]);
  const runLabel = useRunLabel();
  // Newest runs first: that's what staff work on.
  const runOptions = [...runs].sort((a, b) => b.parcelsDate.localeCompare(a.parcelsDate));
  return (
    <div className="mb-4 flex flex-wrap gap-3">
      <select aria-label={t('run')} value={runId} onChange={(e) => onRun(e.target.value)} className={filterCls}>
        <option value="">{t('allRuns')}</option>
        {runOptions.map((r) => (
          <option key={r.id} value={r.id}>
            {runLabel(r)}
          </option>
        ))}
      </select>
      <select
        aria-label={t('status')}
        value={status}
        onChange={(e) => onStatus(e.target.value as '' | RequestStatus)}
        className={filterCls}
      >
        <option value="">{t('allStatuses')}</option>
        {(Object.keys(statusLabels) as RequestStatus[]).map((s) => (
          <option key={s} value={s}>
            {t(statusLabels[s])}
          </option>
        ))}
      </select>
      <input
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={100}
        placeholder={t('searchRequests')}
        aria-label={t('searchRequests')}
        className={`${filterCls} w-full sm:w-64`}
      />
    </div>
  );
}
