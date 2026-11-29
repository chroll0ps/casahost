import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router-dom';

import { queryClient } from './app/query-client';
import { rendererEnvironment } from './app/environment';
import { createApplicationPlatform } from './app/platform';
import { PlatformProvider } from './app/platform-provider';
import { createAppRouter } from './app/routes';
import './styles.css';

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Renderer root element was not found.');
}

const router = createAppRouter();
const platform = createApplicationPlatform(rendererEnvironment, { latencyMs: 250 });

createRoot(rootElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <PlatformProvider platform={platform}>
        <RouterProvider router={router} />
      </PlatformProvider>
    </QueryClientProvider>
  </StrictMode>,
);
