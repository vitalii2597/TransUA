import { IsEmail, IsString, MinLength, MaxLength, IsOptional, IsIn } from 'class-validator';

export class ForgotPasswordDto {
  @IsEmail()
  email!: string;

  // UI locale the request came from; the emailed link opens in the same language.
  @IsOptional() @IsIn(['uk', 'no', 'sv', 'pl'])
  locale?: string;
}

export class ResetPasswordDto {
  @IsString() @MinLength(1)
  token!: string;

  // bcrypt ignores everything past 72 bytes; cap well above any real password.
  @IsString() @MinLength(8) @MaxLength(128)
  password!: string;
}
