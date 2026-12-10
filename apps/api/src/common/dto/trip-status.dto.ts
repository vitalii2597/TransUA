import { IsEnum } from 'class-validator';
import { TripStatus } from '@prisma/client';

export class TripStatusDto {
  @IsEnum(TripStatus)
  status!: TripStatus;
}
