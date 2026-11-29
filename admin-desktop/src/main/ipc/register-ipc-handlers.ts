import path from 'node:path';
import { app, BrowserWindow, ipcMain, safeStorage, type IpcMainInvokeEvent } from 'electron';

import { saveReport } from '../native/report-file-service';
import { showNativeNotification } from '../native/notification-service';
import { SecureCredentialStore } from '../security/secure-credential-store';
import {
  isTrustedRendererUrl,
  type TrustedRendererSource,
} from '../security/trusted-renderer';
import {
  IPC_CHANNELS,
  saveReportRequestSchema,
  secureCredentialSchema,
  showNotificationRequestSchema,
} from '../../shared/ipc-contracts';

type RegisterIpcHandlersOptions = {
  readonly trustedRendererSource: TrustedRendererSource;
};

export function registerIpcHandlers({
  trustedRendererSource,
}: RegisterIpcHandlersOptions): () => void {
  const credentialStore = new SecureCredentialStore(
    path.join(app.getPath('userData'), 'secure'),
    safeStorage,
  );

  ipcMain.handle(IPC_CHANNELS.appGetVersion, (event) => {
    assertTrustedSender(event, trustedRendererSource);
    return app.getVersion();
  });

  ipcMain.handle(IPC_CHANNELS.authSaveSecureCredential, async (event, payload: unknown) => {
    assertTrustedSender(event, trustedRendererSource);
    await credentialStore.save(secureCredentialSchema.parse(payload));
  });

  ipcMain.handle(IPC_CHANNELS.authGetSecureCredential, async (event) => {
    assertTrustedSender(event, trustedRendererSource);
    return credentialStore.get();
  });

  ipcMain.handle(IPC_CHANNELS.authClearSecureCredential, async (event) => {
    assertTrustedSender(event, trustedRendererSource);
    await credentialStore.clear();
  });

  ipcMain.handle(IPC_CHANNELS.filesSaveReport, async (event, payload: unknown) => {
    assertTrustedSender(event, trustedRendererSource);
    const ownerWindow = BrowserWindow.fromWebContents(event.sender);
    if (!ownerWindow) {
      throw new Error('The report dialog requires an application window.');
    }
    return saveReport(ownerWindow, saveReportRequestSchema.parse(payload));
  });

  ipcMain.handle(IPC_CHANNELS.notificationsShow, (event, payload: unknown) => {
    assertTrustedSender(event, trustedRendererSource);
    showNativeNotification(showNotificationRequestSchema.parse(payload));
  });

  return () => {
    for (const channel of Object.values(IPC_CHANNELS)) {
      ipcMain.removeHandler(channel);
    }
  };
}

function assertTrustedSender(
  event: IpcMainInvokeEvent,
  trustedRendererSource: TrustedRendererSource,
): void {
  const senderUrl = event.senderFrame?.url;
  if (!senderUrl || !isTrustedRendererUrl(senderUrl, trustedRendererSource)) {
    throw new Error('IPC request rejected: untrusted renderer.');
  }
}

