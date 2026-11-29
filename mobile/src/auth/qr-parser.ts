/**
 * CASAHOST Owner Mobile — QR Payload Parser & Validator
 * 
 * Strict validation of CASAHOST Web Login QR codes.
 * Rejects foreign URLs, invalid schemes, and malformed payloads.
 */

import { QrParseResult } from './types';

const CASAHOST_QR_PREFIX = 'casahost://auth/web/';
const TEMPORARY_PAIRING_SEGMENT = 'temporary/';

/**
 * Validates and extracts the challengeId from a scanned QR payload.
 */
export function parseOwnerQrPayload(payload: string | null | undefined): QrParseResult {
  if (!payload || typeof payload !== 'string') {
    return { valid: false, error: 'Empty QR code payload' };
  }

  const trimmed = payload.trim();

  // Explicitly reject foreign web URLs
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return { valid: false, error: 'Unrecognized QR code: External URLs are forbidden' };
  }

  // Enforce casahost:// scheme and auth/web path
  if (!trimmed.startsWith(CASAHOST_QR_PREFIX)) {
    return { valid: false, error: 'Unrecognized QR code: Not a valid CASAHOST login challenge' };
  }

  let payloadRemainder = trimmed.substring(CASAHOST_QR_PREFIX.length).trim();
  const kind = payloadRemainder.startsWith(TEMPORARY_PAIRING_SEGMENT)
    ? 'TEMPORARY_CODE_PAIRING'
    : 'SECURE_QR';
  if (kind === 'TEMPORARY_CODE_PAIRING') {
    payloadRemainder = payloadRemainder.substring(TEMPORARY_PAIRING_SEGMENT.length).trim();
  }
  const challengeId = payloadRemainder;

  // New challenges carry 128 bits (32 hex chars). Keep parsing the legacy
  // 64-bit shape only for a safe server rejection/upgrade path; the backend
  // never issues or accepts it as a security authority.
  if (!/^ch-(?:[a-fA-F0-9]{32}|[a-fA-F0-9]{16})$/.test(challengeId)) {
    return { valid: false, error: 'Malformed CASAHOST challenge identifier' };
  }

  return {
    valid: true,
    challengeId,
    kind,
  };
}
