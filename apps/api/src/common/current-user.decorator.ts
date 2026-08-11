import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { AuthClaims } from '../auth/auth.service';

/** Injects the authenticated user's JWT claims into a route handler parameter. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthClaims => {
    return ctx.switchToHttp().getRequest().user as AuthClaims;
  },
);
