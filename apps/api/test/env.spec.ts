import { describe, expect, it } from 'vitest';
import { env } from '../src/config/env';

describe('environment configuration', () => {
  it('validates and coerces values from the process environment', () => {
    expect(env.NODE_ENV).toBe('test');
    expect(env.PORT).toBe(4123); // coerced from string
    expect(env.JWT_SECRET.length).toBeGreaterThanOrEqual(16);
    expect(env.INTERNAL_API_KEY.length).toBeGreaterThanOrEqual(8);
    expect(env.REALTIME_CHANNEL).toBe('aevora:realtime');
  });
});
