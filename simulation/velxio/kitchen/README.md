# CASAHOST Kitchen — native Velxio project

This folder is a clean Velxio implementation of the existing Kitchen
ControllerNode. It uses the same controller key and CASAHOST MQTT contract as
`simulation/wokwi/kitchen/`, but does not compile or depend on the Wokwi
`bme280.chip.c` source.

## Open/import

1. Open `CASAHOST-Kitchen.vlx` in Velxio (File → Open/Import project).
2. Confirm the board is **ESP32 DevKit V1**. The `.vlx` board is registered as
   Velxio's native `esp32` board kind and should be associated automatically.
3. If this Velxio build asks for dependencies, add the two libraries in
   `libraries.json` to the board manifest. Recent Velxio versions carry this
   manifest in the imported board.
4. Copy `secrets.example.h` to `secrets.h` and fill in the Kitchen HiveMQ
   credential. Never commit `secrets.h`.

The same `sketch.ino` is also provided as a standalone file for users who
prefer creating a Velxio workspace from the folder. The `.vlx` embeds the same
source so an import is self-contained.

## Circuit and pin map

The Kitchen Light has one deterministic path in the firmware and in the
Velxio circuit:

```text
CASAHOST CONFIG: RELAY channel 3
        ↓
KITCHEN_LIGHT_GPIO = 18 (ESP32 D18)
        ↓
220 Ω current-limiting resistor → LED anode; LED cathode → GND
```

GPIO18 is a general-purpose output on the ESP32 DevKit V1 and avoids the
boot-strapping role of GPIO2. It is separate from all three sensor inputs.
The circuit remains a direct GPIO/resistor/LED path: no relay, transistor,
extra inversion, second LED, or simulator-only switch is involved.

| Function | Pin | Direction / signal | Active level |
| --- | --- | --- | --- |
| Kitchen Light (RELAY channel 3) | GPIO18 / D18 | Output / digital, PWM for intermediate brightness | HIGH = ON |
| Temperature | GPIO35 / D35 | Input / analog | N/A |
| Humidity | GPIO32 / D32 | Input / analog | N/A |
| Gas | GPIO34 / D34 | Input / analog | N/A |

- Native Velxio potentiometer (temperature control, raw 0..1023): VCC → 3V3,
  GND → GND, SIG → GPIO35.
- Native Velxio potentiometer (humidity control, raw 0..1023): VCC → 3V3,
  GND → GND, SIG → GPIO32.
- Native Velxio potentiometer (gas control, raw 0..1023): VCC → 3V3, GND →
  GND, SIG → GPIO34. This is the interactive analogue adapter for the
  configured `GAS_SENSOR`.

The temperature and humidity controls are a lightweight simulator adapter for
the configured `TEMPERATURE_SENSOR`. They are sampled through real ESP32 ADC
inputs and published with the unchanged canonical `temperature` and `humidity`
fields. This avoids a Wokwi-only BME280/custom-chip dependency while keeping
both values interactive in Velxio. Temperature, humidity, and gas remain
available at the same time; the simulator simply uses three native controls
instead of compiling a heavy BME280 emulation chip.

The firmware learns the actual device keys, capabilities, and logical binding
channels from the retained CASAHOST CONFIG. It does not hard-code device IDs.
Only the simulation's logical channel-to-pin mapping is fixed: RELAY channel 3
maps to `KITCHEN_LIGHT_GPIO` (GPIO18). A missing, non-RELAY, or unsupported
CONFIG binding is rejected; it never falls through to another output.

## Run

1. Start Spring Boot and make sure the Kitchen ControllerNode can publish its
   retained CONFIG.
2. Ensure HiveMQ Cloud is reachable and run only one Kitchen simulator at a
   time (the controller key is shared with the Wokwi reference).
3. Press **Compile**, then **Run**, and open Serial at 115200 baud.
4. Expected markers are `[BOOT]`, `[WiFi]`, `[MQTT]`, `[CONFIG]`, `[READY]`,
   `[BOOT_SYNC]`, and `[TELEMETRY]`.

To compile the standalone firmware independently of Velxio, run
`./compile.ps1 -ArduinoCliPath <path-to-arduino-cli.exe>`. The helper stages
the source as `Kitchen/Kitchen.ino` (Arduino CLI requires the sketch folder
and primary `.ino` filename to match) and targets `esp32:esp32:esp32`. It
does not copy real credentials. Optional local-only diagnostics can be
compiled with `-SelfTest` or `-SerialDiagnostic`.

The simulator uses TLS on port 8883. `setInsecure()` is used only when the
optional CA macro is empty, which is suitable for Velxio local simulation;
real hardware should use a verified HiveMQ root CA.

The firmware keeps compatibility branches for Arduino-ESP32 2.x (the
Velxio emulator line) and 3.x (current local ESP32 toolchains). The project
uses only the two application libraries listed above, with no custom sensor
runtime or Wokwi chip compilation step.

