/**
 * CASAHOST Owner Mobile — Local Unlock PIN & Cryptographic Verifier Service
 * 
 * Implements hardware-backed local gate protection.
 *
 * New enrollments use a device-bound HMAC-SHA-256 verifier.  The random
 * device secret is kept in SecureStore (Keychain/Keystore) and the PIN is
 * never persisted.  This keeps the local gate cryptographically bound to
 * this installation without putting a deliberately multi-second KDF on the
 * sixth-key hot path.
 *
 * Existing installations may still have the original PBKDF2 verifier.  A
 * successful legacy verification is upgraded in-place to the device-bound
 * verifier; an incorrect PIN can never trigger migration.
 * 
 * Strict fail-closed policy: on any failure, throws LocalPinKdfUnavailableError.
 * Fast hash fallback is strictly prohibited.
 * Raw PIN is NEVER persisted.
 */

import * as Crypto from 'expo-crypto';
import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { hmac } from '@noble/hashes/hmac.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { secureStorage } from './secure-storage';

const LOCAL_PIN_VERIFIER_PREFIX = 'hmac-v1:';
const LOCAL_PIN_DEVICE_SECRET_BYTES = 32;
const LOCAL_PIN_HMAC_CONTEXT = 'casahost:mobile-local-pin:v1|';

/**
 * SecureStore is deliberately kept off the sixth-digit hot path.  The
 * verifier and device-bound secret are read together during auth hydration
 * (or when the unlock screen mounts), then held only in memory for the
 * lifetime of the current process.  The raw PIN is never part of this
 * material and the cache is cleared whenever the local credential changes.
 */
type LocalPinMaterial = {
  verifier: string | null;
  deviceSecret: string | null;
  legacySalt: string | null;
  storageRevision: number;
};

let localPinMaterialCache: LocalPinMaterial | null = null;
let localPinMaterialLoad: Promise<LocalPinMaterial> | null = null;

export const LOCAL_PIN_KDF_CONFIG = {
  status: 'LEGACY_MIGRATION_ONLY',
  library: '@noble/hashes',
  algorithm: 'PBKDF2-HMAC-SHA256',
  iterations: 100_000,
  derivedKeyBits: 256,
  saltBytes: 16,
} as const;

export const LOCAL_PIN_VERIFIER_CONFIG = {
  version: 'hmac-v1',
  algorithm: 'HMAC-SHA-256',
  deviceSecretBytes: LOCAL_PIN_DEVICE_SECRET_BYTES,
} as const;

export class LocalPinKdfUnavailableError extends Error {
  constructor(reason?: string) {
    super(
      `[SECURITY] Local PIN derivation failed: ${reason || 'KDF execution failed'}. Raw SHA-256 fallback is strictly prohibited.`
    );
    this.name = 'LocalPinKdfUnavailableError';
  }
}

/**
 * Generates a 16-byte cryptographically secure random salt string in hex format.
 */
