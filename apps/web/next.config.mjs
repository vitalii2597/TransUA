import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n.ts');

const isDev = process.env.NODE_ENV !== 'production';
const apiOrigin = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api').origin;
  } catch {
    return '';
  }
})();

// Inline scripts stay allowed (Next's bootstrap and the JSON-LD block need them without a
// nonce setup), but no third-party script, frame or connect target can load.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self' ${apiOrigin}${isDev ? ' ws: http://localhost:*' : ''}`.trim(),
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  // No page uses next/image. Turning the optimizer off removes the /_next/image endpoint,
  // which has critical advisories (sharp/libheif) with no fix on Next 14.
  images: { unoptimized: true },
  // Don't advertise the framework in an X-Powered-By header.
  poweredByHeader: false,
  // Old seat-map booking and priced parcel order pages were removed (2026-12-13): the corridor
  // works through requests confirmed by phone. Old links land on the pages that replaced them.
  async redirects() {
    const locale = ':locale(uk|no|sv|pl)';
    return [
      { source: `/${locale}/parcels`, destination: '/:locale/parcels/request', permanent: false },
      { source: `/${locale}/trips/:id`, destination: '/:locale/trips', permanent: false },
      { source: `/${locale}/bookings`, destination: '/:locale/dashboard', permanent: false },
    ];
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default withNextIntl(nextConfig);
