# CASAHOST Admin Desktop

Production-oriented Electron foundation for CASAHOST administrative operations. The existing
`frontend/` Next.js application and `backend/` Spring Boot service remain separate applications.

## Desktop architecture

```text
Electron main process
  -> validated, explicit IPC handlers
  -> protected OS credential storage / native dialogs / notifications
  -> sandboxed typed preload bridge
    -> React renderer
      -> React Router route skeletons
      -> TanStack Query provider
```

The renderer never connects directly to PostgreSQL, Supabase tables, MQTT brokers, gateways, or
smart-home devices. Future network access must go through the Spring Boot API.

## Domain architecture

The Phase 3 domain vocabulary lives in `src/renderer/types/domain/`. It keeps supported device
models, physical inventory, installed instances, property/room allocation, capabilities, and user
permissions as separate concepts with branded identifiers. See [`docs/domain-model.md`](docs/domain-model.md)
for the equipment lifecycle, command risk model, and future permission-resolution hierarchy.

The repository/service/mock platform is documented in [`docs/data-platform.md`](docs/data-platform.md).
It provides equivalent mock and API repository contracts selected through `VITE_USE_MOCK_API`,
structured TanStack Query keys, and mock/SSE realtime boundaries.

## Electron security contract

Every application window uses `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`,
web security, and no insecure mixed content. New windows, webviews, arbitrary navigation, and all
browser permission requests are denied. Production DevTools are disabled.

The preload exposes only `window.casahostDesktop` with these capabilities:

```text
app.getVersion()
auth.saveSecureCredential()
auth.getSecureCredential()
auth.clearSecureCredential()
files.saveReport()
notifications.show()
```

The renderer never receives `ipcRenderer`, `fs`, `shell`, `process`, or a generic IPC method.
Every payload is strictly validated in the main process, and IPC calls are accepted only from the
configured CASAHOST renderer entry. Credentials use Electron `safeStorage` and are rejected when
protected OS encryption is unavailable; plaintext fallback is not allowed. Report export uses a
native save dialog, so the renderer cannot choose arbitrary filesystem paths.

## Requirements

- Node.js 22 or a compatible active LTS release
- npm 11+

## Commands

```bash
npm install
npm start
npm run typecheck
npm run lint
npm test
npm run build
npm run test:e2e
```

`npm start` launches Electron Forge with Vite development servers. `npm run build` creates an
unpublished Electron package under `out/`; release installers are intentionally deferred to the
packaging phase.

## Environment contract

Copy `.env.example` to `.env` and adjust only non-secret renderer configuration:

```env
VITE_USE_MOCK_API=true
VITE_ENABLE_MOCK_REALTIME=true
VITE_API_URL=http://localhost:8080
```

Every variable prefixed with `VITE_` is compiled into renderer code and is visible to application
users. Never place database credentials, service-role keys, MQTT credentials, JWT signing secrets,
device secrets, or any other sensitive value in a `VITE_*` variable.

## Current phase boundary

Phase 4 includes the secure Electron runtime, design system, route placeholders, explicit domain
types, repository contracts, application services, a deterministic mock platform, API repository
skeletons, and realtime abstractions. Real API integration, business screens, permission-resolution
logic, real credentials, and updater transport remain intentionally deferred.
