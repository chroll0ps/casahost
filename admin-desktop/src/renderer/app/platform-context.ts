import { createContext } from 'react';

import type { ApplicationPlatform } from './platform';

export const PlatformContext = createContext<ApplicationPlatform | null>(null);

