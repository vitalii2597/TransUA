'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useParams } from 'next/navigation';
import { Trash2 } from 'lucide-react';
import api from '@/lib/api';
import { useToast } from '@/components/Toast';
import { Spinner } from '@/components/Spinner';
import { Pagination } from '@/components/Pagination';
import { Container } from '@/components/ui/Container';
import { Card } from '@/components/ui/Card';
import { type ScheduleRunRow, fmtDate } from '@/lib/scheduleRun';

type Status = 'NEW' | 'CONFIRMED' | 'CANCELLED';

interface ParcelRequest {
  id: string;
  direction: 'TO_NORWAY' | 'TO_UKRAINE';
  senderName: string;
  phone: string;
  extraPhone: string | null;
  pickupAddress: string;
  comment: string | null;
  status: Status;
  pickupDate: string | null;
  createdAt: string;
  scheduleRun: { month: string; number: number; parcelsCutoff: string; destinationStart: string; destinationEnd: string };
}

const STATUS_LABEL: Record<Status, string> = {
  NEW: 'statusNew',
  CONFIRMED: 'statusScheduled',
  CANCELLED: 'statusCancelled',
};

const STATUS_CLS: Record<Status, string> = {
  NEW: 'border-amber-200 bg-amber-50 text-amber-800',
  CONFIRMED: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  CANCELLED: 'border-slate-200 bg-slate-50 text-slate-600',
};

const filterCls =
  'h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-ink focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30';

const PAGE_SIZE = 20;

