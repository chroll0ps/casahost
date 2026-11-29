import { RepositoryError } from '../interfaces';

export type MockFailureMode = 'NONE' | 'NEXT_REQUEST' | 'ALWAYS';

export type MockScenarioOptions = {
  readonly latencyMs?: number;
  readonly failureMode?: MockFailureMode;
  readonly failureMessage?: string;
};

export class MockScenarioController {
  #latencyMs: number;
  #failureMode: MockFailureMode;
  #failureMessage: string;

  constructor(options: MockScenarioOptions = {}) {
    this.#latencyMs = options.latencyMs ?? 0;
    this.#failureMode = options.failureMode ?? 'NONE';
    this.#failureMessage = options.failureMessage ?? 'Simulated mock platform failure.';
  }

  configure(options: MockScenarioOptions): void {
    if (options.latencyMs !== undefined) this.#latencyMs = Math.max(0, options.latencyMs);
    if (options.failureMode !== undefined) this.#failureMode = options.failureMode;
    if (options.failureMessage !== undefined) this.#failureMessage = options.failureMessage;
  }

  async execute<T>(operation: () => T | Promise<T>): Promise<T> {
    if (this.#latencyMs > 0) {
      await new Promise<void>((resolve) => globalThis.setTimeout(resolve, this.#latencyMs));
    }

    if (this.#failureMode !== 'NONE') {
      const failureMode = this.#failureMode;
      if (failureMode === 'NEXT_REQUEST') this.#failureMode = 'NONE';
      throw new RepositoryError('UNAVAILABLE', this.#failureMessage);
    }

    return operation();
  }
}

