import type { ReactNode } from 'react';

import type { ApplicationPlatform } from './platform';
import { PlatformContext } from './platform-context';

export function PlatformProvider({
  platform,
  children,
}: {
  readonly platform: ApplicationPlatform;
  readonly children: ReactNode;
}) {
  return <PlatformContext.Provider value={platform}>{children}</PlatformContext.Provider>;
}