export default function AdminParcelRequestsPage() {
  const t = useTranslations('admin');
  const tp = useTranslations('parcelRequest');
  const tc = useTranslations('common');
  const toast = useToast();
  const { locale } = useParams<{ locale: string }>();
  const [requests, setRequests] = useState<ParcelRequest[] | null>(null);
  const [runs, setRuns] = useState<ScheduleRunRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [runId, setRunId] = useState('');
  const [status, setStatus] = useState<'' | Status>('');
  const [savingId, setSavingId] = useState<string | null>(null);

  useEffect(() => {
    api.get('/schedule-runs')
      .then((res) => setRuns(res.data.data))
      .catch(() => {});
  }, []);

  // Requests grow without bound, so paginate and filter server-side.
  useEffect(() => {
    api.get('/admin/parcel-requests', {
      params: { page, limit: PAGE_SIZE, runId: runId || undefined, status: status || undefined },
    })
      .then((res) => {
        setRequests(res.data.data);
        setTotal(res.data.meta.total);
      })
      .catch(() => toast('Failed to load parcel requests', 'error'));
  }, [page, runId, status]);

  async function patch(id: string, body: { status?: Status; pickupDate?: string | null }) {
    setSavingId(id);
    try {
      const res = await api.patch(`/admin/parcel-requests/${id}`, body);
      setRequests((prev) => prev?.map((r) => (r.id === id ? { ...r, ...res.data.data } : r)) ?? prev);
      toast('Saved', 'success');
    } catch {
      toast('Failed to save', 'error');
    } finally {
      setSavingId(null);
    }
  }

  async function remove(id: string) {
    if (!confirm(t('confirmDeleteRequest'))) return;
    setSavingId(id);
    try {
      await api.delete(`/admin/parcel-requests/${id}`);
      setRequests((prev) => prev?.filter((r) => r.id !== id) ?? prev);
      setTotal((n) => n - 1);
      toast('Deleted', 'success');
    } catch {
      toast('Failed to delete', 'error');
    } finally {
      setSavingId(null);
    }
  }

  if (requests === null)
    return (
      <div className="flex justify-center py-20">
        <Spinner />
      </div>
    );

  const intlLocale = { uk: 'uk-UA', no: 'nb-NO', sv: 'sv-SE', pl: 'pl-PL' }[locale] ?? 'en-GB';
  const fmtCreated = (iso: string) => new Date(iso).toLocaleString(intlLocale, { dateStyle: 'short', timeStyle: 'short' });
  // Newest runs first in the filter: that's what staff work on.
  const runOptions = [...runs].sort((a, b) => b.parcelsDate.localeCompare(a.parcelsDate));

  return (
    <Container className="max-w-7xl py-10">
      <h1 className="mb-6 font-display text-3xl font-semibold text-ink">{t('parcelRequests')}</h1>

      <div className="mb-4 flex flex-wrap gap-3">
        <select
          aria-label={t('run')}
          value={runId}
          onChange={(e) => {
            setRunId(e.target.value);
            setPage(1);
          }}
          className={filterCls}
        >
          <option value="">{t('allRuns')}</option>
          {runOptions.map((r) => (
            <option key={r.id} value={r.id}>
              {r.month} #{r.number}
            </option>
          ))}
        </select>
        <select
          aria-label={t('status')}
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as '' | Status);
            setPage(1);
          }}
          className={filterCls}
        >
          <option value="">{t('allStatuses')}</option>
          {(Object.keys(STATUS_LABEL) as Status[]).map((s) => (
            <option key={s} value={s}>
              {t(STATUS_LABEL[s])}
            </option>
          ))}
        </select>
      </div>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50">
              <tr>
                {[t('date'), t('run'), t('direction'), t('customer'), t('pickupAddress'), t('comment'), t('pickupDate'), t('status'), ''].map((h, i) => (
                  <th key={i} className="whitespace-nowrap px-4 py-3 text-left font-semibold text-slate-600">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {requests.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                    {tc('noData')}
                  </td>
                </tr>
              ) : (
                requests.map((r) => {
                  const lastDay = r.direction === 'TO_NORWAY' ? r.scheduleRun.parcelsCutoff : r.scheduleRun.destinationEnd;
                  const busy = savingId === r.id;
                  return (
                    <tr key={r.id} className="border-t border-slate-100 align-top">
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs tabular text-slate-500">{fmtCreated(r.createdAt)}</td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono tabular">
                        {r.scheduleRun.month} #{r.scheduleRun.number}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        {tp(r.direction === 'TO_UKRAINE' ? 'fromNorway' : 'fromUkraine')}
                        <br />
                        <span className="font-mono text-xs tabular text-slate-500">
                          {tp('until', { date: fmtDate(lastDay.slice(0, 10)) })}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {r.senderName}
                        <br />
                        <a href={`tel:${r.phone}`} className="font-mono text-xs tabular text-brand-700 hover:underline">
                          {r.phone}
                        </a>
                        {r.extraPhone && (
                          <>
                            <br />
                            <a href={`tel:${r.extraPhone}`} className="font-mono text-xs tabular text-brand-700 hover:underline">
                              {r.extraPhone}
                            </a>
                          </>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className="block max-w-[220px] whitespace-pre-line break-words">{r.pickupAddress}</span>
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        <span className="block max-w-[220px] whitespace-pre-line break-words">{r.comment ?? '—'}</span>
                      </td>
                      <td className="px-4 py-3">
                        {/* Uncontrolled + save on blur: date inputs fire change per typed segment,
                            so saving on change would store half-typed dates. */}
                        <input
                          key={`${r.id}-${r.pickupDate ?? ''}`}
                          type="date"
                          aria-label={t('pickupDate')}
                          defaultValue={r.pickupDate ? r.pickupDate.slice(0, 10) : ''}
                          onBlur={(e) => {
                            const next = e.target.value || null;
                            if (next !== (r.pickupDate ? r.pickupDate.slice(0, 10) : null)) patch(r.id, { pickupDate: next });
                          }}
                          className="rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-sm tabular focus:outline-none focus:ring-2 focus:ring-brand-500/30 disabled:opacity-50"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <select
                          aria-label={t('status')}
                          value={r.status}
                          disabled={busy}
                          onChange={(e) => patch(r.id, { status: e.target.value as Status })}
                          className={`rounded-lg border px-2.5 py-1.5 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-brand-500/30 disabled:opacity-50 ${STATUS_CLS[r.status]}`}
                        >
                          {(Object.keys(STATUS_LABEL) as Status[]).map((s) => (
                            <option key={s} value={s}>
                              {t(STATUS_LABEL[s])}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => remove(r.id)}
                          disabled={busy}
                          aria-label={t('deleteRequest')}
                          title={t('deleteRequest')}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 disabled:opacity-50"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <Pagination total={total} page={page} pageSize={PAGE_SIZE} onChange={setPage} />
      </Card>
    </Container>
  );
}
