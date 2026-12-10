import { Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

/**
 * For public endpoints that also want to know who is signed in: a valid token sets
 * req.user, a missing/expired/bad one just leaves it null instead of answering 401.
 */
@Injectable()
export class OptionalJwtAuthGuard extends AuthGuard('jwt') {
  handleRequest<TUser = any>(_err: unknown, user: TUser | false): TUser | null {
    return user || null;
  }
}
