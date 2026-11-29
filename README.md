<div align="center">

<img src="admin-desktop/src/renderer/assets/casahost-favicon.svg" alt="CASAHOST Brand Mark" width="84" height="84" />

# CASAHOST

**Enterprise Property Operations, Multi-Surface Smart-Home Control, Edge IoT Orchestration & Advisory Intelligence Platform**

<p>
  <a href="#platform-overview">Overview</a> &nbsp;&bull;&nbsp;
  <a href="#system-architecture">Architecture</a> &nbsp;&bull;&nbsp;
  <a href="#technology-stack">Tech Stack &amp; Icons</a> &nbsp;&bull;&nbsp;
  <a href="#quick-start">Quick Start</a> &nbsp;&bull;&nbsp;
  <a href="#iot-simulations">IoT Simulations</a> &nbsp;&bull;&nbsp;
  <a href="#api-testing">API &amp; Test Tools</a> &nbsp;&bull;&nbsp;
  <a href="#automated-tests">Tests</a> &nbsp;&bull;&nbsp;
  <a href="#observability">Observability</a>
</p>

<!-- Core Control Plane & Client Surfaces -->
<p>
  <img src="https://img.shields.io/badge/Java-17-ED8B00?style=for-the-badge&logo=openjdk&logoColor=white" alt="Java 17" />
  <img src="https://img.shields.io/badge/Spring%20Boot-3.3.1-6DB33F?style=for-the-badge&logo=springboot&logoColor=white" alt="Spring Boot 3.3.1" />
  <img src="https://img.shields.io/badge/PostgreSQL-Supabase-336791?style=for-the-badge&logo=postgresql&logoColor=white" alt="PostgreSQL & Supabase" />
  <img src="https://img.shields.io/badge/Flyway-35%20Migrations-CC0200?style=for-the-badge&logo=flyway&logoColor=white" alt="Flyway 35 Migrations" />
  <img src="https://img.shields.io/badge/Electron-35.7.5-47848F?style=for-the-badge&logo=electron&logoColor=white" alt="Electron 35.7.5" />
  <img src="https://img.shields.io/badge/Next.js-16.3.1-000000?style=for-the-badge&logo=nextdotjs&logoColor=white" alt="Next.js 16.3.1" />
  <img src="https://img.shields.io/badge/Expo-SDK%2057-000020?style=for-the-badge&logo=expo&logoColor=white" alt="Expo SDK 57" />
</p>

<!-- Intelligence, Edge IoT & Observability -->
<p>
  <img src="https://img.shields.io/badge/Python-3.12+-3776AB?style=for-the-badge&logo=python&logoColor=white" alt="Python 3.12+" />
  <img src="https://img.shields.io/badge/FastAPI-0.115.6-009688?style=for-the-badge&logo=fastapi&logoColor=white" alt="FastAPI 0.115.6" />
  <img src="https://img.shields.io/badge/LangGraph-1.2.11-FF5A0A?style=for-the-badge&logo=langchain&logoColor=white" alt="LangGraph 1.2.11" />
  <img src="https://img.shields.io/badge/HiveMQ-MQTT%20TLS%208883-FFC000?style=for-the-badge&logo=hivemq&logoColor=black" alt="HiveMQ MQTT TLS" />
  <img src="https://img.shields.io/badge/Node--RED-5.0.4-8F0000?style=for-the-badge&logo=nodered&logoColor=white" alt="Node-RED 5.0.4" />
  <img src="https://img.shields.io/badge/ESP32-Wokwi%20%26%20Velxio-E7352C?style=for-the-badge&logo=espressif&logoColor=white" alt="ESP32 Wokwi & Velxio" />
  <img src="https://img.shields.io/badge/Grafana%20%2B%20Prometheus-Observability-F46800?style=for-the-badge&logo=grafana&logoColor=white" alt="Grafana and Prometheus" />
</p>

<br />

</div>

---

<a id="platform-overview"></a>

## ✨ Platform Overview

**CASAHOST** is an enterprise-grade, multi-surface smart-home and luxury-property management platform. It unifies property onboarding, serialized hardware inventory, fine-grained capability permissions, closed-loop MQTT hardware actuation, guest access credentials (`PIN` & `QR`), advisory ML recommendations, and a multilingual generative Owner assistant (**English, French, Arabic, and Moroccan Darija**) behind a single authoritative **Spring Boot Control Plane**.

| Surface / Module | Directory | Audience | Core Technologies | Default Port / Transport |
| :--- | :--- | :--- | :--- | :--- |
| **Control Plane API** | [`backend/`](backend/) | All Surfaces & Services | Java 17, Spring Boot `3.3.1`, JPA, Flyway, Paho MQTT | `:8085` (REST / SSE / MQTT TLS) |
| **Admin Desktop** | [`admin-desktop/`](admin-desktop/) | Super, Ops & Tech Admins | Electron `35.7.5`, Forge `7.11`, Vite `7`, React `19` | Desktop App (`safeStorage` IPC) |
| **Owner Web Portal** | [`frontend-v2/`](frontend-v2/) | Property & VIP Owners | Next.js `16.3.1`, React `19`, Tailwind v4, ECharts `6` | `:3000` (Cookie + CSRF + SSE) |
| **Owner Mobile App** | [`mobile/`](mobile/) | Owners & Mobile Pairing | React Native `0.86`, Expo `~57`, Three.js / `expo-gl` | `:8081` (Metro / Bearer + Biometrics) |
| **ML & AI Gateway** | [`ml/`](ml/) | Private Advisory & Assistant | Python `>=3.12`, FastAPI `0.115`, XGBoost, LangGraph | `:8000` (Private HTTP + OTLP) |
| **IoT Edge Simulators** | [`simulation/`](simulation/) | Virtual Controllers & Hardware | Node-RED `5.0.4`, ESP32 C++ (`Wokwi` & `Velxio`) | `:1880` (Node-RED) / HiveMQ `:8883` |
| **Legacy Web Reference** | [`frontend/`](frontend/) | *Superseded Reference* | Next.js `15.1.0`, React `19`, Recharts | *Deprecated — use `frontend-v2/`* |

---

<a id="system-architecture"></a>

## 🏗 System Architecture

### Zero-Trust Multi-Surface Topology

Client surfaces (**Admin Desktop, Owner Web, Owner Mobile, and Python ML**) **never** connect directly to PostgreSQL tables, Supabase internal roles, HiveMQ Cloud brokers, or physical microcontrollers. Spring Boot enforces tenant membership, RBAC, capability policies, idempotency, and hardware command lifecycles across the entire system.

