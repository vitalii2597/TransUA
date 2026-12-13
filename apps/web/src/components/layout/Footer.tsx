'use client';

import Link from 'next/link';
import { useParams, usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { isAuthenticated } from '@/lib/auth';
import { useTranslations } from 'next-intl';
import { Bus, Phone, MessageCircle, Send } from 'lucide-react';
import { Container } from '@/components/ui/Container';
import { Flag } from '@/components/Flags';
import { useContact, useSiteSettings } from '@/components/SiteSettingsProvider';

const COUNTRIES = ['UA', 'PL', 'SE', 'NO'] as const;

export default function Footer() {
  const CONTACT = useContact();
  const settings = useSiteSettings();
  const t = useTranslations('nav');
  const tf = useTranslations('footer');
  const params = useParams<{ locale: string }>();
  const locale = params?.locale || 'uk';
  const pathname = usePathname();
  const year = new Date().getFullYear();
  // Same check as the Navbar, re-run on navigation so the account links follow login/logout.
  const [authed, setAuthed] = useState(false);
  useEffect(() => {
    setAuthed(isAuthenticated());
  }, [pathname]);
  // Country names come from the runtime's Intl locale data (server and browser) — no translation keys to maintain.
  const regionNames = new Intl.DisplayNames([{ uk: 'uk', no: 'nb', sv: 'sv', pl: 'pl' }[locale] ?? 'en'], {
    type: 'region',
  });

  if (pathname?.startsWith(`/${locale}/admin`)) return null;

  const linkCls = 'text-sm text-slate-300 transition-colors hover:text-white';

  const col = (title: string, links: { href: string; label: string }[]) => (
    <nav aria-label={title}>
      <h2 className="mb-3 text-sm font-semibold text-white">{title}</h2>
      <ul className="space-y-2.5">
        {links.map((l) => (
          <li key={l.href}>
            <Link href={l.href} className={linkCls}>
              {l.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );

  return (
    <footer className="border-t border-white/10 bg-night text-slate-300">
      <Container className="py-14">
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1.3fr]">
          <div>
            <Link href={`/${locale}`} className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-sun-400 text-night">
                <Bus className="h-[18px] w-[18px]" aria-hidden="true" />
              </span>
              <span className="font-display text-lg text-white">TransUA</span>
            </Link>
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-slate-400">{tf('tagline')}</p>
            <ul className="mt-5 flex flex-wrap gap-x-4 gap-y-2" aria-label={tf('countriesServe')}>
              {COUNTRIES.map((code) => (
                <li key={code} className="flex items-center gap-1.5 text-sm text-slate-300">
                  <Flag code={code.toLowerCase() as 'ua' | 'pl' | 'se' | 'no'} /> {regionNames.of(code)}
                </li>
              ))}
            </ul>
          </div>

          {col(tf('travel'), [
            { href: `/${locale}/trips`, label: t('trips') },
            { href: `/${locale}/parcels/request`, label: t('parcels') },
          ])}
          {col(
            tf('account'),
            authed
              ? [
                  { href: `/${locale}/dashboard`, label: t('dashboard') },
                  { href: `/${locale}/bookings`, label: t('bookings') },
                ]
              : [
                  { href: `/${locale}/login`, label: t('login') },
                  { href: `/${locale}/register`, label: t('register') },
                ],
          )}

          {/* contact channels — the primary conversion path for this audience */}
          <div>
            <h2 className="mb-3 text-sm font-semibold text-white">{tf('contactEyebrow')}</h2>
            <ul className="space-y-2.5">
              <li>
                <a href={CONTACT.phoneHref} className="flex items-center gap-2 text-sm font-semibold text-white hover:text-sun-300">
                  <Phone className="h-4 w-4" aria-hidden="true" /> <span className="font-mono tabular">{CONTACT.phoneDisplay}</span>
                </a>
              </li>
              <li>
                <a href={CONTACT.viberHref} className={`flex items-center gap-2 ${linkCls}`}>
                  <MessageCircle className="h-4 w-4" aria-hidden="true" /> {t('chatViber')}
                </a>
              </li>
              <li>
                <a href={CONTACT.telegramHref} target="_blank" rel="noopener noreferrer" className={`flex items-center gap-2 ${linkCls}`}>
                  <Send className="h-4 w-4" aria-hidden="true" /> {t('chatTelegram')}
                </a>
              </li>
              {CONTACT.whatsappHref && (
                <li>
                  <a href={CONTACT.whatsappHref} target="_blank" rel="noopener noreferrer" className={`flex items-center gap-2 ${linkCls}`}>
                    <MessageCircle className="h-4 w-4" aria-hidden="true" /> {t('chatWhatsapp')}
                  </a>
                </li>
              )}
            </ul>
            {/* Other numbers with names, as staff typed them in /admin/settings (plain text). */}
            {CONTACT.extraContacts && (
              <p className="mt-3 whitespace-pre-line font-mono text-xs tabular text-slate-300">{CONTACT.extraContacts}</p>
            )}
          </div>
        </div>

        {/* company details build trust: from /admin/settings, placeholders until they are filled in */}
        <div className="mt-12 flex flex-col gap-4 border-t border-white/10 pt-6 text-xs text-slate-400 lg:flex-row lg:items-center lg:justify-between">
          <p className="flex flex-col gap-1 sm:flex-row sm:flex-wrap sm:gap-x-5">
            <span>© {year} TransUA. {tf('rights')}</span>
            <span>{settings.companyName ?? tf('companyPlaceholder')}</span>
            <span>{settings.orgNumber ? tf('regNumber', { number: settings.orgNumber }) : tf('regNumberPlaceholder')}</span>
            <span>{settings.companyAddress ?? tf('addressPlaceholder')}</span>
          </p>
          <p className="flex gap-5">
            <Link href={`/${locale}/privacy`} className="transition-colors hover:text-white">{tf('privacy')}</Link>
            <Link href={`/${locale}/terms`} className="transition-colors hover:text-white">{tf('terms')}</Link>
          </p>
        </div>
      </Container>
    </footer>
  );
}
