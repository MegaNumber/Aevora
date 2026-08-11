import { Body, Controller, Get, Post } from '@nestjs/common';
import { loginSchema, registerSchema } from '@aevora/contracts';
import { AuthService, type AuthClaims } from './auth.service';
import { CurrentUser } from '../common/current-user.decorator';
import { Public } from '../common/public.decorator';
import { ZodValidationPipe } from '../common/zod.pipe';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('register')
  register(@Body(new ZodValidationPipe(registerSchema)) body: typeof registerSchema._type) {
    return this.auth.register(body);
  }

  @Public()
  @Post('login')
  login(@Body(new ZodValidationPipe(loginSchema)) body: typeof loginSchema._type) {
    return this.auth.login(body);
  }

  @Get('me')
  me(@CurrentUser() user: AuthClaims) {
    return { user };
  }
}