```mermaid
flowchart TB
    subgraph Clients["Client Surfaces — Zero Direct DB / Zero Direct MQTT"]
        AD["🖥️ Admin Desktop<br/>Electron 35 + React 19<br/>contextIsolation + safeStorage"]
        WEB["🌐 Owner Web v2<br/>Next.js 16 + SSE + ECharts<br/>HttpOnly Cookie + X-XSRF-TOKEN"]
        MOB["📱 Owner Mobile<br/>Expo SDK 57 + React Native<br/>SecureStore + FaceID + QR Signer"]
    end

    subgraph Core["Authoritative Control Plane — Port 8085"]
        SB["🍃 Spring Boot 3.3.1 API<br/>Spring Security 6 • Dual-Token JWT<br/>Watchdog • Scheduler • Rule Engine"]
        SSE["⚡ SSE Realtime Broadcaster<br/>/api/owner/realtime/stream"]
        AI_CTL["🤖 Owner Assistant & Tool Gateway<br/>/api/owner/.../assistant & /internal/ai/v1"]
    end

    subgraph DataAndAI["Persistence, Intelligence & Telemetry"]
        PG[("🐘 Supabase PostgreSQL<br/>35 Flyway Migrations • V1–V35")]
        ML["🧠 Python FastAPI + LangGraph<br/>Port 8000 • XGBoost • MLflow<br/>Evidently • DuckDB / Parquet"]
        OBS["📊 Observability Stack<br/>OTel Collector :4317/:4318<br/>Prometheus :9090 • Grafana :3000"]
    end

    subgraph Edge["Edge IoT & Virtual Hardware — HiveMQ Cloud TLS 8883"]
        MQ(("📡 HiveMQ Cloud<br/>MQTT over TLS v3.1.1"))
        NR["🔴 Bedroom Controller • RPi<br/>Node-RED v5.0.4 Flow<br/>AC • Curtain • Light"]
        ESP_W["⚡ Kitchen Controller • Wokwi<br/>ESP32 + Custom BME280 I²C<br/>PWM LED GPIO2 • Gas GPIO34"]
        ESP_V["🔧 Kitchen Controller • Velxio<br/>ESP32 CASAHOST-Kitchen.vlx<br/>LED GPIO18 • ADC Sensors"]
    end

    AD -->|"Bearer JWT + HTTPS"| SB
    WEB -->|"Cookie + CSRF + HTTPS"| SB
    MOB -->|"Bearer JWT + HTTPS"| SB
    SSE -.->|"Live State Events"| WEB
    SSE -.->|"Live State Events"| MOB

    SB <-->|"JPA / HikariCP"| PG
    AI_CTL <-->|"Service Token Auth"| ML
    SB -.->|"OTLP / Metrics"| OBS
    ML -.->|"OTLP / Metrics"| OBS
    ML -.->|"Read-Only Snapshots"| PG

    SB <-->|"Paho MQTT QoS 1"| MQ
    MQ <-->|"Dynamic CONFIG / ACK / STATE"| NR
    MQ <-->|"Telemetry / Commands"| ESP_W
    MQ <-->|"Telemetry / Commands"| ESP_V
```

### Closed-Loop Hardware Command & Boot Synchronization

CASAHOST never trusts optimistic client assumptions for physical device state. Hardware state converges through persistent `DeviceCommand` rows, monotonic `state_revision` counters, MQTT QoS 1 two-step confirmation (`ACK` + retained `STATE` echoing `requestId`), and real-time Server-Sent Events (`SSE`).

```mermaid
sequenceDiagram
    autonumber
    actor Owner as Owner Web / Mobile
    participant API as Spring Boot (:8085)
    participant DB as PostgreSQL
    participant MQTT as HiveMQ Cloud (:8883)
    participant Edge as Node-RED / ESP32 Controller

    Note over Edge,API: Startup & Dynamic Topology Handshake
    API->>MQTT: Publish retained CONFIG (device registry & bindings)
    Edge-->>MQTT: Subscribe casahost/v1/controllers/{key}/config
    Edge->>MQTT: Publish CONFIG_ACK (APPLIED) + availability (ONLINE)
    Edge->>MQTT: Publish retained STATE (stateReason: "BOOT_SYNC", no requestId)

    Note over Owner,Edge: Idempotent Closed-Loop Execution
    Owner->>API: POST /api/owner/devices/{id}/commands (Idempotency-Key)
    API->>DB: Persist DeviceCommand (status = PENDING, TTL expiresAt)
    API-->>Owner: 202 Accepted (requestId, status: PENDING)
    API->>MQTT: Publish QoS 1 command -> .../controllers/{key}/commands
    API->>DB: Update DeviceCommand (SENT)
    Edge->>Edge: Validate capability & actuate GPIO / state engine
    Edge->>MQTT: Publish ACK (SUCCESS / REJECTED / FAILED + requestId)
    Edge->>MQTT: Publish retained STATE (stateReason: "COMMAND", echoes requestId)
    MQTT->>API: Deliver ACK & STATE envelope
    API->>DB: Update DeviceCommand & monotonic state_revision
    API-->>Owner: SSE Event (DEVICE_COMMAND_SUCCESS + DEVICE_STATE_CHANGED)
```

---

<a id="technology-stack"></a>

## 🧰 Technology Stack

<div align="center">
  <img src="https://skillicons.dev/icons?i=java,spring,postgres,supabase,electron,vite,nextjs,react,ts,tailwind,python,fastapi,sklearn,docker,prometheus,grafana,nodejs,npm,maven,vitest,jest,git&perline=11" alt="CASAHOST Full-Stack Icon Set" />
</div>

<br />

### Backend Control Plane (`backend/`)

| Layer | Icon | Technologies & Versions | Purpose |
| :--- | :---: | :--- | :--- |
| **Core Framework** | <img src="https://img.shields.io/badge/Spring%20Boot-3.3.1-6DB33F?style=flat-square&logo=springboot&logoColor=white" /> | Java `17`, Spring Boot `3.3.1`, Lombok | Authoritative domain API, schedulers, rule engine, command watchdog |
| **Security & Auth** | <img src="https://img.shields.io/badge/Spring%20Security-JJWT%200.12.5-6DB33F?style=flat-square&logo=springsecurity&logoColor=white" /> | Spring Security 6, `jjwt 0.12.5`, BCrypt | Dual JWTs, HttpOnly owner cookies, CSRF double-submit, QR & PIN challenges |
| **Persistence** | <img src="https://img.shields.io/badge/Supabase-PostgreSQL-3ECF8E?style=flat-square&logo=supabase&logoColor=white" /> | PostgreSQL driver, HikariCP, Spring Data JPA, H2 | Multi-tenant persistence via Supabase pooler; optional H2 console |
| **Migrations** | <img src="https://img.shields.io/badge/Flyway-35%20SQL%20Scripts-CC0200?style=flat-square&logo=flyway&logoColor=white" /> | `flyway-core`, `flyway-database-postgresql` | Versioned database evolution (`V1__baseline` through `V35__assistant_structured_context`) |
| **IoT Messaging** | <img src="https://img.shields.io/badge/Paho-MQTT%20v3%201.2.5-660066?style=flat-square&logo=eclipsemosquitto&logoColor=white" /> | Eclipse Paho `1.2.5`, HiveMQ Cloud TLS (`8883`) | Dynamic controller `CONFIG`, QoS 1 command dispatch, `ACK`, & `STATE` ingestion |
| **API Docs & Tracing** | <img src="https://img.shields.io/badge/OpenAPI-Swagger%202.5.0-85EA2D?style=flat-square&logo=swagger&logoColor=black" /> | `springdoc-openapi 2.5.0`, Actuator, Micrometer OTel | Interactive Swagger UI (`/swagger-ui/index.html`) & OTLP trace export |

