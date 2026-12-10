import type { Metadata } from 'next';

// Per-run request form: not a landing page, keep it out of search results and
// have no canonical/hreflang of its own.
export const metadata: Metadata = { alternates: null, robots: { index: false, follow: true } };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
