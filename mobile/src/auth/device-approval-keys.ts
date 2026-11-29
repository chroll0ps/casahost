import ReactNativeBiometrics from 'react-native-biometrics';

export const APPROVAL_KEY_ALGORITHM = 'RSA_SHA256' as const;

const nativeBiometrics = new ReactNativeBiometrics({ allowDeviceCredentials: true });

export const approvalKeyProvider = {
  createKeys: () => nativeBiometrics.createKeys(),
  createSignature: (payload: string) => nativeBiometrics.createSignature({
    promptMessage: 'Approve CASAHOST web login',
    payload,
    cancelButtonText: 'Cancel',
  }),
};

export class ApprovalKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ApprovalKeyError';
  }
}

/**
 * Creates (or returns) an OS-keystore-backed RSA-2048 public key.
 * The native module keeps the private key in Keychain/Keystore and never
 * exposes it to JavaScript or the API client.
 */
export async function ensureApprovalPublicKey(): Promise<string> {
  try {
    const result = await approvalKeyProvider.createKeys();
    if (!result.publicKey || typeof result.publicKey !== 'string') {
      throw new ApprovalKeyError('Secure approval key could not be created on this device.');
    }
    return result.publicKey;
  } catch (error) {
    if (error instanceof ApprovalKeyError) throw error;
    throw new ApprovalKeyError('Secure approval key is unavailable on this device.');
  }
}

/**
 * Prompts for local device authentication and signs only the server-issued
 * canonical approval payload. A cancelled prompt fails closed.
 */
export async function signApprovalPayload(payload: string): Promise<string> {
  if (!payload || typeof payload !== 'string') {
    throw new ApprovalKeyError('Approval details are unavailable.');
  }
  try {
    const result = await approvalKeyProvider.createSignature(payload);
    if (!result.success || !result.signature) {
      throw new ApprovalKeyError('Approval was cancelled or could not be verified on this device.');
    }
    return result.signature;
  } catch (error) {
    if (error instanceof ApprovalKeyError) throw error;
    throw new ApprovalKeyError('Approval was cancelled or could not be verified on this device.');
  }
}
