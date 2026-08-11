import { describe, expect, it } from 'vitest';
import { ERROR_CODES, errorResponseSchema, loginSchema, registerSchema } from './index';

describe('error contract', () => {
  it('accepts a full validation error envelope', () => {
    const result = errorResponseSchema.safeParse({
      error: {
        code: ERROR_CODES.VALIDATION_FAILED,
        message: 'Validation failed',
        correlationId: 'corr-1',
        retryable: false,
        fieldErrors: [{ field: 'email', message: 'Invalid email', code: 'invalid_string' }],
      },
    });
    expect(result.success).toBe(true);
  });

  it('defaults retryable to false', () => {
    const parsed = errorResponseSchema.parse({
      error: { code: ERROR_CODES.NOT_FOUND, message: 'Mission not found' },
    });
    expect(parsed.error.retryable).toBe(false);
  });

  it('rejects a response without an error code', () => {
    const result = errorResponseSchema.safeParse({ error: { message: 'oops' } });
    expect(result.success).toBe(false);
  });

  it('accepts the exact shape the API HttpExceptionFilter emits', () => {
    // Shape produced by apps/api/src/common/http-exception.filter.ts.
    const result = errorResponseSchema.safeParse({
      error: {
        code: 'VALIDATION_FAILED',
        message: 'Validation failed',
        correlationId: 'fc5b6f3c-84c8-4f96-aa48-361be15240ad',
        retryable: false,
        fieldErrors: [{ field: 'password', message: 'Password must be at least 8 characters' }],
      },
    });
    expect(result.success).toBe(true);
  });

  it('rejects filter output that uses the raw zod `path` key instead of `field`', () => {
    // Guards against regressing to the pre-fix shape.
    const result = errorResponseSchema.safeParse({
      error: {
        code: 'VALIDATION_FAILED',
        message: 'Validation failed',
        fieldErrors: [{ path: 'password', message: 'Too short' }],
      },
    });
    expect(result.success).toBe(false);
  });
});

describe('auth request contracts', () => {
  it('rejects a short password on register', () => {
    const result = registerSchema.safeParse({ email: 'a@b.dev', password: 'short', name: 'A' });
    expect(result.success).toBe(false);
  });

  it('accepts a valid register payload', () => {
    const result = registerSchema.safeParse({ email: 'a@b.dev', password: 'longenough123', name: 'Ada' });
    expect(result.success).toBe(true);
  });

  it('login requires both fields', () => {
    expect(loginSchema.safeParse({ email: 'a@b.dev' }).success).toBe(false);
    expect(loginSchema.safeParse({ email: 'a@b.dev', password: 'x' }).success).toBe(true);
  });
});
