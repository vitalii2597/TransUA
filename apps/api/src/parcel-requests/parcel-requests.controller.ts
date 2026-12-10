import { Controller, Post, Body } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ParcelRequestsService } from './parcel-requests.service';
import { CreateParcelRequestDto } from './dto/create-parcel-request.dto';

// Public on purpose: customers send pickup requests without an account (as they did on Viber).
@Controller('parcel-requests')
export class ParcelRequestsController {
  constructor(private parcelRequestsService: ParcelRequestsService) {}

  // Per-IP limits (5/min and 20/day); with the honeypot and per-phone cap this blunts scripted
  // flooding of the admin queue. A family behind one router still fits easily in 20 a day.
  @Throttle({ default: { ttl: 60000, limit: 5 } }) // + the `daily` 20/IP throttler (app.module)
  @Post()
  create(@Body() dto: CreateParcelRequestDto) {
    return this.parcelRequestsService.create(dto);
  }
}
