import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type TrustedRendererSource = {
  readonly developmentServerUrl?: string;
  readonly productionEntryPath: string;
};

export function isTrustedRendererUrl(
  candidateUrl: string,
  source: TrustedRendererSource,
): boolean {
  try {
    const candidate = new URL(candidateUrl);

    if (source.developmentServerUrl) {
      const developmentServer = new URL(source.developmentServerUrl);
      if (candidate.origin === developmentServer.origin) {
        return true;
      }
    }

    if (candidate.protocol !== 'file:') {
      return false;
    }

    return (
      path.normalize(fileURLToPath(candidate)) === path.normalize(source.productionEntryPath)
    );
  } catch {
    return false;
  }
}

