import { Controller, Post, Body, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { BookingRequestsService } from './booking-requests.service';
import { CreateBookingRequestDto } from './dto/create-booking-request.dto';
import { OptionalJwtAuthGuard } from '../auth/optional-jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';

// Public on purpose: staff call every customer back anyway, so an account adds nothing
// but a drop-off point on the phone. Same anti-spam pattern as parcel requests.
@Controller('booking-requests')
export class BookingRequestsController {
  constructor(private bookingRequestsService: BookingRequestsService) {}

  // Per-IP limits (5/min and 20/day); with the honeypot and per-phone cap this blunts scripted
  // flooding of the admin queue.
  @Throttle({ default: { ttl: 60000, limit: 5 } }) // + the `daily` 20/IP throttler (app.module)
  // Signed-in customers get the request linked to their account, so DELETE /users/me erases it.
  @UseGuards(OptionalJwtAuthGuard)
  @Post()
  create(@Body() dto: CreateBookingRequestDto, @CurrentUser() user: { id: string } | null) {
    return this.bookingRequestsService.create(dto, user?.id ?? null);
  }
}
