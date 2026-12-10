import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  await prisma.booking.deleteMany();
  await prisma.trip.deleteMany();
  await prisma.route.deleteMany();
  await prisma.bookingRequest.deleteMany(); // FK Restrict: requests must go before their runs
  await prisma.scheduleRun.deleteMany();

  const routes = await prisma.route.createManyAndReturn({
    data: [
      { originCountry: 'UA', destinationCountry: 'NO', originCity: 'Kyiv', destinationCity: 'Oslo', durationHours: 60 },
      { originCountry: 'UA', destinationCountry: 'NO', originCity: 'Lviv', destinationCity: 'Oslo', durationHours: 52 },
      { originCountry: 'UA', destinationCountry: 'SE', originCity: 'Kyiv', destinationCity: 'Stockholm', durationHours: 55 },
      { originCountry: 'UA', destinationCountry: 'SE', originCity: 'Lviv', destinationCity: 'Stockholm', durationHours: 48 },
      { originCountry: 'NO', destinationCountry: 'UA', originCity: 'Oslo', destinationCity: 'Kyiv', durationHours: 60 },
      { originCountry: 'SE', destinationCountry: 'UA', originCity: 'Stockholm', destinationCity: 'Kyiv', durationHours: 55 },
    ],
  });

  const routeMap = Object.fromEntries(
    routes.map((r) => [`${r.originCity}-${r.destinationCity}`, r.id]),
  );

  const now = new Date();
  const d = (daysFromNow: number, hour: number) => {
    const dt = new Date(now);
    dt.setDate(dt.getDate() + daysFromNow);
    dt.setHours(hour, 0, 0, 0);
    return dt;
  };

  await prisma.trip.createMany({
    data: [
      { fromCity: 'Kyiv', toCity: 'Oslo', departureAt: d(1, 8), arrivalAt: d(3, 20), priceUah: 4200, totalSeats: 45, routeId: routeMap['Kyiv-Oslo'] },
      { fromCity: 'Kyiv', toCity: 'Oslo', departureAt: d(3, 8), arrivalAt: d(5, 20), priceUah: 4200, totalSeats: 45, routeId: routeMap['Kyiv-Oslo'] },
      { fromCity: 'Kyiv', toCity: 'Oslo', departureAt: d(7, 8), arrivalAt: d(9, 20), priceUah: 3900, totalSeats: 45, routeId: routeMap['Kyiv-Oslo'] },
      { fromCity: 'Kyiv', toCity: 'Stockholm', departureAt: d(2, 9), arrivalAt: d(4, 18), priceUah: 3800, totalSeats: 40, routeId: routeMap['Kyiv-Stockholm'] },
      { fromCity: 'Kyiv', toCity: 'Stockholm', departureAt: d(5, 9), arrivalAt: d(7, 18), priceUah: 3800, totalSeats: 40, routeId: routeMap['Kyiv-Stockholm'] },
      { fromCity: 'Oslo', toCity: 'Kyiv', departureAt: d(1, 10), arrivalAt: d(3, 22), priceUah: 4200, totalSeats: 45, routeId: routeMap['Oslo-Kyiv'] },
      { fromCity: 'Oslo', toCity: 'Kyiv', departureAt: d(4, 10), arrivalAt: d(6, 22), priceUah: 4200, totalSeats: 45, routeId: routeMap['Oslo-Kyiv'] },
      { fromCity: 'Stockholm', toCity: 'Kyiv', departureAt: d(2, 7), arrivalAt: d(4, 19), priceUah: 3800, totalSeats: 40, routeId: routeMap['Stockholm-Kyiv'] },
      { fromCity: 'Lviv', toCity: 'Oslo', departureAt: d(1, 6), arrivalAt: d(3, 16), priceUah: 3600, totalSeats: 50, routeId: routeMap['Lviv-Oslo'] },
      { fromCity: 'Lviv', toCity: 'Oslo', departureAt: d(6, 6), arrivalAt: d(8, 16), priceUah: 3600, totalSeats: 50, routeId: routeMap['Lviv-Oslo'] },
      { fromCity: 'Lviv', toCity: 'Stockholm', departureAt: d(3, 6), arrivalAt: d(5, 14), priceUah: 3400, totalSeats: 50, routeId: routeMap['Lviv-Stockholm'] },
    ],
  });

  // Ukraine <-> Norway courier+passenger cycle, every 14 days. Dates are
  // relative to today (UTC midnight) so a fresh seed always has finished
  // runs, one in progress and bookable upcoming ones (the booking-request
  // e2e suite needs both a fully past run and an upcoming one). Offsets
  // between the phases match AdminService.createScheduleRun.
  const todayUtc = new Date();
  todayUtc.setUTCHours(0, 0, 0, 0);
  const utcDay = (base: Date, days: number) => new Date(base.getTime() + days * 86_400_000);

  const runNumberByMonth = new Map<string, number>();
  const scheduleRuns = [-35, -21, -7, 7, 21, 35].map((offset) => {
    const parcelsDate = utcDay(todayUtc, offset);
    const passengersDate = utcDay(parcelsDate, 2);
    const destinationStart = utcDay(passengersDate, 2);
    const destinationEnd = utcDay(destinationStart, 3);
    const month = parcelsDate.toISOString().slice(0, 7);
    const number = (runNumberByMonth.get(month) ?? 0) + 1;
    runNumberByMonth.set(month, number);
    return {
      month,
      number,
      parcelsDate,
      parcelsCutoff: utcDay(parcelsDate, -1),
      passengersDate,
      destinationStart,
      destinationEnd,
      returnDate: destinationEnd,
    };
  });

  await prisma.scheduleRun.createMany({ data: scheduleRuns });

  console.log(`Seeded ${routes.length} routes, 11 trips, and ${scheduleRuns.length} schedule runs`);
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
