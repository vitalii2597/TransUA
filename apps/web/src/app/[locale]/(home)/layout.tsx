import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/seo';

// Home-only canonical/hreflang: kept out of the [locale] layout so inner pages don't inherit them.
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return pageMetadata(locale, 'home', '');
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
