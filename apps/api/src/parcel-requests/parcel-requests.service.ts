import { Injectable, NotFoundException, BadRequestException, ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateParcelRequestDto } from './dto/create-parcel-request.dto';
import { TelegramService } from '../notify/telegram.service';

// Same phone, same run: a couple of parcels plus one correction; more is almost certainly spam.
const MAX_PENDING_PER_PHONE_PER_RUN = 3;
// Backstop against a flood from rotating IPs/made-up phones: far above a real run's volume.
const MAX_PENDING_PER_RUN = 300;
// Over the per-phone cap we answer like a success and store nothing: a distinct error would let
// anyone probe whether a phone has pending requests, or lock a real customer out by filling their cap.
const SILENT_DROP = { data: { id: null }, error: null };

@Injectable()
export class ParcelRequestsService {
  constructor(
    private prisma: PrismaService,
    private telegram: TelegramService,
  ) {}

  async create(dto: CreateParcelRequestDto) {
    // Honeypot tripped: answer like a success so the bot learns nothing, store nothing.
    if (dto.website?.trim()) return SILENT_DROP;

    const run = await this.prisma.scheduleRun.findUnique({ where: { id: dto.scheduleRunId } });
    if (!run) throw new NotFoundException({ code: 'SCHEDULE_RUN_NOT_FOUND', message: 'Schedule run not found' });

    // From Ukraine: parcels must be in before the drop-off cutoff. From Norway: picked up
    // during the days at the destination. Run dates are UTC midnight of the calendar day,
    // so compare with today's UTC midnight (the last day itself is still accepted).
    const lastDay = dto.direction === 'TO_NORWAY' ? run.parcelsCutoff : run.destinationEnd;
    const todayUtc = new Date();
    todayUtc.setUTCHours(0, 0, 0, 0);
    if (lastDay < todayUtc) {
      throw new BadRequestException({ code: 'RUN_CLOSED', message: 'Parcel pickups for this run are closed' });
    }

    const [pendingForPhone, pendingForRun] = await Promise.all([
      this.prisma.parcelRequest.count({ where: { phone: dto.phone, scheduleRunId: run.id, status: 'NEW' } }),
      this.prisma.parcelRequest.count({ where: { scheduleRunId: run.id, status: 'NEW' } }),
    ]);
    if (pendingForPhone >= MAX_PENDING_PER_PHONE_PER_RUN) return SILENT_DROP;
    // A full run queue is answered openly: a fake success here would let a flood make real
    // customers' requests vanish while they believe they were sent. The error tells them to call.
    if (pendingForRun >= MAX_PENDING_PER_RUN) {
      throw new ConflictException({ code: 'RUN_FULL', message: 'Online requests for this run are paused, please call us' });
    }

    const request = await this.prisma.parcelRequest.create({
      data: {
        scheduleRunId: run.id,
        direction: dto.direction,
        senderName: dto.senderName.trim(),
        phone: dto.phone,
        extraPhone: dto.extraPhone || null,
        pickupAddress: dto.pickupAddress.trim(),
        comment: dto.comment?.trim() || null,
      },
    });
    // Fire-and-forget: never throws, never delays the response.
    this.telegram.notifyParcelRequest({ ...request, run });
    // Return only the id: the public caller has no business reading anything back.
    return { data: { id: request.id }, error: null };
  }
}
