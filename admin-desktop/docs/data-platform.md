# CASAHOST frontend data platform

Phase 4 establishes a backend-independent application boundary:

```text
React page
  → feature query hook
    → TanStack Query
      → application service
        → repository interface
          ├─ mock repository
          └─ API repository
```

Pages must never import arrays from `repositories/mock`. Mock records are held by one shared
in-memory database so entities and assignments stay consistent across feature repositories.

## Repository contracts

The platform exposes contracts for authentication, dashboard, houses, rooms, plans, device
catalog, physical inventory, installed device instances, device policies, users, credentials, and
audit events. List operations use explicit page/filter inputs and return `PageResult<T>`.

Repository failures use `RepositoryError` with stable codes such as `NOT_FOUND`, `CONFLICT`,
`UNAVAILABLE`, and `NOT_CONFIGURED`. UI layers should map these codes to user-facing states rather
than inspecting transport-specific errors.

## Platform selection

`createApplicationPlatform()` is the composition root. `VITE_USE_MOCK_API=true` creates the shared
mock database, deterministic scenario controller, mock repositories, and application services.
Setting it to false creates API-shaped implementations with the same contracts. Until Phase 17,
API methods fail explicitly with `NOT_CONFIGURED`; they do not issue partial or accidental network
requests.

`VITE_ENABLE_MOCK_REALTIME=true` selects `MockRealtimeClient`. Otherwise an `SseRealtimeClient`
boundary is created, but transport connection remains deliberately disabled until Phase 18.
Electron never connects to MQTT.

## Mock scenarios

The scenario controller supports configurable latency and deterministic `NEXT_REQUEST` or `ALWAYS`
failure modes. These are development/test controls, not random production behavior. The shared mock
database supports pagination, search, filters, mutations, duplicate conflicts, missing records,
session lifecycle, and cross-property device-allocation validation.

## Query ownership

Structured keys live in `app/query-keys.ts`. Feature hooks in `hooks/use-platform-queries.ts` use
TanStack Query for backend-shaped state. Zustand is not used for houses, rooms, devices, users,
inventory, alerts, or other server state.

