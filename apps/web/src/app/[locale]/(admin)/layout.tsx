'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import api from '@/lib/api';
import { isAuthenticated } from '@/lib/auth';
import { AdminHeader } from '@/components/admin/AdminHeader';
import { Spinner } from '@/components/Spinner';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { locale } = useParams<{ locale: string }>();
  // Show the admin only once the role is confirmed, so a non-admin never sees it flash.
  const [allowed, setAllowed] = useState(false);

  useEffect(() => {
    if (!isAuthenticated()) { router.replace(`/${locale}/login`); return; }
    api.get('/users/me').then((res) => {
      if (res.data.data.role !== 'ADMIN') router.replace(`/${locale}`);
      else setAllowed(true);
    }).catch(() => router.replace(`/${locale}/login`));
  }, []);

  return (
    <div className="min-h-screen bg-slate-50">
      {allowed ? (
        <>
          <AdminHeader />
          {/* Request pages read ?run= / ?status= with useSearchParams, which needs a Suspense boundary */}
          <Suspense>{children}</Suspense>
        </>
      ) : (
        <div className="flex justify-center py-20">
          <Spinner />
        </div>
      )}
    </div>
  );
}
