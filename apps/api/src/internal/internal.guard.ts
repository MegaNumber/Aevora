import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { env } from '../config/env';

@Injectable()
export class InternalApiGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{ headers: Record<string, string | undefined> }>();
    const key = request.headers['x-internal-api-key'];
    if (!key || key !== env.INTERNAL_API_KEY) {
      throw new UnauthorizedException('Invalid internal API key');
    }
    return true;
  }
}
