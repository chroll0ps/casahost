// @vitest-environment node

import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

import { isTrustedRendererUrl } from './trusted-renderer';

const productionEntryPath = path.resolve('dist/renderer/main_window/index.html');

describe('trusted renderer URL policy', () => {
  it('accepts only the configured production entry', () => {
    expect(
      isTrustedRendererUrl(pathToFileURL(productionEntryPath).toString(), {
        productionEntryPath,
      }),
    ).toBe(true);
    expect(
      isTrustedRendererUrl(pathToFileURL(path.resolve('dist/untrusted.html')).toString(), {
        productionEntryPath,
      }),
    ).toBe(false);
  });

  it('accepts the configured development origin and rejects external origins', () => {
    const source = {
      productionEntryPath,
      developmentServerUrl: 'http://localhost:5173',
    };
    expect(isTrustedRendererUrl('http://localhost:5173/admin/login', source)).toBe(true);
    expect(isTrustedRendererUrl('https://example.com/admin/login', source)).toBe(false);
    expect(isTrustedRendererUrl('not a URL', source)).toBe(false);
  });
});

