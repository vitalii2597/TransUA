import { IsEmail, IsString, MaxLength } from 'class-validator';

export class LoginDto {
  @IsEmail()
  email!: string;

  // Same cap as register: bcrypt reads only 72 bytes anyway, so a huge body is just wasted work.
  @IsString() @MaxLength(128)
  password!: string;
}
