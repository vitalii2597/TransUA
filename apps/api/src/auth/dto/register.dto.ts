import { IsEmail, IsString, MinLength, MaxLength, Matches, IsOptional, IsIn } from 'class-validator';

export class RegisterDto {
  @IsString() @MinLength(1) @MaxLength(50)
  firstName!: string;

  @IsString() @MinLength(1) @MaxLength(50)
  lastName!: string;

  @IsString() @Matches(/^\+?[0-9]{9,15}$/, { message: 'Invalid phone number' })
  phone!: string;

  @IsEmail()
  email!: string;

  // bcrypt ignores everything past 72 bytes; cap well above any real password.
  @IsString() @MinLength(8) @MaxLength(128)
  password!: string;

  @IsOptional() @IsIn(['uk', 'no', 'sv', 'pl'])
  preferredLang?: string;
}
