import { IsString, IsInt, Min, Max, MaxLength, Matches } from 'class-validator';

export class CreateRouteDto {
  @IsString() @Matches(/\S/) @MaxLength(60) originCountry!: string;
  @IsString() @Matches(/\S/) @MaxLength(60) destinationCountry!: string;
  @IsString() @Matches(/\S/) @MaxLength(100) originCity!: string;
  @IsString() @Matches(/\S/) @MaxLength(100) destinationCity!: string;
  @IsInt() @Min(1) @Max(200) durationHours!: number;
}
