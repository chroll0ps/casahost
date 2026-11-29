import { contextBridge, ipcRenderer } from 'electron';

import type { CasahostDesktopApi } from '../shared/desktop-api';
import { IPC_CHANNELS } from '../shared/ipc-contracts';

const casahostDesktop: CasahostDesktopApi = {
  app: {
    getVersion: () => ipcRenderer.invoke(IPC_CHANNELS.appGetVersion) as Promise<string>,
  },
  auth: {
    saveSecureCredential: (credential) =>
      ipcRenderer.invoke(IPC_CHANNELS.authSaveSecureCredential, credential) as Promise<void>,
    getSecureCredential: () =>
      ipcRenderer.invoke(IPC_CHANNELS.authGetSecureCredential) as Promise<string | null>,
    clearSecureCredential: () =>
      ipcRenderer.invoke(IPC_CHANNELS.authClearSecureCredential) as Promise<void>,
  },
  files: {
    saveReport: (request) =>
      ipcRenderer.invoke(IPC_CHANNELS.filesSaveReport, request) as ReturnType<
        CasahostDesktopApi['files']['saveReport']
      >,
  },
  notifications: {
    show: (request) =>
      ipcRenderer.invoke(IPC_CHANNELS.notificationsShow, request) as Promise<void>,
  },
};

contextBridge.exposeInMainWorld('casahostDesktop', Object.freeze(casahostDesktop));
