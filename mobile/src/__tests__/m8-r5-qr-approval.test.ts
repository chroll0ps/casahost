import { authService } from '../auth/auth-service';
import { parseOwnerQrPayload } from '../auth/qr-parser';
import { apiClient } from '../api/client';
import { approvalStatusLabel, approvalUserMessage } from '../screens/qr/WebLoginApprovalScreen';
import { qrUserMessage } from '../screens/qr/QrScannerScreen';

jest.mock('../api/client', () => {
  const actual = jest.requireActual('../api/client');
  return {
    ...actual,
    apiClient: {
      get: jest.fn(),
      post: jest.fn(),
      put: jest.fn(),
      patch: jest.fn(),
      delete: jest.fn(),
    },
  };
});

describe('M8-R5 secure QR scanner and approval contract', () => {
  const mockGet = apiClient.get as jest.Mock;
  const mockPost = apiClient.post as jest.Mock;

  beforeEach(() => jest.clearAllMocks());

  it('accepts only the strict CASAHOST login QR format', () => {
    expect(parseOwnerQrPayload('casahost://auth/web/ch-3d84f0b2a7e91c45').valid).toBe(true);
    expect(parseOwnerQrPayload('https://example.test/login').valid).toBe(false);
  });

  it('loads the authoritative approval preview without exposing a client-built payload', async () => {
    mockGet.mockResolvedValueOnce({
      challengeId: 'ch-3d84f0b2a7e91c45',
      status: 'SCANNED',
      expiresAt: '2026-09-13T20:00:00Z',
      trustedDeviceId: 7,
      approvalKeyId: 'key-1',
      approvalPayload: 'server-canonical-payload',
    });

    await expect(authService.getChallengePreview('ch-3d84f0b2a7e91c45')).resolves.toEqual(expect.objectContaining({ status: 'SCANNED' }));
    expect(mockGet).toHaveBeenCalledWith('/api/auth/owner/challenges/ch-3d84f0b2a7e91c45/preview');
  });

  it('sends the signed server payload and trusted device for approval', async () => {
    mockPost.mockResolvedValueOnce({ message: 'Challenge approved successfully' });

    await authService.approveChallenge('ch-3d84f0b2a7e91c45', 7, 'server-canonical-payload', 'native-signature');

    expect(mockPost).toHaveBeenCalledWith(
      '/api/auth/owner/challenges/ch-3d84f0b2a7e91c45/approve',
      { trustedDeviceId: 7, approvalPayload: 'server-canonical-payload', signature: 'native-signature' },
    );
  });

  it('humanizes terminal states and keeps transport details out of owner messages', () => {
    expect(approvalStatusLabel('APPROVED')).toBe('Approval accepted');
    expect(approvalStatusLabel('EXPIRED')).toBe('Request expired');
    expect(approvalUserMessage({ statusCode: 500 })).toBe('This login request is no longer available.');
    expect(approvalUserMessage({ statusCode: 503, errorCode: 'APPROVAL_KEY_UNAVAILABLE' }))
      .toBe('Secure approval isn’t available in this build.');
    expect(qrUserMessage({ statusCode: 429 })).toContain('Too many attempts');
    expect(approvalUserMessage({ statusCode: 401 })).not.toMatch(/JWT|HTTP|challengeId|signature/i);
  });

  it('distinguishes an unavailable native approval key from an invalid login request', () => {
    expect(qrUserMessage({ statusCode: 503, errorCode: 'APPROVAL_KEY_UNAVAILABLE' }))
      .toBe('Secure approval isn’t available in this build.');
    expect(qrUserMessage({ errorCode: 'UNTRUSTED_DEVICE' }))
      .toBe('This device is no longer enrolled for secure approval.');
  });
});
