'use client';

import Link from 'next/link';
import { useParams, usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Ticket, Package, Phone } from 'lucide-react';
import { useContact } from '@/components/SiteSettingsProvider';

// Pages a customer browses before deciding. Forms, auth, cabinet, admin and driver
// pages keep the bottom edge free for their own submit buttons.
const SHOW_ON = ['', '/trips', '/parcels'];

/** Thumb-reach actions pinned to the bottom of the screen on phones. */
export default function MobileActionBar() {
  const CONTACT = useContact();
  const t = useTranslations('nav');
  const params = useParams<{ locale: string }>();
  const locale = params?.locale || 'uk';
  const pathname = usePathname() ?? '';
  const rest = pathname.replace(/^\/(uk|no|sv|pl)(?=\/|$)/, '').replace(/\/$/, '');
  if (!SHOW_ON.includes(rest)) return null;

  const item =
    'flex flex-1 flex-col items-center justify-center gap-0.5 rounded-lg py-1.5 text-xs font-medium ' +
    'transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40';

  return (
    <>
      {/* Spacer so the fixed bar never covers the end of the footer */}
      <div aria-hidden="true" className="h-16 md:hidden" />
      <nav
        aria-label={t('quickActions')}
        className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md md:hidden"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="flex gap-1.5 px-3 py-2">
          <Link href={`/${locale}/trips`} className={`${item} bg-brand-600 text-white active:bg-brand-700`}>
            <Ticket className="h-5 w-5" aria-hidden="true" />
            {t('barSeat')}
          </Link>
          <Link
            href={`/${locale}/parcels/request`}
            className={`${item} border border-slate-200 text-ink active:bg-slate-100`}
          >
            <Package className="h-5 w-5" aria-hidden="true" />
            {t('barParcel')}
          </Link>
          <a href={CONTACT.phoneHref} className={`${item} border border-slate-200 text-ink active:bg-slate-100`}>
            <Phone className="h-5 w-5" aria-hidden="true" />
            {t('barCall')}
          </a>
        </div>
      </nav>
    </>
  );
}
