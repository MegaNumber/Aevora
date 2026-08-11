import { describe, expect, it } from 'vitest';
import { AuthService } from '../src/auth/auth.service';
import { PrismaService } from '../src/prisma/prisma.service';

// register/login need a real DB, but hashPassword/verifyPassword/signToken/
// verifyToken are pure — a fake Prisma service is enough.
function createAuth(): AuthService {
  return new AuthService({} as unknown as PrismaService);
}

describe('AuthService password handling', () => {
  it('hashes and verifies a password', async () => {
    const auth = createAuth();
    const stored = await auth.hashPassword('correct-horse-battery-staple');
    expect(stored).toContain(':');
    expect(await auth.verifyPassword('correct-horse-battery-staple', stored)).toBe(true);
    expect(await auth.verifyPassword('wrong-password', stored)).toBe(false);
  });

  it('uses a unique salt per hash', async () => {
    const auth = createAuth();
    const first = await auth.hashPassword('same-password');
    const second = await auth.hashPassword('same-password');
    expect(first).not.toBe(second);
  });
});

describe('AuthService JWT round-trip', () => {
  it('signs and verifies a token with claims intact', async () => {
    const auth = createAuth();
    const token = await auth.signToken({
      sub: 'user-1',
      email: 'a@b.dev',
      orgId: 'org-1',
      role: 'OWNER',
    });
    const claims = await auth.verifyToken(token);
    expect(claims.sub).toBe('user-1');
    expect(claims.email).toBe('a@b.dev');
    expect(claims.orgId).toBe('org-1');
    expect(claims.role).toBe('OWNER');
  });

  it('rejects a tampered token', async () => {
    const auth = createAuth();
    const token = await auth.signToken({ sub: 'user-1', email: 'a@b.dev', orgId: null, role: null });
    await expect(auth.verifyToken(`${token}x`)).rejects.toThrow();
  });
});
