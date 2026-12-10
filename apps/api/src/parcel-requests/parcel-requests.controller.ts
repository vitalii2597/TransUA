import { Controller, Post, Body } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ParcelRequestsService } from './parcel-requests.service';
import { CreateParcelRequestDto } from './dto/create-parcel-request.dto';

// Public on purpose: customers send pickup requests without an account (as they did on Viber).
@Controller('parcel-requests')
export class ParcelRequestsController {
  constructor(private parcelRequestsService: ParcelRequestsService) {}

  // Per-IP limit; with the honeypot and per-phone cap this blunts scripted flooding of the admin queue.
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  @Post()
  create(@Body() dto: CreateParcelRequestDto) {
    return this.parcelRequestsService.create(dto);
  }
}
