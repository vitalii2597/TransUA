'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useParams, useSearchParams } from 'next/navigation';
import { Trash2, Phone } from 'lucide-react';
import api from '@/lib/api';
import { useToast } from '@/components/Toast';
import { Spinner } from '@/components/Spinner';
import { Pagination } from '@/components/Pagination';
import { Container } from '@/components/ui/Container';
import { Card } from '@/components/ui/Card';
import { type ScheduleRunRow, fmtDate } from '@/lib/scheduleRun';
import { RunFilterBar } from '@/components/admin/RunFilterBar';
import {
  type RequestStatus as Status,
  type Overview,
  STATUS_CLS,
  INTL_LOCALE,
  useRunLabel,
  useIsMobile,
  filtersFromQuery,
} from '@/components/admin/adminUi';

interface BookingRequest {
  id: string;
  direction: 'TO_NORWAY' | 'TO_UKRAINE';
  passengers: number;
  fromCity: string;
  toCity: string;
  phone: string;
  comment: string | null;
  status: Status;
  createdAt: string;
  scheduleRun: { month: string; number: number; passengersDate: string; returnDate: string };
  contactName: string | null;
  // Only on requests sent before booking went account-free.
  user: { firstName: string; lastName: string; email: string } | null;
}

const STATUS_LABEL: Record<Status, string> = {
  NEW: 'statusNew',
  CONFIRMED: 'statusConfirmed',
  CANCELLED: 'statusCancelled',
};

const PAGE_SIZE = 20;