### Multi-Surface Client Applications

| Client | Technologies & Verified Versions | Badge Stack |
| :--- | :--- | :--- |
| **Admin Desktop** (`admin-desktop/`) | Electron `35.7.5`, Electron Forge `7.11.2`, Vite `7.3.2`, TypeScript `5.9.3`, React `19.2`, React Router `7.18`, Tailwind CSS `4.3`, Radix UI Dialog, TanStack Query `5` & Table `9`, Zustand `5`, React Hook Form `7` + Zod `4.4`, Axios `1.19`, Apache ECharts `6.1`, Lucide Icons (`lucide-react`) | <img src="https://img.shields.io/badge/Electron-35.7.5-47848F?style=flat-square&logo=electron&logoColor=white" /> <img src="https://img.shields.io/badge/Vite-7.3.2-646CFF?style=flat-square&logo=vite&logoColor=white" /> <img src="https://img.shields.io/badge/React-19.2-61DAFB?style=flat-square&logo=react&logoColor=black" /> <img src="https://img.shields.io/badge/ECharts-6.1-AA344D?style=flat-square&logo=apacheecharts&logoColor=white" /> |
| **Owner Web v2** (`frontend-v2/`) | Next.js `16.3.1` (App Router), React `19.2.8`, TypeScript `5`, Tailwind CSS `4`, Radix UI (`dialog`, `dropdown-menu`, `popover`, `slider`, `switch`, `tabs`, `tooltip`), TanStack Query `5` & Table `9`, Zustand `5`, React Hook Form `7` + Zod `3.25`, Apache ECharts `6.1` (`echarts-for-react`), `qrcode`, Lucide Icons (`lucide-react 1.31`), SVGR | <img src="https://img.shields.io/badge/Next.js-16.3.1-000000?style=flat-square&logo=nextdotjs&logoColor=white" /> <img src="https://img.shields.io/badge/Tailwind%20CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" /> <img src="https://img.shields.io/badge/Radix%20UI-Primitives-161618?style=flat-square&logo=radixui&logoColor=white" /> <img src="https://img.shields.io/badge/Zod-Validation-3E67B1?style=flat-square&logo=zod&logoColor=white" /> |
| **Owner Mobile** (`mobile/`) | React Native `0.86.3`, Expo SDK `~57.0.21`, React `19.2.3`, TypeScript `~6.0.3`, React Navigation `7` (Stack & Bottom Tabs), TanStack Query `5`, Zustand `5`, Axios `1.20`, Three.js `0.186` + `expo-gl` + `react-native-svg`, `expo-camera`, `expo-local-authentication` & `react-native-biometrics`, `expo-secure-store`, `expo-notifications`, NetInfo, `@noble/hashes`, `lucide-react-native` | <img src="https://img.shields.io/badge/Expo-SDK%2057-000020?style=flat-square&logo=expo&logoColor=white" /> <img src="https://img.shields.io/badge/React%20Native-0.86.3-61DAFB?style=flat-square&logo=react&logoColor=black" /> <img src="https://img.shields.io/badge/Three.js-0.186-000000?style=flat-square&logo=threedotjs&logoColor=white" /> |

### Intelligence, MLOps, Edge IoT & Testing

| Domain | Technologies & Verified Versions | Badge Stack |
| :--- | :--- | :--- |
| **ML & Data Pipeline** (`ml/`) | Python `>=3.12`, FastAPI `0.115.6`, Uvicorn `0.34.0`, Pydantic `v2`, DuckDB, Pandas, Polars, PyArrow (Parquet), Psycopg 3, SciPy `1.18`, Scikit-learn `1.5.2`, XGBoost `2.1.4`, MLflow `2.16.2`, Prefect `3.4.25`, Evidently `0.7.23`, `prometheus-client`, OpenTelemetry SDK `1.44` | <img src="https://img.shields.io/badge/FastAPI-0.115.6-009688?style=flat-square&logo=fastapi&logoColor=white" /> <img src="https://img.shields.io/badge/XGBoost-2.1.4-EC6B23?style=flat-square" /> <img src="https://img.shields.io/badge/MLflow-2.16.2-0194E2?style=flat-square&logo=mlflow&logoColor=white" /> <img src="https://img.shields.io/badge/DuckDB%20%2B%20Polars-Parquet-FFF000?style=flat-square&logo=duckdb&logoColor=black" /> |
| **Generative Assistant** (`ml/`) | LangGraph `1.2.11`, LangChain Core `1.6.3`, `httpx 0.28.1`, multilingual intent router (`en`, `fr`, `ar`, Darija) | <img src="https://img.shields.io/badge/LangGraph-1.2.11-FF5A0A?style=flat-square&logo=langchain&logoColor=white" /> <img src="https://img.shields.io/badge/Pydantic-v2-E92063?style=flat-square&logo=pydantic&logoColor=white" /> |
| **IoT Edge & Simulations** (`simulation/`) | Node-RED `5.0.4`, ESP32 DevKit V1 Arduino C++ (`ArduinoJson`, `PubSubClient`), Wokwi custom C BME280 chip, Velxio native `.vlx` + `arduino-cli`, Aedes `0.51.3` loopback test broker | <img src="https://img.shields.io/badge/Node--RED-5.0.4-8F0000?style=flat-square&logo=nodered&logoColor=white" /> <img src="https://img.shields.io/badge/Arduino-ESP32%20C++-00979D?style=flat-square&logo=arduino&logoColor=white" /> <img src="https://img.shields.io/badge/HiveMQ-TLS%208883-FFC000?style=flat-square&logo=hivemq&logoColor=black" /> |
| **Test & API QA Stack** | JUnit 5, Spring MockMvc, Vitest `4.1`, Testing Library, MSW `2.15`, Playwright `1.62`, `@axe-core/playwright`, Jest `29.7` (`jest-expo`), Pytest `8+`, Swagger UI, OpenAPI v3, Apidog / Postman | <img src="https://img.shields.io/badge/JUnit%205-Backend-25A162?style=flat-square&logo=junit5&logoColor=white" /> <img src="https://img.shields.io/badge/Vitest-4.1-6E9F18?style=flat-square&logo=vitest&logoColor=white" /> <img src="https://img.shields.io/badge/Playwright-1.62%20%2B%20Axe-2EAD33?style=flat-square" /> <img src="https://img.shields.io/badge/Jest-29.7-C21325?style=flat-square&logo=jest&logoColor=white" /> <img src="https://img.shields.io/badge/Pytest-8%2B-0A9EDC?style=flat-square&logo=pytest&logoColor=white" /> |

