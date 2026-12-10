import { IsUUID, IsIn, IsString, MaxLength, Matches, IsOptional } from 'class-validator';
import { Transform } from 'class-transformer';

// Customers paste numbers like "+380 (95) 324 10 20" or "0047…"; keep only + and digits,
// and write the international 00 prefix as + so the per-phone limit sees one number.
const normalizePhone = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.replace(/[\s\-().]/g, '').replace(/^00/, '+') : value;
const PHONE = /^\+?[0-9]{9,15}$/;

// Drop control and invisible formatting characters (e.g. U+202E right-to-left override) that
// could make a name or address render misleadingly in the admin table. Newlines are kept.
const cleanText = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.replace(/(?![\n])[\p{Cc}\p{Cf}]/gu, '') : value;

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
