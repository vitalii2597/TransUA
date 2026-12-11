'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Plus, Pencil, Trash2, Eye, EyeOff } from 'lucide-react';
import api from '@/lib/api';
import { useToast } from '@/components/Toast';
import { Spinner } from '@/components/Spinner';
import { Container } from '@/components/ui/Container';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input, Field } from '@/components/ui/Input';
import { RouteLine } from '@/components/RouteLine';
import { Flag } from '@/components/Flags';

// Routes shown in the "Regular routes" list on the public home page.
interface RouteRow {
  id: string;
  originCountry: string;
  destinationCountry: string;
  originCity: string;
  destinationCity: string;
  durationHours: number;
  active: boolean;
}

type RouteForm = Omit<RouteRow, 'id' | 'active' | 'durationHours'> & { durationHours: string };

const COUNTRIES = ['UA', 'PL', 'SE', 'NO'] as const;
// Older rows (created before the country list was enforced) may hold anything: no flag for those.
const isCountry = (c: string): c is (typeof COUNTRIES)[number] => (COUNTRIES as readonly string[]).includes(c);
const EMPTY: RouteForm = { originCountry: 'UA', destinationCountry: 'NO', originCity: '', destinationCity: '', durationHours: '' };

const selectCls =
  'h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-ink ' +
  'focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30';

