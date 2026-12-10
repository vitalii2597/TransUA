import { IsUUID, IsIn, IsString, MaxLength, Matches, IsOptional } from 'class-validator';
import { Transform } from 'class-transformer';
import { normalizePhone, PHONE, cleanText } from '../../common/transforms';

export class CreateParcelRequestDto {
  @IsUUID()
  scheduleRunId!: string;

  @IsIn(['TO_NORWAY', 'TO_UKRAINE'])
  direction!: 'TO_NORWAY' | 'TO_UKRAINE';

  // \S: reject whitespace-only values, which the service would trim to "".
  @Transform(cleanText)
  @IsString() @Matches(/\S/) @MaxLength(100)
  senderName!: string;

  @Transform(normalizePhone)
  @IsString() @Matches(PHONE, { message: 'Invalid phone number' })
  phone!: string;

  @IsOptional()
  @Transform(normalizePhone)
  @IsString() @Matches(PHONE, { message: 'Invalid phone number' })
  extraPhone?: string;

  @Transform(cleanText)
  @IsString() @Matches(/\S/) @MaxLength(300)
  pickupAddress!: string;

  @IsOptional()
  @Transform(cleanText)
  @IsString() @MaxLength(500)
  comment?: string;

  // Honeypot: hidden in the form, so only bots fill it. Must be declared or the whitelist strips it.
  @IsOptional() @IsString() @MaxLength(200)
  website?: string;
}
