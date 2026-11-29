import { ApprovalKeyError, approvalKeyProvider, ensureApprovalPublicKey, signApprovalPayload } from '../auth/device-approval-keys';

describe('M8-R1A device-bound approval keys', () => {
  it('returns only the native keystore public key for enrollment', async () => {
    await expect(ensureApprovalPublicKey()).resolves.toBe('TEST_PUBLIC_KEY');
  });

  it('signs the exact server-issued canonical payload', async () => {
    const canonical = 'casahost:web-login-approval:v1\nchallenge=ch-test\ndevice=7\nkey=abc\nexpires=2026-09-13T12:00\ndecision=APPROVE';
    await expect(signApprovalPayload(canonical)).resolves.toBe('MOCK_SIGNATURE_FOR_UNIT_TEST');
  });

  it('rejects missing approval data before invoking native signing', async () => {
    await expect(signApprovalPayload('')).rejects.toBeInstanceOf(ApprovalKeyError);
  });

  it('maps a cancelled native authentication prompt to a fail-closed error', async () => {
    jest.spyOn(approvalKeyProvider, 'createSignature').mockResolvedValueOnce({ success: false });
    await expect(signApprovalPayload('server-payload')).rejects.toBeInstanceOf(ApprovalKeyError);
    jest.restoreAllMocks();
  });
});