function RouteFormFields({
  form,
  onChange,
  idPrefix,
}: {
  form: RouteForm;
  onChange: (f: RouteForm) => void;
  idPrefix: string;
}) {
  const t = useTranslations('admin');
  const country = (key: 'originCountry' | 'destinationCountry', label: string) => (
    <Field label={label} htmlFor={`${idPrefix}-${key}`}>
      <select
        id={`${idPrefix}-${key}`}
        className={selectCls}
        value={form[key]}
        onChange={(e) => onChange({ ...form, [key]: e.target.value })}
      >
        {COUNTRIES.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
    </Field>
  );
  return (
    <div className="grid grid-cols-2 gap-4 md:grid-cols-[1fr_2fr_1fr_2fr_1fr]">
      {country('originCountry', t('routeOriginCountry'))}
      <Field label={t('from')} htmlFor={`${idPrefix}-originCity`}>
        <Input
          id={`${idPrefix}-originCity`}
          value={form.originCity}
          maxLength={60}
          placeholder={t('routeCityPlaceholderFrom')}
          onChange={(e) => onChange({ ...form, originCity: e.target.value })}
          required
        />
      </Field>
      {country('destinationCountry', t('routeDestinationCountry'))}
      <Field label={t('to')} htmlFor={`${idPrefix}-destinationCity`}>
        <Input
          id={`${idPrefix}-destinationCity`}
          value={form.destinationCity}
          maxLength={60}
          placeholder={t('routeCityPlaceholderTo')}
          onChange={(e) => onChange({ ...form, destinationCity: e.target.value })}
          required
        />
      </Field>
      <Field label={t('routeHours')} htmlFor={`${idPrefix}-durationHours`}>
        <Input
          id={`${idPrefix}-durationHours`}
          type="number"
          min={1}
          max={200}
          value={form.durationHours}
          onChange={(e) => onChange({ ...form, durationHours: e.target.value })}
          required
        />
      </Field>
    </div>
  );
}

const toPayload = (f: RouteForm) => ({
  originCountry: f.originCountry,
  destinationCountry: f.destinationCountry,
  originCity: f.originCity.trim(),
  destinationCity: f.destinationCity.trim(),
  durationHours: Number(f.durationHours),
});

export default function AdminRoutesPage() {
  const t = useTranslations('admin');
  const toast = useToast();
  const [routes, setRoutes] = useState<RouteRow[] | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<RouteForm>(EMPTY);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<RouteForm>(EMPTY);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    api
      .get('/admin/routes')
      .then((res) => setRoutes(res.data.data))
      .catch(() => {
        setRoutes([]);
        toast(t('routesLoadFailed'), 'error');
      });
  }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusyId('new');
    try {
      const res = await api.post('/admin/routes', toPayload(form));
      setRoutes((prev) => [res.data.data, ...(prev ?? [])]);
      setForm(EMPTY);
      setShowForm(false);
      toast(t('routeSaved'), 'success');
    } catch {
      toast(t('routeSaveFailed'), 'error');
    } finally {
      setBusyId(null);
    }
  }

  async function patch(id: string, body: Record<string, unknown>) {
    setBusyId(id);
    try {
      const res = await api.patch(`/admin/routes/${id}`, body);
      setRoutes((prev) => prev?.map((r) => (r.id === id ? res.data.data : r)) ?? prev);
      setEditingId((cur) => (cur === id ? null : cur));
      toast(t('routeSaved'), 'success');
    } catch {
      toast(t('routeSaveFailed'), 'error');
    } finally {
      setBusyId(null);
    }
  }

  async function remove(id: string) {
    if (!confirm(t('confirmDeleteRoute'))) return;
    setBusyId(id);
    try {
      await api.delete(`/admin/routes/${id}`);
      setRoutes((prev) => prev?.filter((r) => r.id !== id) ?? prev);
    } catch {
      toast(t('routeSaveFailed'), 'error');
    } finally {
      setBusyId(null);
    }
  }

  if (routes === null)
    return (
      <div className="flex justify-center py-20">
        <Spinner />
      </div>
    );

  const iconBtn = 'rounded-md p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-50';

  return (
    <Container className="max-w-5xl py-10">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl text-ink">{t('routes')}</h1>
        <Button onClick={() => setShowForm(!showForm)}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          {t('addRoute')}
        </Button>
      </div>
      <p className="mb-6 max-w-2xl text-sm text-slate-500">{t('routesHint')}</p>

      {showForm && (
        <Card className="mb-6 p-5">
          <form onSubmit={create}>
            <RouteFormFields form={form} onChange={setForm} idPrefix="new" />
            <div className="mt-4">
              <Button type="submit" disabled={busyId === 'new'}>
                {t('save')}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {routes.length === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-500">{t('routesEmpty')}</Card>
      ) : (
        <ul className="space-y-3">
          {routes.map((r) => (
            <li key={r.id}>
              <Card className={`p-4 sm:p-5 ${r.active ? '' : 'bg-slate-50'}`}>
                {editingId === r.id ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      patch(r.id, toPayload(editForm));
                    }}
                  >
                    <RouteFormFields form={editForm} onChange={setEditForm} idPrefix={`edit-${r.id}`} />
                    <div className="mt-4 flex gap-2">
                      <Button type="submit" disabled={busyId === r.id}>
                        {t('save')}
                      </Button>
                      <Button type="button" variant="ghost" onClick={() => setEditingId(null)}>
                        {t('cancelEdit')}
                      </Button>
                    </div>
                  </form>
                ) : (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <span className="flex shrink-0 items-center gap-1">
                      {[r.originCountry, r.destinationCountry].map((c, i) =>
                        isCountry(c) ? (
                          <Flag key={i} code={c.toLowerCase() as 'ua' | 'pl' | 'se' | 'no'} />
                        ) : (
                          <span key={i} className="font-mono text-xs text-slate-500">{c}</span>
                        ),
                      )}
                    </span>
                    <RouteLine
                      from={r.originCity}
                      to={r.destinationCity}
                      middle={t('routeHoursShort', { hours: r.durationHours })}
                      className={`min-w-[220px] flex-1 ${r.active ? '' : 'opacity-60'}`}
                    />
                    {!r.active && <Badge>{t('routeHidden')}</Badge>}
                    <div className="flex gap-1">
                      <button
                        type="button"
                        aria-label={r.active ? t('routeHide') : t('routeShow')}
                        title={r.active ? t('routeHide') : t('routeShow')}
                        disabled={busyId === r.id}
                        onClick={() => patch(r.id, { active: !r.active })}
                        className={iconBtn}
                      >
                        {r.active ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                      </button>
                      <button
                        type="button"
                        aria-label={t('edit')}
                        title={t('edit')}
                        onClick={() => {
                          setEditingId(r.id);
                          setEditForm({
                            originCountry: r.originCountry,
                            destinationCountry: r.destinationCountry,
                            originCity: r.originCity,
                            destinationCity: r.destinationCity,
                            durationHours: String(r.durationHours),
                          });
                        }}
                        className={iconBtn}
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label={t('delete')}
                        title={t('delete')}
                        disabled={busyId === r.id}
                        onClick={() => remove(r.id)}
                        className="rounded-md p-2 text-red-600 hover:bg-red-50 disabled:opacity-50"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}
    </Container>
  );
}
