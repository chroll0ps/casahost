import { z } from 'zod';

const rendererEnvironmentSchema = z.object({
  VITE_USE_MOCK_API: z.enum(['true', 'false']).default('true'),
  VITE_ENABLE_MOCK_REALTIME: z.enum(['true', 'false']).default('true'),
  VITE_API_URL: z.string().url().default('http://localhost:8085'),
});

export type RendererEnvironment = {
  readonly useMockApi: boolean;
  readonly enableMockRealtime: boolean;
  readonly apiUrl: string;
};

export function parseRendererEnvironment(
  source: Record<string, string | boolean | undefined>,
): RendererEnvironment {
  const parsed = rendererEnvironmentSchema.parse({
    VITE_USE_MOCK_API: String(source.VITE_USE_MOCK_API ?? 'true'),
    VITE_ENABLE_MOCK_REALTIME: String(source.VITE_ENABLE_MOCK_REALTIME ?? 'true'),
    VITE_API_URL: source.VITE_API_URL ?? 'http://localhost:8085',
  });
  return {
    useMockApi: parsed.VITE_USE_MOCK_API === 'true',
    enableMockRealtime: parsed.VITE_ENABLE_MOCK_REALTIME === 'true',
    apiUrl: parsed.VITE_API_URL,
  };
}

export const rendererEnvironment = parseRendererEnvironment(import.meta.env);

