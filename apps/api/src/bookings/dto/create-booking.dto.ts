import { IsString, IsInt, Min, Max, MinLength, MaxLength, IsOptional, IsNumber, IsArray, ArrayMaxSize, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

export class PassengerDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  fullName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  documentNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  phone?: string;
}

export class CreateBookingDto {
  @IsString()
  @MaxLength(64)
  tripId!: string;

  @IsInt()
  @Min(1)
  @Max(100)
  seatNumber!: number;

  @IsString()
  @MinLength(2)
  @MaxLength(100)
  passengerName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  pickupAddress?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  dropoffAddress?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  luggageKg?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @ValidateNested({ each: true })
  @Type(() => PassengerDto)
  passengers?: PassengerDto[];
}
