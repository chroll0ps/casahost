import { describe, expect, it } from 'vitest';
import { config } from './middleware';

describe('Owner auth middleware boundary', () => {
  it('only applies the authenticated-login guard to login documents', () => {
    expect(config.matcher).toEqual(['/login', '/login/:path*']);
    expect(config.matcher).not.toContain('/api/auth/me');
    expect(config.matcher).not.toContain('/dashboard');
  });
});