export async function generatePinSalt(): Promise<string> {
  const bytes = await Crypto.getRandomBytesAsync(LOCAL_PIN_KDF_CONFIG.saltBytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Derives a 256-bit cryptographic verifier using slow PBKDF2-HMAC-SHA256 (100,000 iterations).
 * Executes asynchronously via @noble/hashes pbkdf2Async.
 * 
 * Strict fail-closed policy: on any failure, throws LocalPinKdfUnavailableError.
 * Fast hash fallback is strictly prohibited.
 */
export async function derivePinVerifier(pin: string, saltHex: string): Promise<string> {
  if (!/^\d{6}$/.test(pin)) {
    throw new Error('Local PIN must be exactly 6 digits');
  }
  if (!saltHex || saltHex.length < 32) {
    throw new Error('Invalid cryptographic salt length');
  }

  try {
    const derivedBytes = await pbkdf2Async(sha256, pin, saltHex, {
      c: LOCAL_PIN_KDF_CONFIG.iterations,
      dkLen: LOCAL_PIN_KDF_CONFIG.derivedKeyBits / 8, // 32 bytes = 256 bits
    });
    return bytesToHex(derivedBytes);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unknown KDF error';
    throw new LocalPinKdfUnavailableError(msg);
  }
}

function hexToBytes(value: string): Uint8Array | null {
  if (!/^[0-9a-f]+$/i.test(value) || value.length % 2 !== 0) return null;
  const bytes = new Uint8Array(value.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

function deriveDeviceBoundVerifier(pin: string, deviceSecretHex: string): string | null {
  const secret = hexToBytes(deviceSecretHex);
  if (!secret || secret.length !== LOCAL_PIN_DEVICE_SECRET_BYTES) return null;
  const mac = hmac(sha256, secret, utf8ToBytes(`${LOCAL_PIN_HMAC_CONTEXT}${pin}`));
  return `${LOCAL_PIN_VERIFIER_PREFIX}${bytesToHex(mac)}`;
}

async function createDeviceBoundVerifier(pin: string): Promise<{ verifier: string; deviceSecret: string }> {
  const secretBytes = await Crypto.getRandomBytesAsync(LOCAL_PIN_DEVICE_SECRET_BYTES);
  const secretHex = bytesToHex(secretBytes);
  const verifier = deriveDeviceBoundVerifier(pin, secretHex);
  if (!verifier) throw new LocalPinKdfUnavailableError('Invalid device secret');
  await secureStorage.setItem('local_pin_device_secret', secretHex);
  return { verifier, deviceSecret: secretHex };
}

async function loadLocalPinMaterial(): Promise<LocalPinMaterial> {
  const currentRevision = secureStorage.getRevision();
  if (localPinMaterialCache && localPinMaterialCache.storageRevision === currentRevision) {
    return localPinMaterialCache;
  }
  if (!localPinMaterialLoad) {
    const loadRevision = currentRevision;
    // These values are independent; load them in parallel during the
    // non-interactive hydration phase.
    localPinMaterialLoad = Promise.all([
      secureStorage.getItem('local_pin_verifier'),
      secureStorage.getItem('local_pin_device_secret'),
      secureStorage.getItem('local_pin_salt'),
    ]).then(([verifier, deviceSecret, legacySalt]) => {
      const material = { verifier, deviceSecret, legacySalt, storageRevision: loadRevision };
      localPinMaterialCache = material;
      return material;
    }).finally(() => {
      localPinMaterialLoad = null;
    });
  }
  return localPinMaterialLoad;
}

/** Preloads the local verifier without doing any network work. */
export async function preloadLocalUnlockMaterial(): Promise<boolean> {
  const material = await loadLocalPinMaterial();
  return Boolean(material.verifier);
}

/**
 * Enrolls a local unlock PIN in SecureStore.
 * 
 * Validates 6-digit geometry.
 * Enrolls a device-bound verifier using a random SecureStore-held secret.
 * Raw PIN is NEVER persisted.
 */
export async function setLocalUnlockPin(pin: string): Promise<void> {
  if (!/^\d{6}$/.test(pin)) {
    throw new Error('Local unlock PIN must be exactly 6 digits');
  }

  const { verifier, deviceSecret } = await createDeviceBoundVerifier(pin);
  await secureStorage.setItem('local_pin_verifier', verifier);
  // Keep a fresh legacy salt marker for backwards-compatible diagnostics and
  // clean migration of installations created by older builds. It is not used
  // by the v1 HMAC verifier and contains no PIN-derived material.
  const legacySalt = await generatePinSalt();
  await secureStorage.setItem('local_pin_salt', legacySalt);
  localPinMaterialCache = { verifier, deviceSecret, legacySalt, storageRevision: secureStorage.getRevision() };
}

/**
 * Validates the local PIN without a network request.  Legacy PBKDF2 rows are
 * accepted only for migration after a successful match.
 */
export async function verifyLocalUnlockPin(pin: string): Promise<boolean> {
  if (!/^\d{6}$/.test(pin)) {
    return false;
  }

  const material = await loadLocalPinMaterial();
  const storedVerifier = material.verifier;
  const deviceSecret = material.deviceSecret;

  if (!storedVerifier) {
    if (__DEV__) {
      console.log('[M2-IOS] verifyLocalUnlockPin failed: missing salt or verifier in SecureStore');
    }
    return false;
  }

  if (storedVerifier.startsWith(LOCAL_PIN_VERIFIER_PREFIX) && deviceSecret) {
    const computedVerifier = deriveDeviceBoundVerifier(pin, deviceSecret);
    return computedVerifier !== null && constantTimeEqual(computedVerifier, storedVerifier);
  }

  const salt = material.legacySalt;
  if (!salt) return false;
  try {
    const computedVerifier = await derivePinVerifier(pin, salt);
    const matched = constantTimeEqual(computedVerifier, storedVerifier);
    if (matched) {
      // Upgrade only after a correct legacy match.  If SecureStore is
      // unavailable, retain the legacy row and fail closed for this attempt.
      try {
        const { verifier: upgradedVerifier, deviceSecret: upgradedSecret } = await createDeviceBoundVerifier(pin);
        await secureStorage.setItem('local_pin_verifier', upgradedVerifier);
        await secureStorage.deleteItem('local_pin_salt');
        localPinMaterialCache = {
          verifier: upgradedVerifier,
          deviceSecret: upgradedSecret,
          legacySalt: null,
          storageRevision: secureStorage.getRevision(),
        };
      } catch {
        // Keep the valid legacy verifier for a later migration attempt.
      }
    }
    return matched;
  } catch {
    if (__DEV__) {
      console.log('[M2-IOS] verifyLocalUnlockPin error during derivation');
    }
    // On derivation failure, fail closed
    return false;
  }
}

/**
 * Checks if a local unlock PIN has been enrolled on this device.
 */
export async function hasEnrolledLocalPin(): Promise<boolean> {
  const material = await loadLocalPinMaterial();
  return material.verifier !== null && material.verifier.length > 0;
}

/**
 * Clears all local unlock PIN credentials from SecureStore.
 */
export async function clearLocalUnlockPin(): Promise<void> {
  await secureStorage.deleteItem('local_pin_salt');
  await secureStorage.deleteItem('local_pin_verifier');
  await secureStorage.deleteItem('local_pin_device_secret');
  localPinMaterialCache = null;
}
