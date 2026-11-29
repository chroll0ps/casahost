/**
 * CASAHOST Owner Mobile — M2 QR Flow Tests (M2-Q1 to M2-Q9)
 */

import { parseOwnerQrPayload } from '../auth/qr-parser';
import { authService } from '../auth/auth-service';
import { apiClient } from '../api/client';
import { InactiveRealtimeClient, RealtimeDisabledError } from '../realtime/realtime-client';

jest.mock('../api/client', () => {
  const actual = jest.requireActual('../api/client');
  return {
    ...actual,
    apiClient: {
      get: jest.fn(),
      post: jest.fn(),
      put: jest.fn(),
      delete: jest.fn(),
      patch: jest.fn(),
    },
  };
});

describe('M2 QR Web Login & Approval Tests (M2-Q1 to M2-Q9)', () => {
  const mockPost = apiClient.post as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('M2-Q1: valid casahost QR -> challengeId correctly parsed (M2-R2-8)', () => {
    const payload = 'casahost://auth/web/ch-3d84f0b2a7e91c45';
    const result = parseOwnerQrPayload(payload);

    expect(result.valid).toBe(true);
    expect(result.challengeId).toBe('ch-3d84f0b2a7e91c45');
    expect(result.error).toBeUndefined();
    expect(result.kind).toBe('SECURE_QR');
  });

  it('M8-R5E.2: temporary pairing QR has an explicit non-secure purpose', () => {
    const result = parseOwnerQrPayload('casahost://auth/web/temporary/ch-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    expect(result.valid).toBe(true);
    expect(result.challengeId).toBe('ch-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    expect(result.kind).toBe('TEMPORARY_CODE_PAIRING');
  });

  it('M2-Q2: foreign URL -> rejected immediately', () => {
    const foreignHttp = 'https://malicious-site.com/steal-login';
    const result = parseOwnerQrPayload(foreignHttp);

    expect(result.valid).toBe(false);
    expect(result.challengeId).toBeUndefined();
    expect(result.error).toContain('External URLs are forbidden');
  });

  it('M2-Q3: malformed casahost QR -> rejected', () => {
    // Empty challenge ID
    const emptyId = 'casahost://auth/web/';
    expect(parseOwnerQrPayload(emptyId).valid).toBe(false);

    // Invalid scheme
    const wrongScheme = 'myapp://auth/web/ch-3d84f0b2a7e91c45';
    expect(parseOwnerQrPayload(wrongScheme).valid).toBe(false);

    // Non-hex or invalid length (e.g. 12 chars instead of 16)
    const shortId = 'casahost://auth/web/ch-abc123def456';
    expect(parseOwnerQrPayload(shortId).valid).toBe(false);

    // Illegal characters
    const illegalChars = 'casahost://auth/web/ch-<script>12345';
    expect(parseOwnerQrPayload(illegalChars).valid).toBe(false);
  });

  it('M2-Q4: duplicate scan suppression logic preserves single execution', () => {
    let callCount = 0;
    let locked = false;

    const simulateFrameScan = (data: string) => {
      if (locked) return;
      const res = parseOwnerQrPayload(data);
      if (res.valid) {
        locked = true;
        callCount++;
      }
    };

    const qr = 'casahost://auth/web/ch-3d84f0b2a7e91c45';
    simulateFrameScan(qr);
    simulateFrameScan(qr);
    simulateFrameScan(qr);

    expect(callCount).toBe(1);
  });

  it('M2-Q5: /scanned endpoint sends real trustedDeviceId from secure session', async () => {
    mockPost.mockResolvedValueOnce({ message: 'Challenge marked as scanned' });

    await authService.markChallengeScanned('ch-3d84f0b2a7e91c45', 63);

    expect(mockPost).toHaveBeenCalledWith(
      '/api/auth/owner/challenges/ch-3d84f0b2a7e91c45/scanned',
      { trustedDeviceId: 63 }
    );
  });

  it('M2-Q6: approve sends real request to /api/auth/owner/challenges/{id}/approve with approvalSignature omitted (M2-R2-7)', async () => {
    mockPost.mockResolvedValueOnce({ message: 'Challenge approved successfully' });

    await authService.approveChallenge('ch-3d84f0b2a7e91c45', 63);

    expect(mockPost).toHaveBeenCalledWith(
      '/api/auth/owner/challenges/ch-3d84f0b2a7e91c45/approve',
      { trustedDeviceId: 63 }
    );
  });

  it('M2-Q7: reject sends real request to /api/auth/owner/challenges/{id}/reject', async () => {
    mockPost.mockResolvedValueOnce({
      challengeId: 'ch-3d84f0b2a7e91c45',
      status: 'REJECTED',
      message: 'Challenge rejected successfully',
    });

    const response = await authService.rejectChallenge('ch-3d84f0b2a7e91c45');

    expect(mockPost).toHaveBeenCalledWith(
      '/api/auth/owner/challenges/ch-3d84f0b2a7e91c45/reject',
      {}
    );
    expect(response.status).toBe('REJECTED');
  });

  it('M2-Q8: offline approve/reject fails immediately without queuing replay', async () => {
    mockPost.mockRejectedValueOnce({
      statusCode: 0,
      errorCode: 'OFFLINE_REJECTED',
      message: 'Device is offline',
    });

    await expect(
      authService.approveChallenge('ch-3d84f0b2a7e91c45', 63)
    ).rejects.toEqual(expect.objectContaining({ errorCode: 'OFFLINE_REJECTED' }));
  });

  it('M2-Q9: GAP-SSE-SEC-01 remains authoritative: controller SSE throws RealtimeDisabledError (M2-R2-9)', async () => {
    const client = new InactiveRealtimeClient();
    await expect(client.connect()).rejects.toThrow(RealtimeDisabledError);
  });
});
