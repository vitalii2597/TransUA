'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useParams } from 'next/navigation';
import api from '@/lib/api';
import { useToast } from '@/components/Toast';
import { Spinner } from '@/components/Spinner';
import { Container } from '@/components/ui/Container';
import { Card } from '@/components/ui/Card';

interface Booking {
  id: string;
  seatNumber: number;
  passengerName: string;
  pickupAddress?: string;
  dropoffAddress?: string;
  luggageKg?: number;
  user: { firstName: string; lastName: string; phone: string };
  passengers: { fullName: string; phone?: string }[];
}

export default function DriverTripDetailPage() {
  const t = useTranslations('driver');
  const { id } = useParams<{ id: string }>();
  const toast = useToast();
  const [bookings, setBookings] = useState<Booking[] | null>(null);

  useEffect(() => {
    api.get(`/driver/trips/${id}/passengers`)
      .then((res) => setBookings(res.data.data))
      .catch(() => toast('Failed to load passengers', 'error'));
  }, [id]);

  if (!bookings)
    return (
      <div className="flex justify-center py-20">
        <Spinner />
      </div>
    );

  return (
    <Container className="max-w-3xl py-10">
      <h1 className="mb-6 font-display text-3xl font-semibold text-ink">{t('passengers')}</h1>

      {bookings.length === 0 ? (
        <p className="text-slate-500">No passengers yet.</p>
      ) : (
        <div className="space-y-3">
          {bookings.map((b) => (
            <Card key={b.id} className="p-5">
              <div className="flex items-start gap-4">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-600 font-mono text-sm font-bold tabular text-white">
                  {b.seatNumber}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-ink">{b.passengerName}</p>
                  <p className="font-mono text-sm tabular text-slate-500">{b.user.phone}</p>
                  {b.pickupAddress && <p className="mt-0.5 text-xs text-slate-500">↑ {b.pickupAddress}</p>}
                  {b.dropoffAddress && <p className="text-xs text-slate-500">↓ {b.dropoffAddress}</p>}
                  {b.luggageKg ? <p className="text-xs text-slate-500">Luggage: {b.luggageKg} kg</p> : null}
                  {b.passengers.length > 0 && (
                    <div className="mt-1 text-xs text-slate-500">
                      +{b.passengers.map((p) => p.fullName).join(', ')}
                    </div>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </Container>
  );
}
