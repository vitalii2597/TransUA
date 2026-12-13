import { Injectable, NotFoundException, ConflictException, BadRequestException } from '@nestjs/common';
import { Prisma, TripStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateTripDto } from './dto/create-trip.dto';
import { PatchRoleDto } from './dto/patch-role.dto';
import { CreateScheduleRunDto } from './dto/create-schedule-run.dto';
import { UpdateScheduleRunDto } from './dto/update-schedule-run.dto';
import { PatchParcelRequestDto } from './dto/patch-parcel-request.dto';
import { CreateAdminRouteDto, UpdateAdminRouteDto } from './dto/route.dto';

const DAY_MS = 86400000;
function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

// Query-string paging → safe integers. Infinity/1e20 would otherwise reach Prisma as `skip` and 500.
function clampPaging(page: number, limit: number) {
  return {
    page: Number.isFinite(page) ? Math.min(10_000, Math.max(1, Math.floor(page))) : 1,
    limit: Number.isFinite(limit) ? Math.min(100, Math.max(1, Math.floor(limit))) : 20,
  };
}

// Staff search over requests, also used to answer GDPR access/erasure requests ("what do you hold on
// +47 ..."). A query that is only a phone number (spaces, dashes, brackets and a leading 00 or + allowed)
// matches stored phones, which are kept normalised; anything else is split into words that must each
// match the name or a phone.
function requestSearch(q?: string): { phone: string | null; words: string[] } | null {
  const trimmed = q?.trim();
  if (!trimmed) return null;
  const compact = trimmed.replace(/[\s\-().]/g, '').replace(/^00/, '+');
  if (/^\+?[0-9]{3,15}$/.test(compact)) return { phone: compact.replace(/^\+/, ''), words: [] };
  const words = trimmed.split(/\s+/).filter(Boolean).slice(0, 5);
  return words.length ? { phone: null, words } : null;
}

// The retention job anonymizes a run's requests a set time after its returnDate, so a typo'd year
// there (2025 for 2026) would wipe the contacts of open requests. Only the core order is enforced; overrides stay free.
function assertReturnAfterParcels(parcelsDate: Date, returnDate: Date) {
  if (returnDate.getTime() < parcelsDate.getTime()) {
    throw new BadRequestException({ code: 'RUN_DATES_ORDER', message: 'The return date cannot be before the parcels date' });
  }
}

// Anonymized requests are an archive record: reopening one would leave a NEW request nobody can call.
function archivedRequest() {
  return new ConflictException({ code: 'REQUEST_ARCHIVED', message: 'This request is archived (contact details removed) and cannot be changed' });
}

// @@unique([month, number]) violation → 409 the admin UI can explain, instead of a generic 500.
function rethrowDuplicateRun(err: unknown): never {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
    throw new ConflictException({ code: 'SCHEDULE_RUN_EXISTS', message: 'A run with this month and number already exists' });
  }
  throw err;
}

@Injectable()
export class AdminService {
  constructor(private prisma: PrismaService) {}