---

## 📁 Monorepo Layout

```text
CASA HOST/
├── backend/                          # Spring Boot 3.3.1 Control Plane (Java 17, Maven Wrapper)
│   ├── src/main/java/com/casahost/backend/
│   │   ├── access/ & guestaccess/    # Guest passes, PIN/QR credentials, attempts & dev G2/G3 harnesses
│   │   ├── activity/ & events/       # Unified property activity feeds & security/device audit events
│   │   ├── ai/                       # OwnerAssistantController & /internal/ai/v1 tool gateway
│   │   ├── auth/                     # Admin JWT, Owner QR challenges, temp codes, sessions & trusted devices
│   │   ├── devices/ & execution/     # Controller nodes, MQTT Paho bridge, command watchdog & SSE stream
│   │   ├── ml/ & recommendations/    # ML gateway client, shadow evaluation & Prometheus metric controllers
│   │   ├── permissions/              # Property / Room / Device / Capability permission resolution engine
│   │   ├── properties/ & rooms/      # Multi-tenant villa/apartment management & activation readiness gates
│   │   └── rules/ & scenes/ & schedules/ # Conditional rule trees, multi-step scenes & CRON schedule engine
│   ├── src/main/resources/db/migration/  # 35 Flyway SQL migrations (V1..V35)
│   └── src/test/java/                # 104 JUnit 5 / Spring Boot / Security test classes
│
├── admin-desktop/                    # Electron 35 + Electron Forge + Vite Operations Application
│   ├── src/main/                     # Sandboxed main process, safeStorage secrets, native file dialogs
│   ├── src/preload/                  # Typed contextBridge (window.casahostDesktop)
│   ├── src/renderer/                 # React 19 UI, React Router, TanStack Query/Table, ECharts, palette
│   ├── docs/                         # domain-model.md & data-platform.md
│   └── e2e/                          # 9 Playwright Electron security & visual regression specs
│
├── frontend-v2/                      # Next.js 16.3.1 Owner Portal (Authoritative Web Application)
│   ├── src/app/                      # Public login + 40+ Owner App Router views (3D twin, devices, assistant)
│   ├── src/lib/repositories/         # Repository contracts + Spring API & deterministic MockScenario adapters
│   └── tests/e2e/                    # 10 Playwright functional, WCAG Axe-core & real-Spring acceptance specs
│
├── mobile/                           # React Native 0.86 + Expo SDK 57 Companion App
│   ├── src/screens/                  # Dashboard, AC/Light/Lock/Curtain/Sensor controls, QR scanner, PIN, AI chat
│   └── src/__tests__/                # 62 Jest & React Native Testing Library test suites
│
├── ml/                               # Python 3.12 ML Pipeline, LangGraph Assistant & Docker Observability
│   ├── src/casahost_ml/              # Parquet extractor, XGBoost ranker, LangGraph workflows & FastAPI app
│   ├── observability/                # Prometheus rules, OTel Collector & 8 Grafana dashboards
│   ├── scripts/                      # Local acceptance runners & Aedes loopback MQTT simulator
│   └── tests/                        # 61 Pytest modules
│
├── simulation/                       # Edge IoT Simulators & ESP32 Firmware
│   ├── node-red/bedroom/             # Node-RED v5.0.4 Raspberry Pi Bedroom Controller (flow.json + runtime/)
│   ├── wokwi/kitchen/                # ESP32 DevKit V1 + custom bme280.chip.c + Gas + PWM LED
│   └── velxio/kitchen/               # Native Velxio ESP32 project (.vlx + sketch.ino + compile.ps1)
│
├── frontend/                         # Legacy Next.js v1 reference (superseded by frontend-v2)
├── AGENTS.md                         # Engineering & security design charter
└── application.properties            # Root runtime property reference
```

---

<a id="quick-start"></a>

## 🚀 Quick Start

### Prerequisites

| Requirement | Version | Used By |
| :--- | :--- | :--- |
| **JDK** | Java `17` (LTS) | `backend/` (uses bundled `./mvnw` / `mvnw.cmd`) |
| **Node.js & npm** | Node `22 LTS`, npm `11+` | `admin-desktop/`, `frontend-v2/`, `mobile/`, `simulation/` |
| **Python** | Python `3.12+` | `ml/` CLI pipelines, FastAPI & LangGraph service |
| **PostgreSQL / Supabase** | PostgreSQL `16+` / `17` | `backend/` (Flyway migrations) & `ml/` (read-only snapshot extraction) |
| **Docker & Compose** *(optional)* | Docker Desktop / Engine | `ml/` private API + Prometheus + Grafana + OTel Collector |
| **Arduino CLI / Wokwi / Velxio** *(optional)* | ESP32 Core (`esp32:esp32:esp32`) | `simulation/wokwi/kitchen/` & `simulation/velxio/kitchen/` |

> [!WARNING]
> **Port Allocation:** Both `frontend-v2` (Next.js dev server) and Grafana inside `ml/docker-compose.yml` bind to port `3000` by default. When running both on the same machine, start `frontend-v2` on `3002` (`npx next dev --webpack -p 3002`) or remap Grafana's host port.

---

### 1. Start the Spring Boot Backend (`:8085`)

Provide your PostgreSQL password and a Base64 JWT secret (&ge; 32 bytes) via environment variables before launching:

```powershell
# Windows (PowerShell)
cd backend
$env:CASAHOST_DB_PASSWORD   = "<your-supabase-or-postgres-password>"
$env:CASAHOST_JWT_SECRET    = "<base64-secret-at-least-32-bytes>"
# Optional: enable live/simulated HiveMQ controller communication
$env:CASAHOST_MQTT_USERNAME = "<your-hivemq-backend-username>"
$env:CASAHOST_MQTT_PASSWORD = "<your-hivemq-backend-password>"

# Run directly with Maven Wrapper
.\mvnw.cmd spring-boot:run

# Or package and launch the fat JAR
.\mvnw.cmd package "-Dmaven.test.skip=true"
java -jar target\backend-0.0.1-SNAPSHOT.jar
```

```bash
# macOS / Linux
cd backend
export CASAHOST_DB_PASSWORD="<your-supabase-or-postgres-password>"
export CASAHOST_JWT_SECRET="<base64-secret-at-least-32-bytes>"
./mvnw spring-boot:run
```

Verify the server is online:
- **Swagger UI:** `http://localhost:8085/swagger-ui/index.html`
- **OpenAPI Spec:** `http://localhost:8085/v3/api-docs`
- **H2 Console:** `http://localhost:8085/h2-console`

<details>
<summary><strong>Seeded Development Portfolio & Demo Credentials (DatabaseSeeder)</strong></summary>