export default function AdminBookingRequestsPage() {
  const t = useTranslations('admin');
  const tb = useTranslations('bookRequest');
  const tc = useTranslations('common');
  const toast = useToast();
  const { locale } = useParams<{ locale: string }>();
  const runLabel = useRunLabel();
  const isMobile = useIsMobile();
  const searchParams = useSearchParams();
  const query = searchParams?.toString() ?? '';
  const [requests, setRequests] = useState<BookingRequest[] | null>(null);
  const [runs, setRuns] = useState<ScheduleRunRow[]>([]);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [runId, setRunId] = useState(() => filtersFromQuery(searchParams).runId);
  const [status, setStatus] = useState<'' | Status>(() => filtersFromQuery(searchParams).status);
  const [search, setSearch] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);

  // The run summary line comes from the overview; reloaded after every change below.
  const reloadOverview = () =>
    api.get('/admin/overview').then((res) => setOverview(res.data.data)).catch(() => {});

  useEffect(() => {
    api.get('/schedule-runs').then((res) => setRuns(res.data.data)).catch(() => {});
    reloadOverview();
  }, []);

  // Follow the URL when it changes on the same page (e.g. the tab link drops ?run=).
  useEffect(() => {
    const f = filtersFromQuery(searchParams);
    setRunId(f.runId);
    setStatus(f.status);
    setPage(1);
  }, [query]);

  // Requests grow without bound, so paginate and filter server-side.
  useEffect(() => {
    // Drop a response that arrives after the filters changed again.
    let stale = false;
    api.get('/admin/booking-requests', {
      params: { page, limit: PAGE_SIZE, runId: runId || undefined, status: status || undefined, q: search || undefined },
    })
      .then((res) => {
        if (stale) return;
        setRequests(res.data.data);
        setTotal(res.data.meta.total);
      })
      .catch(() => toast('Failed to load booking requests', 'error'));
    return () => {
      stale = true;
    };
  }, [page, runId, status, search]);

  async function changeStatus(id: string, next: Status) {
    setSavingId(id);
    try {
      await api.patch(`/admin/booking-requests/${id}/status`, { status: next });
      setRequests((prev) => prev?.map((r) => (r.id === id ? { ...r, status: next } : r)) ?? prev);
      toast('Status updated', 'success');
      reloadOverview();
    } catch {
      toast('Failed to update status', 'error');
    } finally {
      setSavingId(null);
    }
  }

  async function remove(id: string) {
    if (!confirm(t('confirmDeleteRequest'))) return;
    setSavingId(id);
    try {
      await api.delete(`/admin/booking-requests/${id}`);
      setRequests((prev) => prev?.filter((r) => r.id !== id) ?? prev);
      setTotal((n) => n - 1);
      toast('Deleted', 'success');
      reloadOverview();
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

  const intlLocale = INTL_LOCALE[locale] ?? 'en-GB';
  const fmtCreated = (iso: string) => new Date(iso).toLocaleString(intlLocale, { dateStyle: 'short', timeStyle: 'short' });
  const summary = runId ? overview?.runs.find((o) => o.run.id === runId)?.passengers : undefined;

  const name = (r: BookingRequest) => r.contactName ?? (r.user ? `${r.user.firstName} ${r.user.lastName}` : '—');
  const direction = (r: BookingRequest) => {
    const departure = r.direction === 'TO_NORWAY' ? r.scheduleRun.passengersDate : r.scheduleRun.returnDate;
    return (
      <>
        {tb(r.direction === 'TO_NORWAY' ? 'toNorway' : 'toUkraine')}
        <br />
        <span className="font-mono text-xs tabular text-slate-500">{fmtDate(departure.slice(0, 10))}</span>
      </>
    );
  };
  const statusSelect = (r: BookingRequest) => (
    <select
      aria-label={t('status')}
      value={r.status}
      disabled={savingId === r.id}
      onChange={(e) => changeStatus(r.id, e.target.value as Status)}
      className={`rounded-lg border px-2.5 py-1.5 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-brand-500/30 disabled:opacity-50 ${STATUS_CLS[r.status]}`}
    >
      {(Object.keys(STATUS_LABEL) as Status[]).map((s) => (
        <option key={s} value={s}>
          {t(STATUS_LABEL[s])}
        </option>
      ))}
    </select>
  );
  const deleteBtn = (r: BookingRequest) => (
    <button
      type="button"
      onClick={() => remove(r.id)}
      disabled={savingId === r.id}
      aria-label={t('deleteRequest')}
      title={t('deleteRequest')}
      className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 disabled:opacity-50"
    >
      <Trash2 className="h-4 w-4" aria-hidden="true" />
    </button>
  );

  return (
    <Container className="max-w-7xl py-8">
      <h1 className="mb-5 font-display text-2xl text-ink sm:text-3xl">{t('bookingRequests')}</h1>

      <RunFilterBar
        runs={runs}
        runId={runId}
        status={status}
        statusLabels={STATUS_LABEL}
        onRun={(id) => {
          setRunId(id);
          setPage(1);
        }}
        onStatus={(s) => {
          setStatus(s);
          setPage(1);
        }}
        onSearch={(q) => {
          setSearch(q);
          setPage(1);
        }}
      />

      {summary && (
        <p className="mb-4 text-sm text-slate-600">
          {t('runSummaryPassengers', { new: summary.NEW, confirmed: summary.CONFIRMED, cancelled: summary.CANCELLED })}
          {' · '}
          {t('toNorwayN', { n: summary.TO_NORWAY })} · {t('toUkraineN', { n: summary.TO_UKRAINE })}
        </p>
      )}

      {isMobile ? (
        <div className="space-y-3">
          {requests.length === 0 ? (
            <Card className="p-6 text-center text-sm text-slate-500">{tc('noData')}</Card>
          ) : (
            requests.map((r) => (
              <Card key={r.id} className="p-4 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-medium text-ink">{name(r)}</p>
                    {r.phone && (
                      <a href={`tel:${r.phone}`} className="font-mono text-xs tabular text-brand-700">
                        {r.phone}
                      </a>
                    )}
                    {r.user && <p className="text-xs text-slate-500">{r.user.email}</p>}
                  </div>
                  {/* Archived (anonymized) requests have no phone left to call. */}
                  {r.phone && (
                    <a
                      href={`tel:${r.phone}`}
                      aria-label={`${t('callCustomer')} ${name(r)}`}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-600 text-white"
                    >
                      <Phone className="h-4 w-4" aria-hidden="true" />
                    </a>
                  )}
                </div>
                <p className="mt-3 text-slate-700">{direction(r)}</p>
                <p className="mt-2 break-words text-slate-700">
                  {r.fromCity} → {r.toCity} · <span className="font-mono tabular">{t('passengers')}: {r.passengers}</span>
                </p>
                {r.comment && <p className="mt-1 whitespace-pre-line break-words text-slate-500">{r.comment}</p>}
                <p className="mt-2 text-xs text-slate-400">
                  {runLabel(r.scheduleRun)} · {fmtCreated(r.createdAt)}
                </p>
                <div className="mt-3 flex items-center gap-2 border-t border-slate-100 pt-3">
                  {statusSelect(r)}
                  <span className="ml-auto">{deleteBtn(r)}</span>
                </div>
              </Card>
            ))
          )}
          <Pagination total={total} page={page} pageSize={PAGE_SIZE} onChange={setPage} />
        </div>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50">
                <tr>
                  {[t('date'), t('run'), t('direction'), t('passengers'), t('route'), t('customer'), t('comment'), t('status'), ''].map((h, i) => (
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
                  requests.map((r) => (
                    <tr key={r.id} className="border-t border-slate-100 align-top">
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs tabular text-slate-500">{fmtCreated(r.createdAt)}</td>
                      <td className="px-4 py-3">
                        <span className="block min-w-[120px]">{runLabel(r.scheduleRun)}</span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">{direction(r)}</td>
                      <td className="px-4 py-3 font-mono tabular">{r.passengers}</td>
                      <td className="px-4 py-3">
                        <span className="block max-w-[180px] truncate" title={`${r.fromCity} → ${r.toCity}`}>
                          {r.fromCity} → {r.toCity}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {name(r)}
                        {r.phone && (
                          <>
                            <br />
                            <a href={`tel:${r.phone}`} className="font-mono text-xs tabular text-brand-700 hover:underline">
                              {r.phone}
                            </a>
                          </>
                        )}
                        {r.user && (
                          <>
                            <br />
                            <span className="text-xs text-slate-500">{r.user.email}</span>
                          </>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        <span className="block max-w-[220px] whitespace-pre-line break-words">{r.comment ?? '—'}</span>
                      </td>
                      <td className="px-4 py-3">{statusSelect(r)}</td>
                      <td className="px-4 py-3">{deleteBtn(r)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <Pagination total={total} page={page} pageSize={PAGE_SIZE} onChange={setPage} />
        </Card>
      )}
    </Container>
  );
}
