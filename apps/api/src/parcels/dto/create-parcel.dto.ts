import { IsString, IsNumber, Min, Max, MinLength, MaxLength, IsOptional } from 'class-validator';

export class CreateParcelDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  tripId?: string;

  @IsString()
  @MinLength(5)
  @MaxLength(300)
  pickupAddress!: string;

  @IsString()
  @MinLength(5)
  @MaxLength(300)
  deliveryAddress!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(100)
  recipientName!: string;

  @IsString()
  @MinLength(5)
  @MaxLength(20)
  recipientPhone!: string;

  @IsNumber()
  @Min(0.1)
  @Max(50)
  weightKg!: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;
}
