import { authService } from '../auth/auth-service';
import { apiClient } from '../api/client';

jest.mock('../api/client', () => ({
  apiClient: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
    patch: jest.fn(),
  },
}));

describe('M8-R5E temporary web sign-in code contract', () => {
  const post = apiClient.post as jest.Mock;
  const get = apiClient.get as jest.Mock;

  beforeEach(() => jest.clearAllMocks());

  it('initializes a challenge explicitly in temporary-code mode', async () => {
    post.mockResolvedValueOnce({ challengeId: 'ch-temp', qrPayload: 'casahost://auth/web/ch-temp', browserToken: 'browser-only', expiresAt: '2026-09-13T23:10:00Z' });
    await authService.initTemporaryCodeChallenge();
    expect(post).toHaveBeenCalledWith('/api/auth/owner/challenges', { mode: 'TEMPORARY_CODE' });
  });

  it('binds, generates, and reads status through the challenge-scoped endpoints', async () => {
    post.mockResolvedValueOnce({ message: 'connected' }).mockResolvedValueOnce({ challengeId: 'ch-temp', code: '00428173', expiresAt: '2026-09-13T23:10:00Z', validitySeconds: 120, status: 'ACTIVE' });
    get.mockResolvedValueOnce({ challengeId: 'ch-temp', status: 'ACTIVE', expiresAt: '2026-09-13T23:10:00Z', validitySeconds: 120 });
    await authService.bindTemporaryCodeChallenge('ch-temp', 7);
    const generated = await authService.generateTemporaryCode('ch-temp', 120);
    const status = await authService.getTemporaryCodeStatus('ch-temp');
    expect(post).toHaveBeenNthCalledWith(1, '/api/auth/owner/challenges/ch-temp/temporary-code/bind', { trustedDeviceId: 7 });
    expect(post).toHaveBeenNthCalledWith(2, '/api/auth/owner/challenges/ch-temp/temporary-code', { validitySeconds: 120 });
    expect(generated.code).toBe('00428173');
    expect(status.status).toBe('ACTIVE');
  });

  it('offers only the server capability flag', async () => {
    get.mockResolvedValueOnce({ temporaryCodeEnabled: true });
    await expect(authService.getWebLoginCapabilities()).resolves.toEqual({ temporaryCodeEnabled: true });
    expect(get).toHaveBeenCalledWith('/api/auth/owner/web-login/capabilities');
  });
});
