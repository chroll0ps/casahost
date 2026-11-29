// @vitest-environment node

import { describe, expect, it } from 'vitest';

import {
  saveReportRequestSchema,
  secureCredentialSchema,
  showNotificationRequestSchema,
} from './ipc-contracts';

describe('desktop IPC payload contracts', () => {
  it('accepts bounded native capability payloads', () => {
    expect(secureCredentialSchema.parse('opaque-session-credential')).toBe(
      'opaque-session-credential',
    );
    expect(
      saveReportRequestSchema.parse({
        suggestedName: 'operations-report',
        content: 'report content',
        mimeType: 'text/plain',
      }),
    ).toMatchObject({ suggestedName: 'operations-report' });
    expect(
      showNotificationRequestSchema.parse({ title: 'CASAHOST', body: 'Deployment ready.' }),
    ).toMatchObject({ title: 'CASAHOST' });
  });

  it('rejects unexpected fields, invalid file names, and oversized values', () => {
    expect(() =>
      saveReportRequestSchema.parse({
        suggestedName: '../report.txt',
        content: 'unsafe',
      }),
    ).toThrow();
    expect(() =>
      showNotificationRequestSchema.parse({
        title: 'CASAHOST',
        body: 'Deployment ready.',
        arbitraryChannel: 'not-allowed',
      }),
    ).toThrow();
    expect(() => secureCredentialSchema.parse('x'.repeat(16_385))).toThrow();
  });
});

