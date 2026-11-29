import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { BrowserWindow, dialog } from 'electron';

import type { SaveReportRequest, SaveReportResult } from '../../shared/desktop-api';

const extensionByMimeType = {
  'application/json': 'json',
  'text/csv': 'csv',
  'text/plain': 'txt',
} as const;

export async function saveReport(
  ownerWindow: BrowserWindow,
  request: SaveReportRequest,
): Promise<SaveReportResult> {
  const defaultExtension = extensionByMimeType[request.mimeType ?? 'text/plain'];
  const suppliedExtension = path.extname(request.suggestedName).slice(1).toLowerCase();
  const hasMatchingExtension = suppliedExtension === defaultExtension;
  const fileNameWithoutExtension = suppliedExtension
    ? request.suggestedName.slice(0, -(suppliedExtension.length + 1))
    : request.suggestedName;
  const defaultPath = hasMatchingExtension
    ? request.suggestedName
    : `${fileNameWithoutExtension}.${defaultExtension}`;

  const result = await dialog.showSaveDialog(ownerWindow, {
    title: 'Save CASAHOST report',
    defaultPath,
    filters: [{ name: 'Report', extensions: [defaultExtension] }],
    properties: ['createDirectory', 'showOverwriteConfirmation'],
  });

  if (result.canceled || !result.filePath) {
    return { status: 'cancelled' };
  }

  await writeFile(result.filePath, request.content, { encoding: 'utf8' });
  return { status: 'saved', fileName: path.basename(result.filePath) };
}
