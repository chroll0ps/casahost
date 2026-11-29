import { parseOwnerQrPayload } from '../auth/qr-parser';
import { approvalStatusLabel, approvalUserMessage } from '../screens/qr/WebLoginApprovalScreen';
import { qrUserMessage } from '../screens/qr/QrScannerScreen';

describe('M8-R5 QR scanner and approval safety', () => {
  it('accepts only the CASAHOST login scheme and hides parser details from Owners', () => {
    expect(parseOwnerQrPayload('casahost://auth/web/ch-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa').valid).toBe(true);
    expect(parseOwnerQrPayload('https://example.com/login').valid).toBe(false);
    expect(qrUserMessage(new Error('SQL connection details'))).not.toContain('SQL');
  });

  it('keeps approval statuses human and free of technical terminology', () => {
    expect(approvalStatusLabel('APPROVED')).toBe('Approval accepted');
    expect(approvalStatusLabel('CONSUMED')).toBe('Request already used');
    expect(approvalStatusLabel('SCANNED')).toBe('Awaiting your approval');
    expect(approvalUserMessage({ statusCode: 401 })).not.toMatch(/JWT|HTTP|challengeId|signature/i);
  });
});
