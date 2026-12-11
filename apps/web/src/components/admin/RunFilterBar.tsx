'use client';

import { useTranslations } from 'next-intl';
import type { ScheduleRunRow } from '@/lib/scheduleRun';
import { type RequestStatus, useRunLabel } from './adminUi';

const filterCls =
  'h-10 max-w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-ink focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30';

/** Run + status filters shared by the parcel and passenger request pages. */
export function RunFilterBar({
  runs,
  runId,
  status,
  statusLabels,
  onRun,
  onStatus,
}: {
  runs: ScheduleRunRow[];
  runId: string;
  status: '' | RequestStatus;
  statusLabels: Record<RequestStatus, string>;
  onRun: (id: string) => void;
  onStatus: (s: '' | RequestStatus) => void;
}) {
  const t = useTranslations('admin');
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
    </div>
  );
}
