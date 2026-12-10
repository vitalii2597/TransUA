import { IsIn, IsOptional, Matches, ValidateIf } from 'class-validator';

export class PatchParcelRequestDto {
  @IsOptional()
  @IsIn(['NEW', 'CONFIRMED', 'CANCELLED'])
  status?: 'NEW' | 'CONFIRMED' | 'CANCELLED';

  // yyyy-mm-dd sets the pickup day; null clears it; omitted leaves it as is.
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'pickupDate must be yyyy-mm-dd' })
  pickupDate?: string | null;
}