  async getStats() {
    const [users, trips, bookings, parcels, revenue] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.trip.count(),
      this.prisma.booking.count({ where: { status: 'CONFIRMED' } }),
      this.prisma.parcelOrder.count(),
      this.prisma.payment.aggregate({ _sum: { amount: true }, where: { status: 'COMPLETED' } }),
    ]);
    return {
      data: { users, trips, bookings, parcels, revenueUah: revenue._sum.amount ?? 0 },
      error: null,
    };
  }

  async getUsers(page = 1, limit = 20, q?: string) {
    ({ page, limit } = clampPaging(page, limit));
    const skip = (page - 1) * limit;
    // Every word must match some field, so "Vitalii Mayuk" finds first + last name.
    const words = q?.trim().split(/\s+/).filter(Boolean).slice(0, 5) ?? []; // cap: each word adds 4 ILIKEs
    const where: Prisma.UserWhereInput = {
      AND: words.map((w) => ({
        OR: [
          { email: { contains: w, mode: 'insensitive' as const } },
          { firstName: { contains: w, mode: 'insensitive' as const } },
          { lastName: { contains: w, mode: 'insensitive' as const } },
          { phone: { contains: w } },
        ],
      })),
    };
    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        skip,
        take: limit,
        select: { id: true, firstName: true, lastName: true, email: true, phone: true, role: true, preferredLang: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.user.count({ where }),
    ]);
    return { data: users, meta: { page, limit, total }, error: null };
  }

  async patchUserRole(userId: string, dto: PatchRoleDto) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found' });
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { role: dto.role },
      select: { id: true, firstName: true, lastName: true, email: true, role: true },
    });
    return { data: updated, error: null };
  }

  async getTrips(page = 1, limit = 20) {
    ({ page, limit } = clampPaging(page, limit));
    const skip = (page - 1) * limit;
    const [trips, total] = await Promise.all([
      this.prisma.trip.findMany({
        skip,
        take: limit,
        include: {
          driver: { select: { id: true, firstName: true, lastName: true } },
          vehicle: { select: { id: true, plateNumber: true, model: true } },
          _count: { select: { bookings: { where: { status: 'CONFIRMED' } } } },
        },
        orderBy: { departureAt: 'desc' },
      }),
      this.prisma.trip.count(),
    ]);
    return { data: trips, meta: { page, limit, total }, error: null };
  }

  async createTrip(dto: CreateTripDto) {
    const trip = await this.prisma.trip.create({ data: dto });
    return { data: trip, error: null };
  }

  async patchTripStatus(tripId: string, status: TripStatus) {
    const trip = await this.prisma.trip.findUnique({ where: { id: tripId } });
    if (!trip) throw new NotFoundException({ code: 'TRIP_NOT_FOUND', message: 'Trip not found' });
    const updated = await this.prisma.trip.update({ where: { id: tripId }, data: { status } });
    return { data: updated, error: null };
  }

  async getParcels(page = 1, limit = 20) {
    ({ page, limit } = clampPaging(page, limit));
    const skip = (page - 1) * limit;
    const [parcels, total] = await Promise.all([
      this.prisma.parcelOrder.findMany({
        skip,
        take: limit,
        include: {
          sender: { select: { id: true, firstName: true, lastName: true, phone: true } },
          statusLogs: { orderBy: { loggedAt: 'desc' }, take: 1 },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.parcelOrder.count(),
    ]);
    return { data: parcels, meta: { page, limit, total }, error: null };
  }

  async getScheduleRuns(page = 1, limit = 20) {
    // The admin page loads up to 1000 runs and paginates client-side, so allow more than clampPaging's 100.
    ({ page } = clampPaging(page, limit));
    limit = Number.isFinite(limit) ? Math.min(1000, Math.max(1, Math.floor(limit))) : 20;
    const skip = (page - 1) * limit;
    const [runs, total] = await Promise.all([
      this.prisma.scheduleRun.findMany({
        skip,
        take: limit,
        orderBy: { parcelsDate: 'desc' },
      }),
      this.prisma.scheduleRun.count(),
    ]);
    return { data: runs, meta: { page, limit, total }, error: null };
  }

  async createScheduleRun(dto: CreateScheduleRunDto) {
    const parcelsDate = new Date(dto.parcelsDate);
    const parcelsCutoff = dto.parcelsCutoff ? new Date(dto.parcelsCutoff) : addDays(parcelsDate, -1);
    const passengersDate = dto.passengersDate ? new Date(dto.passengersDate) : addDays(parcelsDate, 2);
    const destinationStart = dto.destinationStart ? new Date(dto.destinationStart) : addDays(passengersDate, 2);
    const destinationEnd = dto.destinationEnd ? new Date(dto.destinationEnd) : addDays(destinationStart, 3);
    const returnDate = dto.returnDate ? new Date(dto.returnDate) : destinationEnd;
    assertReturnAfterParcels(parcelsDate, returnDate);

    const run = await this.prisma.scheduleRun
      .create({
        data: {
          month: dto.month,
          number: dto.number,
          parcelsDate,
          parcelsCutoff,
          passengersDate,
          destinationStart,
          destinationEnd,
          returnDate,
        },
      })
      .catch(rethrowDuplicateRun);
    return { data: run, error: null };
  }

  async updateScheduleRun(runId: string, dto: UpdateScheduleRunDto) {
    const existing = await this.prisma.scheduleRun.findUnique({ where: { id: runId } });
    if (!existing) throw new NotFoundException({ code: 'SCHEDULE_RUN_NOT_FOUND', message: 'Schedule run not found' });

    const dateFields = ['parcelsDate', 'parcelsCutoff', 'passengersDate', 'destinationStart', 'destinationEnd', 'returnDate'] as const;
    const data: Record<string, unknown> = {};
    if (dto.month !== undefined) data.month = dto.month;
    if (dto.number !== undefined) data.number = dto.number;
    for (const field of dateFields) {
      if (dto[field] !== undefined) data[field] = new Date(dto[field] as string);
    }
    assertReturnAfterParcels(
      (data.parcelsDate as Date | undefined) ?? existing.parcelsDate,
      (data.returnDate as Date | undefined) ?? existing.returnDate,
    );

    const updated = await this.prisma.scheduleRun.update({ where: { id: runId }, data }).catch(rethrowDuplicateRun);
    return { data: updated, error: null };
  }

  async deleteScheduleRun(runId: string) {
    const existing = await this.prisma.scheduleRun.findUnique({ where: { id: runId } });
    if (!existing) throw new NotFoundException({ code: 'SCHEDULE_RUN_NOT_FOUND', message: 'Schedule run not found' });
    // Open (NEW/CONFIRMED) requests block deletion; cancelled ones go with the run.
    const hasRequests = () =>
      new ConflictException({
        code: 'SCHEDULE_RUN_HAS_REQUESTS',
        message: 'This run has open booking or parcel requests — cancel them before deleting it',
      });
    await this.prisma
      .$transaction(async (tx) => {
        const openWhere = { scheduleRunId: runId, status: { not: 'CANCELLED' as const } };
        const [openBookings, openParcels] = await Promise.all([
          tx.bookingRequest.count({ where: openWhere }),
          tx.parcelRequest.count({ where: openWhere }),
        ]);
        if (openBookings + openParcels > 0) throw hasRequests();
        // Delete only cancelled rows: an open request committed after the count then trips
        // the Restrict FK (P2003 → 409) instead of being silently deleted with the run.
        await tx.bookingRequest.deleteMany({ where: { scheduleRunId: runId, status: 'CANCELLED' } });
        await tx.parcelRequest.deleteMany({ where: { scheduleRunId: runId, status: 'CANCELLED' } });
        await tx.scheduleRun.delete({ where: { id: runId } });
      })
      .catch((err) => {
        // A request created between the count and the delete trips the Restrict FK.
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') throw hasRequests();
        throw err;
      });
    return { data: { id: runId }, error: null };
  }

  async getBookingRequests(page = 1, limit = 20, filter: { runId?: string; status?: string; q?: string } = {}) {
    ({ page, limit } = clampPaging(page, limit));
    const skip = (page - 1) * limit;
    const where: Prisma.BookingRequestWhereInput = {};
    if (filter.runId) where.scheduleRunId = filter.runId;
    const search = requestSearch(filter.q);
    if (search) {
      where.AND = search.phone
        ? [{ phone: { contains: search.phone } }]
        : search.words.map((w) => ({
            OR: [
              { contactName: { contains: w, mode: 'insensitive' as const } },
              { user: { firstName: { contains: w, mode: 'insensitive' as const } } },
              { user: { lastName: { contains: w, mode: 'insensitive' as const } } },
              { phone: { contains: w } },
            ],
          }));
    }
    if (filter.status === 'NEW' || filter.status === 'CONFIRMED' || filter.status === 'CANCELLED') where.status = filter.status;
    const [requests, total] = await Promise.all([
      this.prisma.bookingRequest.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          scheduleRun: { select: { month: true, number: true, passengersDate: true, returnDate: true } },
          user: { select: { firstName: true, lastName: true, email: true } },
        },
      }),
      this.prisma.bookingRequest.count({ where }),
    ]);
    return { data: requests, meta: { page, limit, total }, error: null };
  }

  async patchBookingRequestStatus(id: string, status: 'NEW' | 'CONFIRMED' | 'CANCELLED') {
    const existing = await this.prisma.bookingRequest.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException({ code: 'BOOKING_REQUEST_NOT_FOUND', message: 'Booking request not found' });
    if (existing.anonymizedAt) throw archivedRequest();
    const updated = await this.prisma.bookingRequest.update({ where: { id }, data: { status } });
    return { data: updated, error: null };
  }

  // GDPR erasure and spam cleanup: booking requests are public, so staff need a way to remove one.
  async deleteBookingRequest(id: string) {
    const existing = await this.prisma.bookingRequest.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException({ code: 'BOOKING_REQUEST_NOT_FOUND', message: 'Booking request not found' });
    await this.prisma.bookingRequest.delete({ where: { id } });
    return { data: { id }, error: null };
  }

  async getParcelRequests(page = 1, limit = 20, filter: { runId?: string; status?: string; q?: string } = {}) {
    ({ page, limit } = clampPaging(page, limit));
    const skip = (page - 1) * limit;
    const where: Prisma.ParcelRequestWhereInput = {};
    if (filter.runId) where.scheduleRunId = filter.runId;
    const search = requestSearch(filter.q);
    if (search) {
      where.AND = search.phone
        ? [{ OR: [{ phone: { contains: search.phone } }, { extraPhone: { contains: search.phone } }] }]
        : search.words.map((w) => ({
            OR: [
              { senderName: { contains: w, mode: 'insensitive' as const } },
              { phone: { contains: w } },
              { extraPhone: { contains: w } },
            ],
          }));
    }
    if (filter.status === 'NEW' || filter.status === 'CONFIRMED' || filter.status === 'CANCELLED') where.status = filter.status;
    const [requests, total] = await Promise.all([
      this.prisma.parcelRequest.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          scheduleRun: {
            select: { month: true, number: true, parcelsCutoff: true, destinationStart: true, destinationEnd: true },
          },
        },
      }),
      this.prisma.parcelRequest.count({ where }),
    ]);
    return { data: requests, meta: { page, limit, total }, error: null };
  }

  async patchParcelRequest(id: string, dto: PatchParcelRequestDto) {
    const existing = await this.prisma.parcelRequest.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException({ code: 'PARCEL_REQUEST_NOT_FOUND', message: 'Parcel request not found' });
    if (existing.anonymizedAt) throw archivedRequest();
    const data: Prisma.ParcelRequestUpdateInput = {};
    if (dto.status !== undefined) data.status = dto.status;
    if (dto.pickupDate !== undefined) {
      if (dto.pickupDate === null) {
        data.pickupDate = null;
      } else {
        const d = new Date(`${dto.pickupDate}T00:00:00.000Z`);
        // Regex passes "2026-02-31"; reject dates that don't round-trip.
        const year = d.getUTCFullYear();
        if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== dto.pickupDate || year < 2020 || year > 2100) {
          throw new BadRequestException({ code: 'INVALID_DATE', message: 'pickupDate is not a valid date' });
        }
        data.pickupDate = d;
      }
    }
    const updated = await this.prisma.parcelRequest.update({ where: { id }, data });
    return { data: updated, error: null };
  }

  // Requests hold a non-user's name/phone/address with no account to erase them through,
  // so staff need a way to remove one on request (GDPR) or to clear spam.
  async deleteParcelRequest(id: string) {
    const existing = await this.prisma.parcelRequest.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException({ code: 'PARCEL_REQUEST_NOT_FOUND', message: 'Parcel request not found' });
    await this.prisma.parcelRequest.delete({ where: { id } });
    return { data: { id }, error: null };
  }

  // ── Routes (the public home page list) ──
  async getRoutes() {
    const routes = await this.prisma.route.findMany({
      orderBy: [{ active: 'desc' }, { originCity: 'asc' }, { destinationCity: 'asc' }],
    });
    return { data: routes, error: null };
  }

  async createRoute(dto: CreateAdminRouteDto) {
    const route = await this.prisma.route.create({ data: dto });
    return { data: route, error: null };
  }

  async updateRoute(id: string, dto: UpdateAdminRouteDto) {
    const existing = await this.prisma.route.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException({ code: 'ROUTE_NOT_FOUND', message: 'Route not found' });
    const route = await this.prisma.route.update({ where: { id }, data: dto });
    return { data: route, error: null };
  }

  // Legacy trips that point at the route keep existing: their FK is ON DELETE SET NULL.
  async deleteRoute(id: string) {
    const existing = await this.prisma.route.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException({ code: 'ROUTE_NOT_FOUND', message: 'Route not found' });
    await this.prisma.route.delete({ where: { id } });
    return { data: { id }, error: null };
  }

  // ── Overview: what staff need to act on now ──
  // Runs that haven't finished yet (return date today or later, at most 4) with request counts per
  // status and direction, plus how many NEW requests wait across all runs.
  async getOverview() {
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const runs = await this.prisma.scheduleRun.findMany({
      where: { returnDate: { gte: today } },
      orderBy: { parcelsDate: 'asc' },
      take: 4,
    });
    const runIds = runs.map((r) => r.id);
    const [parcelGroups, bookingGroups, newParcels, newBookings] = await Promise.all([
      this.prisma.parcelRequest.groupBy({
        by: ['scheduleRunId', 'status', 'direction'],
        where: { scheduleRunId: { in: runIds } },
        _count: { _all: true },
      }),
      this.prisma.bookingRequest.groupBy({
        by: ['scheduleRunId', 'status', 'direction'],
        where: { scheduleRunId: { in: runIds } },
        _count: { _all: true },
        _sum: { passengers: true },
      }),
      this.prisma.parcelRequest.count({ where: { status: 'NEW' } }),
      this.prisma.bookingRequest.count({ where: { status: 'NEW' } }),
    ]);

    type Counts = { NEW: number; CONFIRMED: number; CANCELLED: number; TO_NORWAY: number; TO_UKRAINE: number };
    const empty = (): Counts => ({ NEW: 0, CONFIRMED: 0, CANCELLED: 0, TO_NORWAY: 0, TO_UKRAINE: 0 });
    const data = runs.map((run) => {
      const parcels = empty();
      // Passenger counts are people (sum of `passengers`), not requests; direction counts skip cancelled.
      const passengers = empty();
      const bookingRequests = empty();
      for (const g of parcelGroups) {
        if (g.scheduleRunId !== run.id) continue;
        parcels[g.status] += g._count._all;
        if (g.status !== 'CANCELLED') parcels[g.direction] += g._count._all;
      }
      for (const g of bookingGroups) {
        if (g.scheduleRunId !== run.id) continue;
        const people = g._sum.passengers ?? 0;
        passengers[g.status] += people;
        bookingRequests[g.status] += g._count._all;
        if (g.status !== 'CANCELLED') {
          passengers[g.direction] += people;
          bookingRequests[g.direction] += g._count._all;
        }
      }
      return { run, parcels, passengers, bookingRequests };
    });
    return { data: { runs: data, newParcels, newBookings }, error: null };
  }
}