On first boot against an empty schema, `DatabaseSeeder` provisions tenant `tenant-casahost-global-01` (**Casahost Global Portfolio**), two properties (**Villa d'Anfa** in Casablanca and **Appartement Marina** in Agadir), rooms (`Salon`, `Entrée Principale`, `Chambre Principale`), 7 sample devices, events, and alerts:

| Email | Default Dev Password | Role | Primary Login Surface |
| :--- | :--- | :--- | :--- |
| `admin@casahost.com` | `admin123` | `ADMIN` | Admin Desktop (`POST /api/auth/admin/login`) |
| `owner@casahost.com` | `owner123` | `OWNER` | Mobile & QR / Temporary-Code Approval |
| `user@casahost.com` | `user123` | `USER` | General seeded user |
| `provider@casahost.com` | `provider123` | `PROVIDER` | Maintenance / service provider |

> [!NOTE]
> For Owner Web (`frontend-v2`), legacy browser password login (`POST /api/auth/login`) intentionally returns `410 GONE` (`LEGACY_AUTH_DISABLED`). Authenticate on Owner Web using **Secure QR** (approved from Mobile) or a **Challenge-Bound Temporary Code**.

</details>

---

### 2. Start the Admin Desktop App (`admin-desktop/`)

```bash
cd admin-desktop
cp .env.example .env
npm install

# Launch Electron Forge + Vite desktop app
npm start

# Package standalone Electron build into out/
npm run build
```

Set `VITE_USE_MOCK_API=false` and `VITE_API_URL=http://localhost:8085` inside `admin-desktop/.env` to connect to the live Spring Boot API instead of the built-in deterministic mock database.

---

### 3. Start the Owner Web Portal (`frontend-v2/`)

```bash
cd frontend-v2
cp .env.example .env.local
npm install

# Development server on http://localhost:3000
npm run dev

# Or specify an alternate port when Grafana uses :3000
npx next dev --webpack -p 3002

# Production build & start
npm run build
npm start
```

> [!TIP]
> Set `NEXT_PUBLIC_USE_MOCK_API=true` in `.env.local` to preview all 40+ Owner pages, the interactive 3D floorplan, and the Flagship Intelligence command center without running the backend.

---

### 4. Start the Owner Mobile App (`mobile/`)

1. Configure `mobile/.env.local` with your machine's LAN IP so mobile devices/emulators reach Spring Boot:
   ```env
   EXPO_PUBLIC_API_URL=http://192.168.8.8:8085
   ```
2. Launch Expo Metro (`:8081`):
   ```bash
   cd mobile
   npm install
   npx expo start
   ```
   Press `a` for Android, `w` for Web preview, or scan the QR code with **Expo Go** on physical devices.

---

### 5. Start the Private ML & LangGraph AI Service (`ml/`)

```powershell
cd ml
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -e ".[dev,model,generative,observability]"
```

**Run the Internal FastAPI Service (`127.0.0.1:8000`):**

```powershell
$env:CASAHOST_ML_SERVICE_TOKEN = "<private-ml-service-token>"
.\.venv\Scripts\python.exe -m uvicorn casahost_ml.api.app:app --host 127.0.0.1 --port 8000
```

**Run Offline Data, Feature, Model & Evaluation Pipelines:**

```powershell
# Extract privacy-safe Parquet snapshot from PostgreSQL (uses CASAHOST_ML_DB_* env vars)
.\.venv\Scripts\python.exe -m casahost_ml extract --output-dir artifacts

# Run deterministic Schedule Opportunity baseline detector
.\.venv\Scripts\python.exe -m casahost_ml baseline --input artifacts/<snapshot>.parquet

# Evaluate multilingual LangGraph intent contracts (English, French, Arabic, Darija)
.\.venv\Scripts\python.exe -m casahost_ml generative-evaluate --output-json artifacts/generative/r15_1_evaluation.json

# Build immutable per-property features & execute next-action training gate + MLflow tracking
.\.venv\Scripts\python.exe -m casahost_ml build-next-action-features --snapshot snapshots/<snap>.parquet --snapshot-metadata snapshots/<snap>.metadata.json --property <property-pseudo> --output features/next_action_features_v1.parquet
.\.venv\Scripts\python.exe -m casahost_ml train-next-action-model --features features/next_action_features_v1.parquet --feature-metadata features/next_action_features_v1.metadata.json --property <property-pseudo> --model-root models --report artifacts/r5_3-real-model-report.json --tracking-uri file:mlruns

# Generate M10 readiness & Evidently drift reports
.\.venv\Scripts\python.exe -m casahost_ml m10-readiness --artifacts-root artifacts --snapshots-root snapshots --output-json evaluation/m10_recommendation_data_readiness.json
```

---

## 🔑 Environment Variables

> [!CAUTION]
> Variables prefixed with `VITE_*`, `NEXT_PUBLIC_*`, or `EXPO_PUBLIC_*` are embedded into client bundles at build time. **Never** store database passwords, JWT secrets, Supabase service keys, MQTT credentials, LLM keys, or service tokens in client `.env` files.

<details>
<summary><strong>Environment Configuration Matrix (Backend, Clients, ML & IoT)</strong></summary>

| Service | Variable | Default / Example | Description |
| :--- | :--- | :--- | :--- |
| **Backend** | `CASAHOST_DB_PASSWORD` | *Required* | PostgreSQL / Supabase pooler password |
| **Backend** | `CASAHOST_JWT_SECRET` | *Required (Base64 &ge;32B)* | HMAC signing secret for JWT issuance |
| **Backend** | `CASAHOST_MQTT_USERNAME`, `CASAHOST_MQTT_PASSWORD` | *Optional* | HiveMQ Cloud TLS (`:8883`) credentials |
| **Backend** | `CASAHOST_AI_SERVICE_TOKEN` | *Fail-closed blank* | Internal token for `/internal/ai/v1/**` & ML calls |
| **Backend** | `CASAHOST_SPRING_METRICS_TOKEN` | *Fail-closed blank* | Bearer token protecting Prometheus metrics endpoints |
| **Backend** | `CASAHOST_ML_ENABLED`, `CASAHOST_ML_BASE_URL`, `CASAHOST_ML_SERVICE_TOKEN` | `false` / `http://127.0.0.1:8000` | Opt-in FastAPI gateway connection |
| **Backend** | `CASAHOST_OTEL_ENABLED`, `OTEL_EXPORTER_OTLP_ENDPOINT` | `false` | OpenTelemetry W3C OTLP trace export |
| **Owner Web** | `NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_USE_MOCK_API` | `http://localhost:8085` / `false` | Backend origin and mock fallback toggle |
| **Admin Desktop** | `VITE_API_URL`, `VITE_USE_MOCK_API`, `VITE_ENABLE_MOCK_REALTIME` | `http://localhost:8080` / `true` | Configure `8085` + `false` for live Spring Boot |
| **Mobile** | `EXPO_PUBLIC_API_URL` | `http://192.168.x.x:8085` | LAN IP of Spring Boot API |
| **ML Service** | `CASAHOST_ML_SERVICE_TOKEN` | *Required* | Protects `/internal/v1/*` and `/metrics` |
| **ML Service** | `CASAHOST_ML_DB_HOST`, `_PORT`, `_NAME`, `_USER`, `_PASSWORD`, `_SSLMODE` | `5432` / `postgres` | Six-variable read-only PostgreSQL extractor config |
| **ML Service** | `CASAHOST_LLM_PROVIDER`, `_MODEL`, `_API_KEY`, `_BASE_URL` | `hosted_openai_compatible` | Hosted LLM provider settings for LangGraph |
| **ML Service** | `CASAHOST_AI_GATEWAY_BASE_URL`, `CASAHOST_AI_SERVICE_TOKEN`, `CASAHOST_AI_TOOL_TIMEOUT_SECONDS` | `http://localhost:8085` / `5` | Private callback config for `ReadOnlySpringToolClient` |

</details>

---

<a id="iot-simulations"></a>

## 📡 IoT & Hardware Simulations

CASAHOST includes **four complementary simulation setups** validating live MQTT TLS (`:8883`) handshakes, dynamic capability discovery, physical GPIO actuation, telemetry streaming, and failure recovery without requiring physical Raspberry Pi or ESP32 boards.

### Authoritative MQTT v1 Topic Contract

| Direction | Topic Pattern | QoS / Retain | Purpose |
| :--- | :--- | :---: | :--- |
| **Backend &rarr; Edge** | `casahost/v1/controllers/{controllerKey}/config` | QoS 1, Retained | Publishes controller version, assigned device keys, capabilities & channels |
| **Edge &rarr; Backend** | `casahost/v1/controllers/{controllerKey}/config/ack` | QoS 1 | Confirms `APPLIED` or rejection for a specific `configurationVersion` |
| **Edge &rarr; Backend** | `casahost/v1/controllers/{controllerKey}/availability` | QoS 1, Retained | `ONLINE` on boot/reconnect; `OFFLINE` via MQTT Last-Will (LWT) |
| **Backend &rarr; Edge** | `casahost/v1/controllers/{controllerKey}/commands` | QoS 1 | Idempotent command payload (`requestId`, `deviceKey`, `capabilityCode`, `expiresAt`) |
| **Edge &rarr; Backend** | `casahost/v1/controllers/{controllerKey}/ack` | QoS 1 | Step 1 terminal acknowledgement (`SUCCESS`, `REJECTED`, `FAILED`) |
| **Edge &rarr; Backend** | `casahost/v1/controllers/{controllerKey}/devices/{deviceKey}/state` | QoS 1, Retained | Step 2 authoritative device state (`stateReason: "COMMAND"` w/ `requestId`, or `"BOOT_SYNC"`) |
| **Edge &rarr; Backend** | `casahost/v1/controllers/{controllerKey}/devices/{deviceKey}/telemetry` | QoS 1 | Non-retained 5s sensor payloads (`temperature`, `humidity`, `gasLevelPercent`) |

---

### 1. Bedroom Controller — Node-RED v5.0.4 (`simulation/node-red/bedroom/`)

Simulates the Bedroom Raspberry Pi ControllerNode **ID 4** (`ctrl_dfb935b70ece4c4a83aac555765194fd`) controlling **Light**, **Air Conditioner**, and **Curtains**, including `requestId` deduplication across QoS 1 redeliveries, TTL checks, `BOOT_SYNC`, and fault injection modes (`NORMAL`, `TIMEOUT`, `REJECT`, `FAIL`).

```powershell
cd simulation/node-red/bedroom

# Launch Node-RED using the pre-configured runtime directory
npx node-red -u ./runtime
# Or via the bundled Windows CLI binary:
.\node_modules\.bin\node-red.cmd -u ./runtime
```

1. Open **`http://127.0.0.1:1880/`** in your browser.
2. For a fresh workspace setup, copy `.env.example` to `.env`, configure HiveMQ Cloud TLS credentials (`HIVEMQ_HOST`, `HIVEMQ_PORT=8883`, `HIVEMQ_USERNAME`, `HIVEMQ_PASSWORD`), import [`flow.json`](simulation/node-red/bedroom/flow.json), and click **Deploy**.
3. Trigger the flow's inject nodes to verify **Normal**, **Timeout** (tests Spring Boot `COMMAND_TIMEOUT` watchdog), or **Reject** (`SIMULATED_REJECTION`) transitions.

---

### 2. Kitchen Controller — Wokwi ESP32 + Custom BME280 Chip (`simulation/wokwi/kitchen/`)

Simulates Kitchen ControllerNode **ID 5** (`ctrl_94180564249047b4bb019c0c1a13565c`) on an **ESP32 DevKit V1** wired to a custom C-compiled I²C BME280 chip ([`bme280.chip.c`](simulation/wokwi/kitchen/bme280.chip.c)), PWM LED, and gas sensor.

| Component | Wiring / GPIO | Logical Channel | Capabilities / Telemetry |
| :--- | :--- | :--- | :--- |
| **Kitchen Light LED** (`dev ID 13`) | `GPIO2` (`D2`) &rarr; `220 Ω` &rarr; `GND` | `RELAY` ch `3` | `TURN_ON`, `TURN_OFF`, `SET_BRIGHTNESS` (`0..100%` PWM) |
| **BME280 Environment** (`dev ID 11`) | `SDA GPIO21` / `SCL GPIO22` | I²C `channel 1` | Publishes `temperature` & `humidity` every 5s |
| **MQ Gas Sensor** | `GPIO34` (`D34` / `AO`) | Analog ADC | Analog gas level wiring (`diagram.json`) |

```powershell
cd simulation/wokwi/kitchen
Copy-Item secrets.h.example secrets.h
# Fill MQTT_HOST, MQTT_USERNAME, MQTT_PASSWORD in secrets.h (keep MQTT_PORT 8883)
```
Open `simulation/wokwi/kitchen/` in **Wokwi** (VS Code extension or Wokwi CLI using [`wokwi.toml`](simulation/wokwi/kitchen/wokwi.toml)) and attach Serial Monitor at **115200 baud**. Stop the simulation at any time to verify HiveMQ Last-Will marks the controller `OFFLINE` in Spring Boot (returning HTTP `422` for new commands).

---

### 3. Kitchen Controller — Native Velxio ESP32 (`simulation/velxio/kitchen/`)

Native Velxio workspace ([`CASAHOST-Kitchen.vlx`](simulation/velxio/kitchen/CASAHOST-Kitchen.vlx)) substituting Wokwi's custom C-chip compilation step with three native 12-bit ESP32 ADC potentiometers:

| Function | ESP32 Pin | Range / Mapping |
| :--- | :--- | :--- |
| **Kitchen Light LED** (`RELAY ch 3`) | `GPIO18` (`D18`) | Digital + LEDC PWM (`TURN_ON`, `TURN_OFF`, `SET_BRIGHTNESS`) |
| **Temperature Control** | `GPIO35` (`D35`) | `0..1023` raw potentiometer &rarr; `0..50 °C` |
| **Humidity Control** | `GPIO32` (`D32`) | `0..1023` raw potentiometer &rarr; `0..100 %` |
| **Gas Sensor Control** | `GPIO34` (`D34`) | `0..1023` raw potentiometer &rarr; `0..100 %` |

**Compile Standalone Firmware via Arduino CLI:**
```powershell
cd simulation/velxio/kitchen
Copy-Item secrets.example.h secrets.h
.\compile.ps1 -ArduinoCliPath "arduino-cli"
# Optional diagnostics: .\compile.ps1 -SelfTest -SerialDiagnostic
```

> [!IMPORTANT]
> **Single Controller Rule:** Both Wokwi and Velxio share the Kitchen controller key (`ctrl_94180564249047b4bb019c0c1a13565c`). Run only **one** Kitchen simulator at a time against HiveMQ Cloud to prevent `clientId` session/disconnect collisions.

---

### 4. Local Loopback MQTT Broker (`ml/scripts/`)

Zero-cloud **Aedes** MQTT broker (`127.0.0.1:18884`) + automated HTTP probe used by isolated E2E scene acceptance runs:

```powershell
.\ml\scripts\r15-local-scene-mqtt-setup.ps1
node .\ml\scripts\r15-local-scene-mqtt-simulator.js
```

---

<a id="api-testing"></a>

## 🧪 API Ecosystem & Testing Tools

### 1. Interactive OpenAPI, Swagger, ReDoc & SQL Consoles

| Tool | URL | Description |
| :--- | :--- | :--- |
| **Spring Boot Swagger UI** | [`http://localhost:8085/swagger-ui/index.html`](http://localhost:8085/swagger-ui/index.html) | Interactive REST explorer configured with `bearerAuth` (JWT) |
| **OpenAPI v3 Schema JSON** | [`http://localhost:8085/v3/api-docs`](http://localhost:8085/v3/api-docs) | Live OpenAPI 3 specification for API clients & codegen |
| **FastAPI ML Swagger UI** | [`http://127.0.0.1:8000/docs`](http://127.0.0.1:8000/docs) | Interactive OpenAPI UI for private ML & semantic planning routes |
| **FastAPI ML ReDoc** | [`http://127.0.0.1:8000/redoc`](http://127.0.0.1:8000/redoc) | Reference documentation for FastAPI Pydantic v2 schemas |
| **H2 Database Console** | [`http://localhost:8085/h2-console`](http://localhost:8085/h2-console) | Browser-based SQL inspector |

### 2. Using Apidog, Postman, Insomnia, or Bruno

| Client Tool | Import URL | Authentication Setup |
| :--- | :--- | :--- |
| <img src="https://img.shields.io/badge/Apidog-OpenAPI%203-F35627?style=flat-square" /> **Apidog / Postman** | `http://localhost:8085/v3/api-docs` *(Core)*<br />`http://127.0.0.1:8000/openapi.json` *(ML)* | 1. **Admin / Mobile:** Call `POST /api/auth/admin/login`, copy `accessToken`, set **Auth Type &rarr; Bearer Token**.<br />2. **Owner Web Cookie Mode:** Call `GET /api/auth/csrf`, copy `XSRF-TOKEN` cookie, and send `X-XSRF-TOKEN` on mutating requests alongside the `casahost_owner_session` cookie. |

### 3. Ready-to-Run API Workflows (`cURL`)

<details>
<summary><strong>Expand executable cURL snippets (Auth, Hardware Commands, SSE, G2/G3 Access, E2E & ML)</strong></summary>

#### A. Admin JWT Authentication & Identity Lookup
```bash
# 1. Admin login (returns accessToken, refreshToken, tenant contexts)
curl -s -X POST http://localhost:8085/api/auth/admin/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@casahost.com","password":"admin123"}'

# 2. Verify active principal
curl -s http://localhost:8085/api/auth/me \
  -H "Authorization: Bearer <ACCESS_TOKEN>"
```

#### B. Dispatch Idempotent Device Command & Watch Live SSE Stream
```bash
# 1. Dispatch hardware command (returns 202 Accepted + requestId)
curl -s -X POST http://localhost:8085/api/owner/devices/13/commands \
  -H "Authorization: Bearer <OWNER_ACCESS_TOKEN>" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: cmd-$(date +%s)" \
  -d '{"command":"SET_BRIGHTNESS","parameters":"{\"brightness\":75}"}'

# 2. Poll terminal status by requestId
curl -s http://localhost:8085/api/owner/devices/13/commands/<REQUEST_ID> \
  -H "Authorization: Bearer <OWNER_ACCESS_TOKEN>"

# 3. Subscribe to live SSE hardware updates
curl -N -H "Authorization: Bearer <OWNER_ACCESS_TOKEN>" \
  http://localhost:8085/api/owner/realtime/stream
```

#### C. Profile-Gated Development & E2E Acceptance Harnesses
```bash
# Latency probe (dev/test/local profiles)
curl -i -H "Authorization: Bearer <OWNER_TOKEN>" http://localhost:8085/api/dev/perf/ping

# G2 Access Authorization & G3 Credential Presentation Harnesses
# Requires profile dev/test/local + casahost.guest-access.g2-harness.enabled=true / g3-harness.enabled=true
curl -s -X POST http://localhost:8085/api/dev/g2/properties/4/access/authorize \
  -H "Authorization: Bearer <OWNER_TOKEN>" -H "Content-Type: application/json" \
  -d '{"accessPointId":1,"accessPassId":1,"accessRequestId":"req-001"}'

# Isolated E2E control plane reset (requires --spring.profiles.active=e2e)
curl -s -X POST http://localhost:8086/api/dev/e2e/reset \
  -H "X-Casahost-E2E-Key: <E2E_ACCESS_KEY>"
```

#### D. Private ML Gateway Health & Status Probes (`:8000`)
```bash
curl -s http://127.0.0.1:8000/health/live
curl -s http://127.0.0.1:8000/health/ready
curl -s -H "Authorization: Bearer <CASAHOST_ML_SERVICE_TOKEN>" \
  http://127.0.0.1:8000/internal/v1/properties/pro_765e60a22d9cf236aff0b77f/models/status
```

</details>

### 4. REST API Domain Map

| Domain | Controller Routes | Core Operations |
| :--- | :--- | :--- |
| **Auth & Security** | `/api/auth/**`, `/api/auth/owner/**`, `/api/owner/security/sessions/**` | Admin login, CSRF token issuance, token refresh, QR challenges + SSE stream, temporary web codes, mobile PIN, trusted devices, session revocation |
| **Admin Portfolio** | `/api/admin/properties/**`, `/api/admin/users/**`, `/api/admin/hardware-assets/**`, `/api/admin/audit/**`, `/api/admin/dashboard/**` | Property CRUD & activation readiness, tenant memberships, hardware asset lifecycle, device permission simulator, audit logs |
| **Controller & Bindings** | `/api/admin/properties/{id}/controller-nodes/**`, `/api/admin/controllers/{id}/config/republish`, `/api/admin/devices/{id}/binding` | Provisioning ESP32/RPi controller nodes, logical channel bindings, dynamic `CONFIG` republish |
| **Owner Devices & Realtime** | `/api/owner/properties/**`, `/api/owner/rooms/**`, `/api/owner/devices/**`, `/api/owner/realtime/stream` | Property/room browsing, capability-checked hardware commands (`202`), terminal status lookup, live SSE stream |
| **Scenes, Schedules & Rules** | `/api/owner/scenes/**`, `/api/owner/scene-executions/**`, `/api/owner/schedules/**`, `/api/owner/rules/**` | Multi-device scene execution, CRON schedule management (`skip`, run history), condition-tree automation rules |
| **Guest Access** | `/api/owner/properties/{id}/guests/**`, `.../access-passes/**`, `.../credentials/**`, `.../access-points/**`, `.../access-attempts/**` | Guest directory, time-bounded passes, revocable/rotatable PIN & QR credentials, access-point control, entry audit logs |
| **AI Assistant & ML** | `/api/owner/properties/{id}/assistant/**`, `/api/owner/properties/{id}/recommendations/**`, `/internal/ai/v1/**` | Conversational turns, confirmation-bound action proposals, read-only tool gateway, ML recommendation feedback |
| **Metrics & Dev Harnesses** | `/api/internal/ml/*/metrics`, `/api/dev/e2e/**`, `/api/dev/g2/**`, `/api/dev/g3/**`, `/api/dev/perf/ping` | Bearer-protected Prometheus metrics, isolated E2E fixture reset & mailbox, access/credential harnesses |

---

<a id="automated-tests"></a>

## ✅ Automated Test Suites

The platform ships **318 verified test modules/specs** covering backend security, Electron process sandboxing, Next.js UI & WCAG accessibility, React Native mobile flows, and ML/LangGraph correctness.

| Module | Test Runner & Frameworks | Verified Scope | Exact Run Commands |
| :--- | :--- | :--- | :--- |
| **Backend** | JUnit 5, Spring Boot Test, MockMvc, Spring Security Test | **104 test classes** (Auth, tenant isolation, MQTT execution, AI safety, guest access) | `cd backend && .\mvnw.cmd test` |
| **Admin Desktop** | Vitest `4.1`, Testing Library, jsdom, Playwright Electron | **32 unit suites** + **9 Electron E2E & visual specs** | `cd admin-desktop && npm test && npm run typecheck && npm run lint && npm run test:e2e` |
| **Owner Web v2** | Vitest `4.1`, MSW `2.15`, Playwright `1.62`, `@axe-core/playwright` | **40 unit suites** + **10 E2E specs** (WCAG a11y + intelligence closure) | `cd frontend-v2 && npx vitest run && npm run lint && npx playwright test` |
| **Owner Mobile** | Jest `29.7`, `jest-expo`, `@testing-library/react-native` | **62 test suites** (device details, schedules, offline mutations, QR/PIN, AI chat) | `cd mobile && npm test && npm run typecheck && npm run lint` |
| **ML & AI Gateway** | Pytest `8+`, `httpx` | **61 test modules** (FastAPI routes, LangGraph routing, Parquet contracts, drift) | `cd ml && .\.venv\Scripts\python.exe -m pytest` |

**Opt-In Real-Spring Acceptance Run (Owner Web v2):**
```bash
# Requires isolated E2E Spring Boot profile (:8086) + local test DB + frontend-v2 (:3002)
cd frontend-v2
CASAHOST_R15111_REAL_E2E=1 \
CASAHOST_R15111_WEB_URL=http://localhost:3002 \
CASAHOST_R15111_API_URL=http://localhost:8086 \
CASAHOST_E2E_KEY=<E2E_ACCESS_KEY> \
npx playwright test --config=playwright.real.config.ts
```

---

<a id="observability"></a>

## 📊 Observability & MLOps

CASAHOST includes a private-network observability stack in [`ml/docker-compose.yml`](ml/docker-compose.yml) integrating **OpenTelemetry Collector Contrib (`0.113.0`)**, **Prometheus (`v2.55.1`)**, **Grafana (`11.3.0`)**, and **Evidently (`0.7.23`)**.

```bash
cd ml
# Provide scrape tokens inside ml/secrets/:
#   - casahost_ml_metrics_token
#   - casahost_spring_metrics_token
# Provide CASAHOST_ML_SERVICE_TOKEN in your environment, then launch:
docker compose up --build -d
```

| Service | Address | Capability |
| :--- | :--- | :--- |
| **casahost-ml-api** | Internal `:8000` *(private bridge)* | Advisory FastAPI inference, LangGraph planner & authenticated `/metrics` |
| **Prometheus** | `http://127.0.0.1:9090` | Scrapes FastAPI + 3 Spring ML metric endpoints with `casahost-ml-alerts.yml` |
| **Grafana** | `http://127.0.0.1:3000` | Pre-provisioned with **8 dashboards** (`overview`, `inference`, `gateway`, `generative`, `recommendations`, `shadow`, `drift`, `retraining`) |
| **OTel Collector** | `127.0.0.1:4317` (gRPC) / `:4318` (HTTP) | Ingests W3C OpenTelemetry traces across Spring Boot & FastAPI |

---

## 🔒 Security & Engineering Guarantees

- **Strict Client-Edge Separation:** Electron, Next.js, Expo Mobile, and Python ML never hold PostgreSQL credentials, Supabase service-role keys, or HiveMQ passwords.
- **Hardened Electron Runtime:** Runs strictly with `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`. Preload exposes only a narrow validated `window.casahostDesktop` bridge (`app`, `auth` via `safeStorage`, native `files.saveReport()`, and `notifications`).
- **Browser & Mobile Credential Safety:** Owner Web uses `HttpOnly` `casahost_owner_session` cookies paired with `X-XSRF-TOKEN` double-submit protection; Mobile pairs `expo-secure-store` with biometric/PIN unlocking and ephemeral approval keys.
- **Fail-Closed AI & Metrics Boundaries:** `/internal/ai/v1/**`, `/api/internal/ml/*/metrics`, and `/api/dev/e2e/**` fail closed when tokens or profile flags are absent, and assistant tool execution relies exclusively on confirmation-bound proposals.

---

<div align="center">
  <sub>Engineered for smart hospitality &bull; <strong>CASAHOST Platform</strong></sub>
</div>