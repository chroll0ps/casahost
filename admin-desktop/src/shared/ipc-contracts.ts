import { z } from 'zod';

export const IPC_CHANNELS = {
  appGetVersion: 'casahost:app:get-version',
  authSaveSecureCredential: 'casahost:auth:save-secure-credential',
  authGetSecureCredential: 'casahost:auth:get-secure-credential',
  authClearSecureCredential: 'casahost:auth:clear-secure-credential',
  filesSaveReport: 'casahost:files:save-report',
  notificationsShow: 'casahost:notifications:show',
} as const;

export const secureCredentialSchema = z
  .string()
  .min(1, 'Credential cannot be empty.')
  .max(16_384, 'Credential is too large.');

export const saveReportRequestSchema = z
  .object({
    suggestedName: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .refine((name) => !/[\\/:*?"<>|]/u.test(name), 'File name contains invalid characters.'),
    content: z.string().max(10 * 1024 * 1024, 'Report exceeds the 10 MB limit.'),
    mimeType: z.enum(['application/json', 'text/csv', 'text/plain']).optional(),
  })
  .strict();

export const showNotificationRequestSchema = z
  .object({
    title: z.string().trim().min(1).max(80),
    body: z.string().trim().min(1).max(500),
  })
  .strict();

