# CASAHOST Bedroom Controller — Node-RED Simulator

Enterprise simulation flow for CASAHOST **Bedroom ControllerNode** (`ID: 4`, Key: `ctrl_dfb935b70ece4c4a83aac555765194fd`, Type: `RASPBERRY_PI`).

---

## 1. Architecture & Protocol Compliance

This simulation strictly adheres to the CASAHOST Phase 25F Dynamic Configuration & Execution Architecture:

- **Dynamic Topology Discovery**: Receives retained CONFIG from Spring Boot on `casahost/v1/controllers/{controllerKey}/config`.
- **Runtime Registry**: Dynamically discovers assigned devices (`AC`, `Curtain`, `Light`), their capabilities, and hardware bindings without source-code hardcoding.
- **Authoritative Handshake**:
  1. Connects to HiveMQ Cloud over TLS with Last-Will-and-Testament (LWT) configured to publish `OFFLINE`.
  2. Receives retained CONFIG v14.
  3. Publishes `CONFIG_ACK` (`status: "APPLIED"`) to `casahost/v1/controllers/{controllerKey}/config/ack`.
  4. Publishes `ONLINE` availability to `casahost/v1/controllers/{controllerKey}/availability`.
  5. Spring Boot transitions Controller to **READY**.
- **Executable State Engines**:
  - **Light** (`dev_28c91766dfa04db49f5f41fe60f2bafd`): `TURN_ON`, `TURN_OFF`, `SET_BRIGHTNESS`
  - **Air Conditioner** (`dev_71c25ea359c24e38ba12b4bb69b8faee`): `TURN_ON`, `TURN_OFF`, `SET_TEMPERATURE`, `SET_MODE`, `SET_FAN_SPEED`
  - **Curtain** (`dev_cc35c6cece004e2b9e6c8d1cf6f76d4b`): `OPEN`, `CLOSE`, `SET_POSITION`
- **Two-Step Confirmation**:
  - Step 1: Publishes `COMMAND ACK` (`SUCCESS` / `REJECTED` / `FAILED`) to `casahost/v1/controllers/{controllerKey}/ack`.
  - Step 2: Publishes confirmed retained per-device `STATE` to `casahost/v1/controllers/{controllerKey}/devices/{deviceKey}/state`.
  - Command-driven `STATE` echoes the same optional `requestId` as the `COMMAND` and `ACK`; spontaneous or recovery state omits it.
  - After retained CONFIG is applied, the controller publishes one `BOOT_SYNC` STATE snapshot per controllable device with no `requestId`. Reconnecting to MQTT preserves the running device state; restarting Node-RED rebuilds its safe local defaults and reconciles them.
  - Generic ESP32/Raspberry Pi controllers should initialize hardware, apply CONFIG, read actual local state, and publish one per-device `BOOT_SYNC` snapshot without a request ID. The Owner UI is never used as device-state authority.

---

## 2. Setup & Execution

### Prerequisites
- Node-RED (v3+ or v4+)
- Access to HiveMQ Cloud cluster

### Quick Start
1. Copy `.env.example` to `.env` and fill in your HiveMQ Cloud credentials:
   ```bash
   CONTROLLER_KEY=ctrl_dfb935b70ece4c4a83aac555765194fd
   HIVEMQ_HOST=your-cluster-id.s1.eu.hivemq.cloud
   HIVEMQ_PORT=8883
   HIVEMQ_USERNAME=your_bedroom_username
   HIVEMQ_PASSWORD=your_bedroom_password
   ```
2. Start Node-RED:
   ```bash
   node-red
   ```
3. Open Node-RED editor in your browser (`http://localhost:1880`).
4. Click **Menu -> Import -> Select a file to import**, and choose `flow.json`.
5. Edit the **HiveMQ Cloud Broker** configuration node to enter your broker credentials (or reference the environment variables).
6. Click **Deploy**.

---

## 3. Failure & Timeout Simulation (Testing)

The flow contains inject nodes for automated and manual validation testing:
- **Mode: NORMAL**: Default execution, returns `SUCCESS` ACK and confirmed `STATE`.
- **Mode: TIMEOUT**: Intentionally ignores incoming command, letting Spring Boot sweep and report `COMMAND_TIMEOUT` after TTL expires.
- **Mode: REJECT**: Returns `REJECTED` ACK with `SIMULATED_REJECTION` code.
