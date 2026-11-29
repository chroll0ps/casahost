import { createHttpClient } from '../api/http-client';
import { createApiRepositories } from '../repositories/api/api-repositories';
import { createMockDatabase, type MockDatabase } from '../repositories/mock/mock-database';
import { createMockRepositories } from '../repositories/mock/mock-repositories';
import { MockScenarioController, type MockScenarioOptions } from '../repositories/mock/mock-scenario';
import type { RepositoryBundle } from '../repositories/repository-bundle';
import { MockRealtimeClient } from '../realtime/mock-realtime-client';
import type { RealtimeClient } from '../realtime/realtime-client';
import { SseRealtimeClient } from '../realtime/sse-realtime-client';
import { createApplicationServices, type ApplicationServices } from '../services/application-services';
import type { RendererEnvironment } from './environment';

export type ApplicationPlatform = {
  readonly repositories: RepositoryBundle;
  readonly services: ApplicationServices;
  readonly realtime: RealtimeClient;
  readonly environment: RendererEnvironment;
  readonly mock?: {
    readonly database: MockDatabase;
    readonly scenario: MockScenarioController;
  };
};

export function createApplicationPlatform(
  environment: RendererEnvironment,
  mockOptions: MockScenarioOptions = {},
): ApplicationPlatform {
  const realtime = environment.enableMockRealtime
    ? new MockRealtimeClient()
    : new SseRealtimeClient(`${environment.apiUrl}/api/realtime/events`);

  if (environment.useMockApi) {
    const database = createMockDatabase();
    const scenario = new MockScenarioController(mockOptions);
    const repositories = createMockRepositories(database, scenario);
    return {
      repositories,
      services: createApplicationServices(repositories),
      realtime,
      environment,
      mock: { database, scenario },
    };
  }

  const repositories = createApiRepositories(createHttpClient({ baseUrl: environment.apiUrl }));
  return { repositories, services: createApplicationServices(repositories), realtime, environment };
}

