import { IsEmail, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';
// International format only: wa.me and Viber links need the country code.
const INTL_PHONE = /^\+[0-9]{9,15}$/;

// Every field is optional; an empty string clears it (stored as null, the site then shows its placeholder).
const trimmedOrNull = (value: unknown) => {
  if (typeof value !== 'string') return value;
  const t = value.trim();
  return t === '' ? null : t;
};
// One line: control/format characters and line breaks removed.
const oneLine = ({ value }: { value: unknown }) =>
  trimmedOrNull(typeof value === 'string' ? value.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ') : value);
// Several lines: control/format characters removed except line breaks, at most 12 lines.
const multiLine = ({ value }: { value: unknown }) =>
  trimmedOrNull(
    typeof value === 'string'
      ? value.replace(/\r\n?/g, '\n').replace(/(?![\n])[\p{Cc}\p{Cf}]/gu, '').split('\n').slice(0, 12).join('\n')
      : value,
  );
const phone = ({ value }: { value: unknown }) =>
  trimmedOrNull(typeof value === 'string' ? value.replace(/[\s\-().]/g, '').replace(/^00/, '+') : value);
const telegram = ({ value }: { value: unknown }) =>
  trimmedOrNull(typeof value === 'string' ? value.trim().replace(/^(https?:\/\/)?(www\.)?t(elegram)?\.me\//i, '').replace(/^@/, '') : value);

export class UpdateSiteSettingsDto {
  @IsOptional() @Transform(phone) @IsString() @Matches(INTL_PHONE, { message: 'Phone must be in international format, e.g. +4712345678' })
  mainPhone?: string | null;

  @IsOptional() @Transform(phone) @IsString() @Matches(INTL_PHONE, { message: 'Phone must be in international format, e.g. +4712345678' })
  viberPhone?: string | null;

  @IsOptional() @Transform(phone) @IsString() @Matches(INTL_PHONE, { message: 'Phone must be in international format, e.g. +4712345678' })
  whatsappPhone?: string | null;

  @IsOptional() @Transform(telegram) @IsString() @Matches(/^[A-Za-z0-9_]{5,32}$/, { message: 'Invalid Telegram username' })
  telegram?: string | null;

  @IsOptional() @Transform(multiLine) @IsString() @MaxLength(500)
  extraContacts?: string | null;

  @IsOptional() @Transform(multiLine) @IsString() @MaxLength(500)
  parcelDropoff?: string | null;

  @IsOptional() @Transform(oneLine) @IsString() @MaxLength(120)
  companyName?: string | null;

  @IsOptional() @Transform(oneLine) @IsString() @MaxLength(40)
  orgNumber?: string | null;

  @IsOptional() @Transform(oneLine) @IsString() @MaxLength(200)
  companyAddress?: string | null;

  @IsOptional() @Transform(oneLine) @IsEmail() @MaxLength(120)
  privacyEmail?: string | null;

  @IsOptional() @Transform(oneLine) @IsEmail() @MaxLength(120)
  supportEmail?: string | null;
}