## Interact with sensors

- The three controls now expose the full native Velxio potentiometer range
  (0..1023), so they are not capped at a small 0..10-looking range. The
  firmware reads them at 12-bit ESP32 resolution (0..4095) and maps them to
  the real CASAHOST fields:
  - temperature: 0..50 °C
  - humidity: 0..100 %
  - gasLevelPercent: 0..100 %
- Move a control while the simulation is running; the next telemetry publish
  (about every five seconds) carries the new value. For C2A testing, use the
  temperature control to cross the configured threshold without rebuilding.

These are real component-to-firmware paths, not backend-generated values, so
the existing C2A telemetry rules can be tested unchanged.

## Light and request correlation

On startup, GPIO18 is configured as an output and driven OFF before network
setup. The optional `CASAHOST_VELXIO_SELF_TEST` build flag performs one brief
ON pulse followed by OFF before normal CASAHOST operation. It defaults to
disabled. The optional `CASAHOST_VELXIO_SERIAL_DIAGNOSTIC` flag also defaults
to disabled and accepts local serial `LIGHT ON` / `LIGHT OFF` commands only;
it is a simulation-development diagnostic, not an Owner-facing path.

From Owner Web, use the configured Kitchen Light:

- `TURN_ON` and `TURN_OFF` drive the simulated LED on GPIO18 through
  the 220 Ω resistor.
- `SET_BRIGHTNESS` accepts 0..100 and uses ESP32 LEDC PWM; the 0% and 100%
  endpoints also set the GPIO level explicitly so Velxio's LED renderer cannot
  miss a full-off/full-on command.
- One `setKitchenLight(...)` driver owns the active-level conversion and all
  Light GPIO writes. CONFIG resolution and command parsing do not write the
  pin directly. A success ACK is published only after the driver succeeds and
  the in-memory state is assigned.

For a command request `X`, Serial and MQTT should show `COMMAND X`, `ACK X`,
and `STATE X`. The state payload contains `stateReason: "COMMAND"` and the
same exact request ID.

## Reconnect and BOOT_SYNC checks

After CONFIG is accepted, the controller reports ONLINE/READY and publishes
one retained actuator snapshot per accepted CONFIG version with:

```json
{"deviceKey":"<dynamic>","stateReason":"BOOT_SYNC",
 "state":{"power":"OFF","brightness":100},"protocolVersion":"1"}
```

BOOT_SYNC never contains a requestId. A process restart initializes the local
light OFF, so actual simulator state wins over stale Owner UI state and the
backend reconciles to OFF. A broker reconnect keeps the in-process light
state, reapplies retained CONFIG, and publishes that actual state as
BOOT_SYNC; it does not reset the light merely because MQTT disconnected.

To test:

1. Turn the light ON and set brightness to 50.
2. Restart the Velxio simulation: expect BOOT_SYNC OFF with no requestId and
   the Owner toggle to reconcile OFF.
3. With the process still running, interrupt/reconnect MQTT: expect the local
   light to remain ON/50 and a BOOT_SYNC snapshot to report ON/50.
4. Send a new Owner command after reconnect and verify its new request ID is
   echoed in ACK and COMMAND STATE.

No `DEVICE_STATE_CHANGED` Rule evaluator is included in this simulator; that
remains a backend phase concern. No backend, MQTT topic, Wokwi, Node-RED,
frontend, or mobile files are changed by this project.

## Troubleshooting

- `CONTROLLER_NOT_READY`: confirm Spring is running and the retained CONFIG is
  published for the Kitchen controller key.
- MQTT connection failures: check the local HiveMQ host/username/password,
  port 8883, and that only one simulator owns the test client identity.
- No environment telemetry: confirm the temperature/humidity potentiometer
  SIG wires are connected to GPIO35/GPIO32; the dynamic registry still
  determines the destination device key. Verify the raw control is moved over
  most of its 0..1023 range.
- No gas changes: move the potentiometer and confirm SIG is wired to GPIO34.
- No LED response: open the imported circuit and verify the green wire is
  `D18 → resistor pin 1 → resistor pin 2 → LED A`, while LED C is connected
  to `GND.1`. The CONFIG binding must use `RELAY` channel 3; the firmware maps
  that logical channel to GPIO18. Check Serial for `[CONFIG] ... mapping
  rejected`, `[KITCHEN] output failed`, and the resolved channel/GPIO/operation
  diagnostics before investigating circuit rendering.

The separate `custom-chips/` directory is intentionally absent. The project
uses Velxio-native interactive potentiometers as the lightweight environment
adapter, so there is no custom chip or Wokwi API to compile. This keeps the
ESP32 build light and guarantees no `chip.c` is included in the firmware
compile.
