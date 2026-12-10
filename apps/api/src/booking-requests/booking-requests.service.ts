import { Injectable, NotFoundException, BadRequestException, ServiceUnavailableException, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateBookingRequestDto } from './dto/create-booking-request.dto';
import { TelegramService } from '../notify/telegram.service';

// Same phone, same run: outbound + return + one correction; more is almost certainly spam.
const MAX_PENDING_PER_PHONE_PER_RUN = 3;
// Backstop against a flood from rotating IPs/made-up phones: far above a real run's volume.
const MAX_PENDING_PER_RUN = 300;
// Over the per-phone cap we answer like a success and store nothing: a distinct error would let
// anyone probe whether a phone has pending requests. The run-wide cap reveals nothing about a
// phone, so it answers with a visible error: a real customer must not be told "we'll call you"
// when nothing was saved.
const SILENT_DROP = { data: { id: null }, error: null };

@Injectable()
export class BookingRequestsService {
  private readonly logger = new Logger(BookingRequestsService.name);

  constructor(
    private prisma: PrismaService,
    private telegram: TelegramService,
  ) {}

  async create(dto: CreateBookingRequestDto, userId: string | null = null) {
    // Honeypot tripped: answer like a success so the bot learns nothing, store nothing.
    if (dto.website?.trim()) return SILENT_DROP;

    const run = await this.prisma.scheduleRun.findUnique({ where: { id: dto.scheduleRunId } });
    if (!run) throw new NotFoundException({ code: 'SCHEDULE_RUN_NOT_FOUND', message: 'Schedule run not found' });

    // Run dates are stored as UTC midnight of the calendar day, so compare against
    // today's UTC midnight: same-day departures are still requestable.
    const departure = dto.direction === 'TO_NORWAY' ? run.passengersDate : run.returnDate;
    const todayUtc = new Date();
    todayUtc.setUTCHours(0, 0, 0, 0);
    if (departure < todayUtc) {
      throw new BadRequestException({ code: 'RUN_DEPARTED', message: 'This departure has already left' });
    }

    const [pendingForPhone, pendingForRun] = await Promise.all([
      this.prisma.bookingRequest.count({ where: { phone: dto.phone, scheduleRunId: run.id, status: 'NEW' } }),
      this.prisma.bookingRequest.count({ where: { scheduleRunId: run.id, status: 'NEW' } }),
    ]);
    if (pendingForRun >= MAX_PENDING_PER_RUN) {
      this.logger.warn(`Run ${run.id} hit ${MAX_PENDING_PER_RUN} NEW booking requests; new ones are refused`);
      throw new ServiceUnavailableException({
        code: 'RUN_QUEUE_FULL',
        message: 'Too many open requests for this run, please call us',
      });
    }
    if (pendingForPhone >= MAX_PENDING_PER_PHONE_PER_RUN) return SILENT_DROP;

    const request = await this.prisma.bookingRequest.create({
      data: {
        scheduleRunId: run.id,
        userId,
        contactName: dto.contactName.trim(),
        direction: dto.direction,
        passengers: dto.passengers,
        fromCity: dto.fromCity.trim(),
        toCity: dto.toCity.trim(),
        phone: dto.phone,
        comment: dto.comment?.trim() || null,
      },
    });
    // Fire-and-forget: never throws, never delays the response.
    this.telegram.notifyBookingRequest({ ...request, contactName: request.contactName ?? '', run });
    // Return only the id: the public caller has no business reading anything back.
    return { data: { id: request.id }, error: null };
  }
}
