import { useContext } from 'react';

import { PlatformContext } from '../app/platform-context';
import type { ApplicationPlatform } from '../app/platform';

export function useOptionalApplicationPlatform(): ApplicationPlatform | null {
  return useContext(PlatformContext);
}

export function useApplicationPlatform(): ApplicationPlatform {
  const platform = useContext(PlatformContext);
  if (!platform) throw new Error('Application platform is unavailable outside PlatformProvider.');
  return platform;
}
