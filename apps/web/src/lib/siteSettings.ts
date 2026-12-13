// Contacts and company details are edited by admins at /admin/settings (GET /settings) instead of
// being hardcoded. Empty fields fall back to these placeholders, so the site still renders while
// nothing is filled in or the API is down.
export interface SiteSettings {
  mainPhone: string | null;
  viberPhone: string | null;
  whatsappPhone: string | null;
  telegram: string | null;
  extraContacts: string | null;
  parcelDropoff: string | null;
  companyName: string | null;
  orgNumber: string | null;
  companyAddress: string | null;
  privacyEmail: string | null;
  supportEmail: string | null;
}

export const EMPTY_SETTINGS: SiteSettings = {
  mainPhone: null,
  viberPhone: null,
  whatsappPhone: null,
  telegram: null,
  extraContacts: null,
  parcelDropoff: null,
  companyName: null,
  orgNumber: null,
  companyAddress: null,
  privacyEmail: null,
  supportEmail: null,
};

const PLACEHOLDER = {
  phoneDisplay: '+XX XXX XXX XXX',
  phone: '+XXXXXXXXXXX',
  telegram: 'REPLACE_ME',
  company: 'TransUA',
  city: 'Oslo, Norway',
  privacyEmail: 'privacy@transua.no',
  supportEmail: 'support@transua.no',
};

// Group digits only for formats we know (UA "+380 50 123 45 67", NO 8 digits "+47 123 45 678",
// SE/PL/DK "+46 123 456 789"); anything else is shown exactly as stored.
function displayPhone(p: string): string {
  const ua = p.match(/^\+380(\d{2})(\d{3})(\d{2})(\d{2})$/);
  if (ua) return `+380 ${ua[1]} ${ua[2]} ${ua[3]} ${ua[4]}`;
  const no = p.match(/^\+47(\d{3})(\d{2})(\d{3})$/);
  if (no) return `+47 ${no[1]} ${no[2]} ${no[3]}`;
  const other = p.match(/^(\+4[5-8])(\d+)$/);
  if (other) return `${other[1]} ${other[2].replace(/(\d{3})(?=\d)/g, '$1 ')}`;
  return p;
}

/** Ready-to-use links and labels for the contact buttons, with placeholders for empty fields. */
export function contactLinks(s: SiteSettings) {
  const phone = s.mainPhone ?? PLACEHOLDER.phone;
  const viber = s.viberPhone ?? s.mainPhone ?? PLACEHOLDER.phone;
  const whatsapp = s.whatsappPhone ?? s.viberPhone ?? s.mainPhone;
  return {
    phoneDisplay: s.mainPhone ? displayPhone(s.mainPhone) : PLACEHOLDER.phoneDisplay,
    phoneHref: `tel:${phone}`,
    viberHref: `viber://chat?number=${encodeURIComponent(viber)}`,
    telegramHref: `https://t.me/${encodeURIComponent(s.telegram ?? PLACEHOLDER.telegram)}`,
    whatsappHref: whatsapp ? `https://wa.me/${whatsapp.replace(/^\+/, '')}` : null,
    extraContacts: s.extraContacts,
  };
}

/** Company details for the privacy policy and terms. */
export function legalDetails(s: SiteSettings) {
  const company = s.companyName ?? PLACEHOLDER.company;
  return {
    company: s.orgNumber ? `${company} (org.nr ${s.orgNumber})` : company,
    city: s.companyAddress ?? PLACEHOLDER.city,
    privacyEmail: s.privacyEmail ?? PLACEHOLDER.privacyEmail,
    supportEmail: s.supportEmail ?? PLACEHOLDER.supportEmail,
  };
}

const API_URL = process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

/** Server side only: reads the settings, cached for 30 s; placeholders if the API can't be reached. */
export async function fetchSiteSettings(): Promise<SiteSettings> {
  try {
    const res = await fetch(`${API_URL}/settings`, { next: { revalidate: 30 }, signal: AbortSignal.timeout(2000) });
    if (!res.ok) return EMPTY_SETTINGS;
    const body = (await res.json()) as { data?: Partial<SiteSettings> };
    const out = { ...EMPTY_SETTINGS };
    for (const k of Object.keys(EMPTY_SETTINGS) as (keyof SiteSettings)[]) {
      const v = body.data?.[k];
      out[k] = typeof v === 'string' && v.trim() !== '' ? v : null;
    }
    return out;
  } catch {
    return EMPTY_SETTINGS;
  }
}
