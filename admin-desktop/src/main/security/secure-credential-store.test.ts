// @vitest-environment node

import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { SecureCredentialStore, type EncryptionProvider } from './secure-credential-store';

const temporaryDirectories: string[] = [];

const testEncryption: EncryptionProvider = {
  isEncryptionAvailable: () => true,
  encryptString: (value) => Buffer.from(`protected:${value}`, 'utf8'),
  decryptString: (value) => value.toString('utf8').replace(/^protected:/u, ''),
};

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true })),
  );
});

describe('SecureCredentialStore', () => {
  it('stores, retrieves, and clears encrypted credential material', async () => {
    const storageDirectory = await mkdtemp(path.join(os.tmpdir(), 'casahost-credentials-'));
    temporaryDirectories.push(storageDirectory);
    const store = new SecureCredentialStore(storageDirectory, testEncryption);

    expect(await store.get()).toBeNull();
    await store.save('session-value');
    expect(await store.get()).toBe('session-value');
    await store.clear();
    expect(await store.get()).toBeNull();
  });

  it('refuses plaintext fallback when protected storage is unavailable', async () => {
    const storageDirectory = await mkdtemp(path.join(os.tmpdir(), 'casahost-credentials-'));
    temporaryDirectories.push(storageDirectory);
    const store = new SecureCredentialStore(storageDirectory, {
      ...testEncryption,
      isEncryptionAvailable: () => false,
    });

    await expect(store.save('session-value')).rejects.toThrow(
      'Protected operating-system credential storage is unavailable.',
    );
  });

  it('refuses Electron basic_text fallback storage', async () => {
    const storageDirectory = await mkdtemp(path.join(os.tmpdir(), 'casahost-credentials-'));
    temporaryDirectories.push(storageDirectory);
    const store = new SecureCredentialStore(storageDirectory, {
      ...testEncryption,
      getSelectedStorageBackend: () => 'basic_text',
    });

    await expect(store.get()).rejects.toThrow(
      'Protected operating-system credential storage is unavailable.',
    );
  });
});
