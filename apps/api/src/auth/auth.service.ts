import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { SignJWT, jwtVerify } from 'jose';
import type { MembershipRole } from '@aevora/domain';
import { PrismaService } from '../prisma/prisma.service';
import { env } from '../config/env';
import type { LoginInput, RegisterInput } from '@aevora/contracts';

const scrypt = promisify(scryptCallback);

export interface AuthClaims {
  sub: string;
  email: string;
  orgId: string | null;
  role: MembershipRole | null;
}

const KEY_LENGTH = 64;

@Injectable()
export class AuthService {
  private readonly secret = new TextEncoder().encode(env.JWT_SECRET);

  constructor(private readonly prisma: PrismaService) {}

  async hashPassword(password: string): Promise<string> {
    const salt = randomBytes(16).toString('hex');
    const derived = (await scrypt(password, salt, KEY_LENGTH)) as Buffer;
    return `${salt}:${derived.toString('hex')}`;
  }

  async verifyPassword(password: string, stored: string): Promise<boolean> {
    const [salt, hash] = stored.split(':');
    const derived = (await scrypt(password, salt, KEY_LENGTH)) as Buffer;
    const expected = Buffer.from(hash, 'hex');
    return derived.length === expected.length && timingSafeEqual(derived, expected);
  }

  async register(input: RegisterInput) {
    const existing = await this.prisma.user.findUnique({ where: { email: input.email } });
    if (existing) {
      throw new ConflictException('An account with this email already exists');
    }
    await this.prisma.user.create({
      data: {
        email: input.email,
        name: input.name,
        passwordHash: await this.hashPassword(input.password),
      },
    });
    return this.buildAuthResponse(input.email);
  }

  async login(input: LoginInput) {
    const user = await this.prisma.user.findUnique({ where: { email: input.email } });
    const passwordOk =
      user && (await this.verifyPassword(input.password, user.passwordHash));
    if (!user || !passwordOk) {
      throw new UnauthorizedException('Invalid credentials');
    }
    return this.buildAuthResponse(user.email);
  }

  async signToken(claims: AuthClaims): Promise<string> {
    return new SignJWT({
      email: claims.email,
      orgId: claims.orgId,
      role: claims.role,
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(claims.sub)
      .setIssuedAt()
      .setExpirationTime(env.JWT_EXPIRES_IN)
      .sign(this.secret);
  }

  async verifyToken(token: string): Promise<AuthClaims> {
    try {
      const { payload } = await jwtVerify(token, this.secret);
      if (!payload.sub) throw new Error('missing subject');
      return {
        sub: payload.sub,
        email: typeof payload.email === 'string' ? payload.email : '',
        orgId: typeof payload.orgId === 'string' ? payload.orgId : null,
        role: (typeof payload.role === 'string' ? payload.role : null) as MembershipRole | null,
      };
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }
  }

  private async buildAuthResponse(email: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { email } });
    const membership = await this.prisma.membership.findFirst({
      where: { userId: user.id },
    });
    const orgId = membership?.orgId ?? null;
    const role = (membership?.role ?? null) as MembershipRole | null;

    const accessToken = await this.signToken({
      sub: user.id,
      email: user.email,
      orgId,
      role,
    });

    return {
      accessToken,
      user: { id: user.id, email: user.email, name: user.name, orgId, role },
    };
  }
}
