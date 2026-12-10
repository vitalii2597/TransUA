import type { Metadata } from 'next';

// Seat-picker booking steps: not a landing page, keep it out of search results and
// drop the /trips canonical inherited from the parent layout.
export const metadata: Metadata = { alternates: null, robots: { index: false, follow: true } };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
