export type UpdateCoordinator = {
  readonly start: () => void;
  readonly stop: () => void;
};

// Phase 1 defines the lifecycle boundary only. A signed update provider is configured in Phase 24.
export function createUpdateCoordinator(): UpdateCoordinator {
  return {
    start: () => undefined,
    stop: () => undefined,
  };
}

