'use client';

import Link from 'next/link';
import { useParams, usePathname, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Bus, ExternalLink, LogOut } from 'lucide-react';
import { removeTokens } from '@/lib/auth';
import { Container } from '@/components/ui/Container';

// The admin's own compact header: the public navbar, footer and action bar are hidden on /admin.
export function AdminHeader() {
  const t = useTranslations('admin');
  const tn = useTranslations('nav');
  const tc = useTranslations('common');
  const { locale } = useParams<{ locale: string }>();
  const pathname = usePathname() ?? '';
  const router = useRouter();
  const base = `/${locale}/admin`;

  const tabs = [
    { path: '', label: t('tabOverview') },
    { path: '/parcel-requests', label: t('tabParcels') },
    { path: '/booking-requests', label: t('tabPassengers') },
    { path: '/schedule-runs', label: t('tabSchedule') },
    { path: '/routes', label: t('tabRoutes') },
    { path: '/settings', label: t('tabSettings') },
  ];
  const isActive = (path: string) =>
    path === '' ? pathname === base || pathname === `${base}/` : pathname.startsWith(`${base}${path}`);

  function logout() {
    if (!confirm(tc('confirmLogout'))) return;
    removeTokens();
    router.push(`/${locale}/login`);
  }

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white">
      <Container className="max-w-7xl">
        <div className="flex h-14 items-center justify-between gap-3">
          <Link href={base} className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-ink text-white">
              <Bus className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="font-display text-base text-ink">TransUA</span>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600">{t('badge')}</span>
          </Link>
          <div className="flex items-center gap-1">
            <Link
              href={`/${locale}`}
              className="flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm text-slate-600 hover:bg-slate-100 hover:text-ink"
            >
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">{t('toSite')}</span>
            </Link>
            <button
              type="button"
              onClick={logout}
              className="flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm text-slate-600 hover:bg-slate-100 hover:text-ink"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">{tn('logout')}</span>
            </button>
          </div>
        </div>
        {/* Tabs scroll sideways on narrow screens instead of wrapping */}
        <nav aria-label={t('title')} className="-mb-px flex gap-1 overflow-x-auto">
          {tabs.map((tab) => {
            const active = isActive(tab.path);
            return (
              <Link
                key={tab.path}
                href={`${base}${tab.path}`}
                aria-current={active ? 'page' : undefined}
                className={`whitespace-nowrap border-b-2 px-3 pb-2.5 pt-1 text-sm font-medium transition-colors ${
                  active ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-ink'
                }`}
              >
                {tab.label}
              </Link>
            );
          })}
        </nav>
      </Container>
    </header>
  );
}
