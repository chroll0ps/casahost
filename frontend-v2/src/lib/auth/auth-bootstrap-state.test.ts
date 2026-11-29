import { describe, expect, it } from 'vitest';
import { ApiError } from '@/lib/api/client';
import { resolveAuthBootstrapState } from './auth-bootstrap-state';

describe('owner auth bootstrap state', () => {
  it('keeps the branded loader only while the initial request is pending', () => {
    expect(resolveAuthBootstrapState({ mounted: false, pending: false, user: undefined, error: undefined })).toBe('LOADING');
    expect(resolveAuthBootstrapState({ mounted: true, pending: true, user: undefined, error: undefined })).toBe('LOADING');
  });

  it('reaches the authenticated shell after a successful current-user response', () => {
    expect(resolveAuthBootstrapState({ mounted: true, pending: false, user: { id: 'owner-1' }, error: undefined })).toBe('AUTHENTICATED');
  });

  it('treats a 401 as terminal unauthenticated state', () => {
    expect(resolveAuthBootstrapState({ mounted: true, pending: false, user: undefined, error: new ApiError('expired', 401) })).toBe('UNAUTHENTICATED');
  });

  it('exposes service errors as recoverable errors instead of an infinite loader', () => {
    expect(resolveAuthBootstrapState({ mounted: true, pending: false, user: undefined, error: new ApiError('unreachable', 0) })).toBe('ERROR');
    expect(resolveAuthBootstrapState({ mounted: true, pending: false, user: undefined, error: new Error('server error') })).toBe('ERROR');
  });
});
