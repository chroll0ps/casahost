import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export type EncryptionProvider = {
  readonly isEncryptionAvailable: () => boolean;
  readonly getSelectedStorageBackend?: () => string;
  readonly encryptString: (value: string) => Buffer;
  readonly decryptString: (value: Buffer) => string;
};

export class SecureCredentialStore {
  readonly #credentialFilePath: string;
  readonly #encryption: EncryptionProvider;

  constructor(storageDirectory: string, encryption: EncryptionProvider) {
    this.#credentialFilePath = path.join(storageDirectory, 'session-credential.bin');
    this.#encryption = encryption;
  }

  async save(credential: string): Promise<void> {
    this.#assertEncryptionAvailable();
    const encryptedCredential = this.#encryption.encryptString(credential);
    await mkdir(path.dirname(this.#credentialFilePath), { recursive: true });
    await writeFile(this.#credentialFilePath, encryptedCredential, { mode: 0o600 });
  }

  async get(): Promise<string | null> {
    this.#assertEncryptionAvailable();

    try {
      const encryptedCredential = await readFile(this.#credentialFilePath);
      return this.#encryption.decryptString(encryptedCredential);
    } catch (error: unknown) {
      if (isNodeError(error) && error.code === 'ENOENT') {
        return null;
      }
      throw error;
    }
  }

  async clear(): Promise<void> {
    await rm(this.#credentialFilePath, { force: true });
  }

  #assertEncryptionAvailable(): void {
    if (
      !this.#encryption.isEncryptionAvailable() ||
      this.#encryption.getSelectedStorageBackend?.() === 'basic_text'
    ) {
      throw new Error('Protected operating-system credential storage is unavailable.');
    }
  }
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error;
}
