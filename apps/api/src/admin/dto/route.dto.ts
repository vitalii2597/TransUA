import { Transform } from 'class-transformer';
import { IsString, IsInt, Min, Max, MaxLength, Matches, IsIn, IsOptional, IsBoolean } from 'class-validator';
import { cleanText } from '../../common/transforms';

// Countries the corridor serves. Stored as the ISO code; the site renders the name and flag.
export const ROUTE_COUNTRIES = ['UA', 'PL', 'SE', 'NO'] as const;

// City names are shown on the public home page: strip control/bidi characters and surrounding
// whitespace, and keep them on one line.
const cleanCity = (arg: { value: unknown }) => {
  const v = cleanText(arg);
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : v;
};

export class CreateAdminRouteDto {
  @IsIn(ROUTE_COUNTRIES) originCountry!: string;
  @IsIn(ROUTE_COUNTRIES) destinationCountry!: string;
  @Transform(cleanCity) @IsString() @Matches(/\S/) @MaxLength(60) originCity!: string;
  @Transform(cleanCity) @IsString() @Matches(/\S/) @MaxLength(60) destinationCity!: string;
  @IsInt() @Min(1) @Max(200) durationHours!: number;
  @IsOptional() @IsBoolean() active?: boolean;
}

export class UpdateAdminRouteDto {
  @IsOptional() @IsIn(ROUTE_COUNTRIES) originCountry?: string;
  @IsOptional() @IsIn(ROUTE_COUNTRIES) destinationCountry?: string;
  @IsOptional() @Transform(cleanCity) @IsString() @Matches(/\S/) @MaxLength(60) originCity?: string;
  @IsOptional() @Transform(cleanCity) @IsString() @Matches(/\S/) @MaxLength(60) destinationCity?: string;
  @IsOptional() @IsInt() @Min(1) @Max(200) durationHours?: number;
  @IsOptional() @IsBoolean() active?: boolean;
}
