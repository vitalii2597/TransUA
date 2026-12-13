import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { TripsModule } from './trips/trips.module';
import { BookingsModule } from './bookings/bookings.module';
import { RoutesModule } from './routes/routes.module';
import { ParcelsModule } from './parcels/parcels.module';
import { VehiclesModule } from './vehicles/vehicles.module';
import { AdminModule } from './admin/admin.module';
import { DriverModule } from './driver/driver.module';
import { ScheduleRunsModule } from './schedule-runs/schedule-runs.module';
import { BookingRequestsModule } from './booking-requests/booking-requests.module';
import { ParcelRequestsModule } from './parcel-requests/parcel-requests.module';
import { NotifyModule } from './notify/notify.module';
import { RetentionModule } from './retention/retention.module';
import { SettingsModule } from './settings/settings.module';
import { ParcelRequestsController } from './parcel-requests/parcel-requests.controller';
import { BookingRequestsController } from './booking-requests/booking-requests.controller';

const throttleDisabled = () => process.env.THROTTLE_DISABLED === 'true';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ThrottlerModule.forRoot({
      throttlers: [
        { name: 'default', ttl: 60000, limit: 200 },
        // Per-IP daily cap for the public request forms (parcel and booking requests) only. Opt-in by controller: the
        // in-memory store keeps a timer per hit for the whole ttl, so a 24h window on every
        // route would be costly. A named skipIf replaces the common one, so repeat that check.
        {
          name: 'daily',
          ttl: 86_400_000,
          limit: 20,
          skipIf: (ctx) =>
            throttleDisabled() ||
            (ctx.getClass() !== ParcelRequestsController && ctx.getClass() !== BookingRequestsController),
        },
      ],
      // Local-only escape hatch: the e2e suite registers/logs in far more than 5×/min.
      skipIf: throttleDisabled,
    }),
    PrismaModule,
    NotifyModule,
    AuthModule,
    UsersModule,
    TripsModule,
    BookingsModule,
    RoutesModule,
    ParcelsModule,
    VehiclesModule,
    AdminModule,
    DriverModule,
    ScheduleRunsModule,
    BookingRequestsModule,
    ParcelRequestsModule,
    RetentionModule,
    SettingsModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
