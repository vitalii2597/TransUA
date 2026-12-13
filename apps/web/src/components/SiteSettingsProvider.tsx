'use client';

import { createContext, useContext } from 'react';
import { EMPTY_SETTINGS, contactLinks, type SiteSettings } from '@/lib/siteSettings';

const Ctx = createContext<SiteSettings>(EMPTY_SETTINGS);

/** Hands the settings the [locale] layout fetched on the server to client components. */
export function SiteSettingsProvider({ value, children }: { value: SiteSettings; children: React.ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useSiteSettings = () => useContext(Ctx);

/** Phone / Viber / Telegram / WhatsApp links from the admin-edited settings (placeholders if empty). */
export const useContact = () => contactLinks(useContext(Ctx));
