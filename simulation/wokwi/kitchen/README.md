# CASAHOST Kitchen ESP32 (Wokwi)

This project simulates the existing Kitchen `ControllerNode` (ID `5`) and its
real PostgreSQL topology. The controller key is
`ctrl_94180564249047b4bb019c0c1a13565c`. It discovers devices from the retained
CASAHOST CONFIG message; the source code does not define Kitchen devices as a
replacement topology.

The configured Kitchen Light (device ID `13`) keeps its `RELAY` channel `3`
mapping to the visible Wokwi LED on ESP32 GPIO2. The Kitchen Temperature Sensor
(device ID `11`) is represented by the local BME280-compatible custom chip on
the ESP32 I²C bus (SDA GPIO21, SCL GPIO22). Its identity and channel are still
discovered from the retained CONFIG; the firmware only publishes telemetry when
the CONFIG contains the expected `TEMPERATURE_SENSOR` / `I2C` binding with
channel `1` and the read capabilities.

The firmware includes a small BME280-compatible reader, so the Wokwi project
only needs the ArduinoJson and PubSubClient libraries. This keeps browser
compilation light without changing the MQTT protocol or telemetry fields.

## Configure the local credential

1. Copy `secrets.h.example` to `secrets.h`.
2. Fill `MQTT_HOST`, `MQTT_USERNAME`, and `MQTT_PASSWORD` with the **Kitchen
   controller HiveMQ credential**. Do not use the Spring Boot, Bedroom
   Node-RED, Owner, or admin credentials.
3. Keep `MQTT_PORT` at `8883`.
4. For production-like TLS verification, add the HiveMQ Cloud root CA PEM to
   `MQTT_ROOT_CA`. If it is empty, Wokwi still uses TLS but logs that certificate
   verification is disabled for local development.
5. Do not commit `secrets.h`; it is ignored by this project.

## Start Wokwi

Open `simulation/wokwi/kitchen/` in Wokwi (or run the Wokwi CLI from that
directory after building the Arduino sketch). The project includes the ESP32,
current-limiting resistor, and the Kitchen Light LED. Open the Serial Monitor at
115200 baud.

The backend must be running and the existing Kitchen ControllerNode must remain
active. Spring Boot publishes the retained CONFIG; the ESP32 must not connect
directly to Spring Boot or to PostgreSQL.

## Verify boot and configuration

The Serial Monitor should show, without exposing credentials:

1. `WiFi connected` (from the Wokwi network)
2. `MQTT connected` on TLS port `8883`
3. `CONFIG received version 8` and the dynamically listed device registry
4. `CONFIG ACK APPLIED v8`
5. `availability: ONLINE`
6. `READY`

The BME280 chip exposes temperature and humidity controls in Wokwi. Change
either control while the simulation is running. The firmware reads the sensor
over I²C and publishes a non-retained sample every five seconds to
`casahost/v1/controllers/{controllerKey}/devices/{deviceKey}/telemetry` using
the existing CASAHOST telemetry envelope.

Spring Boot should then report the Kitchen controller's desired configuration
version `8`, applied version `8`, and online/ready availability.

## Test the Kitchen Light

From the Owner Platform, use Kitchen → Light (device ID `13`):

1. **TURN_ON**: the LED turns on, the controller logs `ACK SUCCESS`, and a
   retained state with `power: ON` is published.
2. **TURN_OFF**: the LED turns off and the retained state reports `power: OFF`.
3. **SET_BRIGHTNESS**: test `25`, `50`, and `75`. The LED duty cycle changes and
   the retained state reports the requested brightness.

Command-driven STATE echoes the same optional `requestId` as the COMMAND and
ACK. State reported independently by hardware or recovery omits `requestId`.

After CONFIG is applied and the controller reports READY, it accepts normal
commands. Command-driven STATE echoes the command `requestId`; this lightweight
simulation does not publish a startup/reconnect state snapshot. The in-process
Light output remains unchanged across a broker reconnect, while a full process
restart starts from the simulator's safe local default.

Generic ESP32/Raspberry Pi controllers still initialize hardware and apply
CONFIG before accepting commands. The Owner UI is never used as physical state
authority.

For every command, confirm the normal event sequence
`DEVICE_COMMAND_PENDING → DEVICE_COMMAND_SENT → DEVICE_COMMAND_SUCCESS →
DEVICE_STATE_CHANGED`, PostgreSQL `DeviceCommand = SUCCESS`, and the Owner UI
updates from confirmed state rather than an optimistic local value.

## Stop and restart

Stop the Wokwi simulation. The MQTT Last-Will should make Spring Boot mark the
Kitchen controller offline while the Owner devices remain visible. A command
while offline should return `422` and must not publish MQTT.

Start Wokwi again. It should reconnect Wi-Fi and HiveMQ, receive the retained
CONFIG v8, publish `CONFIG_ACK APPLIED`, report `ONLINE`, return to `READY`, and
accept Light commands again without restarting Spring Boot.

Gas telemetry is intentionally out of scope for this phase.
