import { Module } from '@nestjs/common';
import { ParcelRequestsController } from './parcel-requests.controller';
import { ParcelRequestsService } from './parcel-requests.service';

@Module({
  controllers: [ParcelRequestsController],
  providers: [ParcelRequestsService],
})
export class ParcelRequestsModule {}
