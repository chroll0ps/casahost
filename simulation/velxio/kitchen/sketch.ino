/*
 * CASAHOST Kitchen Controller - native Velxio build
 *
 * This sketch intentionally contains only ESP32 firmware.  There is no Wokwi
 * custom-chip source in this file or in the ESP32 file group.
 *
 * Physical simulation adapter:
 *   - GPIO18: Kitchen Light (logical RELAY channel 3, active high)
 *   - GPIO35: native Velxio potentiometer (temperature, full ADC range)
 *   - GPIO32: native Velxio potentiometer (humidity, full ADC range)
 *   - GPIO34: native Velxio potentiometer (gas, full ADC range)
 *
 * The backend remains the authority for the device registry.  Sensor/device
 * keys are learned from the retained CONFIG payload at runtime.
 */

#include <Arduino.h>
#include <ArduinoJson.h>
#include <PubSubClient.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>

// Simulation-only diagnostics. Keep both disabled for normal runs. Arduino
// CLI can enable them with -DCASAHOST_VELXIO_SELF_TEST=1 or
// -DCASAHOST_VELXIO_SERIAL_DIAGNOSTIC=1.
#ifndef CASAHOST_VELXIO_SELF_TEST
#define CASAHOST_VELXIO_SELF_TEST 0
#endif

#ifndef CASAHOST_VELXIO_SERIAL_DIAGNOSTIC
#define CASAHOST_VELXIO_SERIAL_DIAGNOSTIC 0
#endif

#if __has_include("secrets.h")
#include "secrets.h"
#else
#define WIFI_SSID "Velxio-GUEST"
#define WIFI_PASSWORD ""
#define MQTT_HOST "YOUR_HIVEMQ_HOST"
#define MQTT_PORT 8883
#define MQTT_USERNAME "YOUR_MQTT_USERNAME"
#define MQTT_PASSWORD "YOUR_MQTT_PASSWORD"
#define MQTT_ROOT_CA ""
#define MQTT_CLIENT_ID "casahost-kitchen-velxio-test-01"
#endif

namespace {

constexpr char CONTROLLER_KEY[] =
    "ctrl_94180564249047b4bb019c0c1a13565c";

// GPIO18 is a free general-purpose output on the ESP32 DevKit V1. It avoids
// GPIO2's boot-strapping role and does not overlap the sensor or UART pins.
constexpr uint8_t KITCHEN_LIGHT_GPIO = 18;
constexpr int KITCHEN_LIGHT_RELAY_CHANNEL = 3;
constexpr bool KITCHEN_LIGHT_ACTIVE_HIGH = true;
constexpr uint8_t TEMPERATURE_PIN = 35;
constexpr uint8_t HUMIDITY_PIN = 32;
constexpr uint8_t GAS_PIN = 34;
constexpr uint8_t LIGHT_PWM_CHANNEL = 0;
constexpr uint8_t PWM_BITS = 13;
constexpr uint32_t PWM_FREQUENCY = 5000;
constexpr uint32_t PWM_MAX = (1UL << PWM_BITS) - 1;
constexpr int ADC_MAX_VALUE = 4095;

constexpr size_t MAX_RUNTIME_DEVICES = 16;
constexpr unsigned long WIFI_RETRY_MS = 5000;
constexpr unsigned long MQTT_RETRY_MS = 5000;
constexpr unsigned long TELEMETRY_INTERVAL_MS = 5000;
constexpr unsigned long RECENT_COMMAND_TTL_MS = 120000;
constexpr size_t MAX_RECENT_COMMANDS = 64;

struct DeviceRuntime {
  String deviceKey;
  String deviceType;
  String bindingType;
  int bindingChannel = -1;
  int outputPin = -1;
  int analogPin = -1;
  bool turnOn = false;
  bool turnOff = false;
  bool brightness = false;
  bool temperature = false;
  bool humidity = false;
  bool gas = false;
  bool powerOn = false;
  uint8_t brightnessValue = 100;
};

struct RuntimeSnapshot {
  String deviceKey;
  String deviceType;
  bool powerOn = false;
  uint8_t brightnessValue = 100;
};

struct RecentCommand {
  bool valid = false;
  String requestId;
  String deviceKey;
  String capability;
  String status;
  String errorCode;
  bool hasState = false;
  bool powerOn = false;
  uint8_t brightnessValue = 100;
  unsigned long expiresAt = 0;
};

WiFiClientSecure tlsClient;
PubSubClient mqttClient(tlsClient);

DeviceRuntime runtimeDevices[MAX_RUNTIME_DEVICES];
size_t runtimeDeviceCount = 0;

String configTopic;
String commandTopic;
String ackTopic;
String availabilityTopic;

DeviceRuntime* environmentDevice = nullptr;
DeviceRuntime* gasDevice = nullptr;

long appliedConfigVersion = 0;
long bootSyncConfigVersion = 0;
bool configReady = false;
bool environmentReady = false;
bool gasReady = false;
bool wifiAnnounced = false;
bool kitchenLightReady = false;
bool kitchenLightPwmAttached = false;
unsigned long lastWifiAttempt = 0;
unsigned long lastMqttAttempt = 0;
unsigned long lastEnvironmentTelemetry = 0;
unsigned long lastGasTelemetry = 0;
RecentCommand recentCommands[MAX_RECENT_COMMANDS];
size_t recentCommandCursor = 0;

void publishCommandAck(const char* requestId, const char* deviceKey,
                       const char* status, const char* errorCode);
void publishLightState(const DeviceRuntime& device, const char* requestId,
                       const char* reason);

struct RelayOutputMapping {
  int channel;
  uint8_t gpio;
};

constexpr RelayOutputMapping RELAY_OUTPUTS[] = {
    {KITCHEN_LIGHT_RELAY_CHANNEL, KITCHEN_LIGHT_GPIO},
};

int relayChannelToPin(const int channel) {
  for (const RelayOutputMapping& mapping : RELAY_OUTPUTS) {
    if (mapping.channel == channel) {
      return mapping.gpio;
    }
  }
  return -1;
}

int analogChannelToPin(const int channel) {
  return channel == 2 ? GAS_PIN : -1;
}

bool equalsIgnoreCase(const String& value, const char* expected) {
  return value.equalsIgnoreCase(expected);
}

bool hasCapability(const JsonArray& capabilities, const char* expected) {
  for (JsonVariant capability : capabilities) {
    const char* code = capability.as<const char*>();
    if (code != nullptr && String(code).equalsIgnoreCase(expected)) {
      return true;
    }
  }
  return false;
}

DeviceRuntime* findDevice(const String& key) {
  for (size_t i = 0; i < runtimeDeviceCount; ++i) {
    if (runtimeDevices[i].deviceKey == key) {
      return &runtimeDevices[i];
    }
  }
  return nullptr;
}

RecentCommand* findRecentCommand(const String& requestId) {
  const unsigned long now = millis();
  for (size_t i = 0; i < MAX_RECENT_COMMANDS; ++i) {
    RecentCommand& recent = recentCommands[i];
    if (!recent.valid) {
      continue;
    }
    if (recent.expiresAt <= now) {
      recent.valid = false;
      continue;
    }
    if (recent.requestId == requestId) {
      return &recent;
    }
  }
  return nullptr;
}

RecentCommand& rememberRecentCommand(const String& requestId,
                                     const String& deviceKey,
                                     const String& capability,
                                     const char* status,
                                     const char* errorCode,
                                     const DeviceRuntime* device) {
  RecentCommand& recent = recentCommands[recentCommandCursor++ % MAX_RECENT_COMMANDS];
  recent = RecentCommand{};
  recent.valid = true;
  recent.requestId = requestId;
  recent.deviceKey = deviceKey;
  recent.capability = capability;
  recent.status = status == nullptr ? "FAILED" : status;
  recent.errorCode = errorCode == nullptr ? "" : errorCode;
  recent.expiresAt = millis() + RECENT_COMMAND_TTL_MS;
  if (device != nullptr) {
    recent.hasState = true;
    recent.powerOn = device->powerOn;
    recent.brightnessValue = device->brightnessValue;
  }
  return recent;
}

void replayRecentCommand(const RecentCommand& recent) {
  publishCommandAck(recent.requestId.c_str(), recent.deviceKey.c_str(),
                    recent.status.c_str(),
                    recent.errorCode.length() == 0 ? nullptr : recent.errorCode.c_str());
  if (recent.hasState && recent.status.equalsIgnoreCase("SUCCESS")) {
    DeviceRuntime* device = findDevice(recent.deviceKey);
    if (device != nullptr) {
      const bool currentPower = device->powerOn;
      const uint8_t currentBrightness = device->brightnessValue;
      device->powerOn = recent.powerOn;
      device->brightnessValue = recent.brightnessValue;
      publishLightState(*device, recent.requestId.c_str(), "COMMAND");
      device->powerOn = currentPower;
      device->brightnessValue = currentBrightness;
    }
  }
}

const RuntimeSnapshot* findSnapshot(
    RuntimeSnapshot* snapshots,
    const size_t count,
    const String& key
) {
  for (size_t i = 0; i < count; ++i) {
    if (snapshots[i].deviceKey == key) {
      return &snapshots[i];
    }
  }
  return nullptr;
}

bool detachKitchenLightPwm() {
  if (!kitchenLightPwmAttached) {
    return true;
  }
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  const bool detached = ledcDetach(KITCHEN_LIGHT_GPIO);
#else
  ledcDetachPin(KITCHEN_LIGHT_GPIO);
  const bool detached = true;
#endif
  if (detached) {
    kitchenLightPwmAttached = false;
  }
  return detached;
}

bool attachKitchenLightPwm() {
  if (kitchenLightPwmAttached) {
    return true;
  }
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  kitchenLightPwmAttached = ledcAttach(
      KITCHEN_LIGHT_GPIO, PWM_FREQUENCY, PWM_BITS);
#else
  const double configuredFrequency = ledcSetup(
      LIGHT_PWM_CHANNEL, PWM_FREQUENCY, PWM_BITS);
  kitchenLightPwmAttached = configuredFrequency > 0.0 &&
      ledcAttachPin(KITCHEN_LIGHT_GPIO, LIGHT_PWM_CHANNEL);
#endif
  return kitchenLightPwmAttached;
}

bool writeKitchenLightPwm(const uint32_t duty) {
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  return ledcWrite(KITCHEN_LIGHT_GPIO, duty);
#else
  return ledcWrite(LIGHT_PWM_CHANNEL, duty);
#endif
}

// The only function that drives the simulated Kitchen Light. Digital ON/OFF
// endpoints use a detached GPIO output so Velxio sees a stable HIGH/LOW level;
// intermediate brightness continues to use ESP32 LEDC PWM.
bool setKitchenLight(const bool on, const uint8_t brightness = 100) {
  const bool effectiveOn = on && brightness > 0;
  const bool usePwm = effectiveOn && brightness < 100;

  if (usePwm) {
    if (!attachKitchenLightPwm()) {
      Serial.println("[KITCHEN] light output failed: PWM attach");
      return false;
    }

    const uint32_t activeDuty =
        (static_cast<uint32_t>(brightness) * PWM_MAX) / 100U;
    const uint32_t physicalDuty = KITCHEN_LIGHT_ACTIVE_HIGH
        ? activeDuty
        : PWM_MAX - activeDuty;
    if (!writeKitchenLightPwm(physicalDuty)) {
      (void)detachKitchenLightPwm();
      pinMode(KITCHEN_LIGHT_GPIO, OUTPUT);
      digitalWrite(KITCHEN_LIGHT_GPIO,
          KITCHEN_LIGHT_ACTIVE_HIGH ? LOW : HIGH);
      Serial.println("[KITCHEN] light output failed: PWM write");
      return false;
    }
  } else {
    if (!detachKitchenLightPwm()) {
      Serial.println("[KITCHEN] light output failed: PWM detach");
      return false;
    }
    pinMode(KITCHEN_LIGHT_GPIO, OUTPUT);
    const bool driveActive = effectiveOn;
    const uint8_t physicalLevel = (driveActive == KITCHEN_LIGHT_ACTIVE_HIGH)
        ? HIGH
        : LOW;
    digitalWrite(KITCHEN_LIGHT_GPIO, physicalLevel);
  }

  Serial.print("[KITCHEN] logical state=");
  Serial.print(effectiveOn ? "ON" : "OFF");
  Serial.print(" gpio=");
  Serial.print(KITCHEN_LIGHT_GPIO);
  Serial.print(" physical level=");
  if (usePwm) {
    Serial.print(KITCHEN_LIGHT_ACTIVE_HIGH ? "PWM_ACTIVE_HIGH" : "PWM_ACTIVE_LOW");
  } else {
    const bool activeLevel = effectiveOn;
    Serial.print((activeLevel == KITCHEN_LIGHT_ACTIVE_HIGH) ? "HIGH" : "LOW");
  }
  Serial.print(" brightness=");
  Serial.println(effectiveOn ? brightness : 0);
  return true;
}

bool initializeKitchenLightOutput() {
  kitchenLightReady = setKitchenLight(false, 100);
  Serial.print("[KITCHEN] light output initialization=");
  Serial.println(kitchenLightReady ? "READY / OFF" : "FAILED");
  return kitchenLightReady;
}

#if CASAHOST_VELXIO_SELF_TEST
void runKitchenLightSelfTest() {
  Serial.println("[KITCHEN_SELF_TEST] GPIO/LED ON pulse");
  if (!setKitchenLight(true, 100)) {
    Serial.println("[KITCHEN_SELF_TEST] ON failed");
    return;
  }
  delay(400);
  Serial.println("[KITCHEN_SELF_TEST] GPIO/LED OFF");
  if (!setKitchenLight(false, 100)) {
    Serial.println("[KITCHEN_SELF_TEST] OFF failed");
  }
  delay(100);
}
#endif

#if CASAHOST_VELXIO_SERIAL_DIAGNOSTIC
void serviceKitchenLightSerialDiagnostic() {
  if (Serial.available() <= 0) {
    return;
  }
  String command = Serial.readStringUntil('\n');
  command.trim();
  if (command.equalsIgnoreCase("LIGHT ON")) {
    Serial.println("[KITCHEN_DIAGNOSTIC] direct LIGHT ON");
    (void)setKitchenLight(true, 100);
  } else if (command.equalsIgnoreCase("LIGHT OFF")) {
    Serial.println("[KITCHEN_DIAGNOSTIC] direct LIGHT OFF");
    (void)setKitchenLight(false, 100);
  }
}
#endif

bool buildRuntimeRegistry(JsonObject root) {
  JsonArray configuredDevices = root["devices"].as<JsonArray>();
  if (configuredDevices.isNull()) {
    return false;
  }

  RuntimeSnapshot previous[MAX_RUNTIME_DEVICES];
  const size_t previousCount = runtimeDeviceCount;
  for (size_t i = 0; i < previousCount; ++i) {
    previous[i].deviceKey = runtimeDevices[i].deviceKey;
    previous[i].deviceType = runtimeDevices[i].deviceType;
    previous[i].powerOn = runtimeDevices[i].powerOn;
    previous[i].brightnessValue = runtimeDevices[i].brightnessValue;
  }

  runtimeDeviceCount = 0;
  environmentDevice = nullptr;
  gasDevice = nullptr;

  for (JsonObject configured : configuredDevices) {
    if (runtimeDeviceCount >= MAX_RUNTIME_DEVICES) {
      break;
    }

    const char* key = configured["deviceKey"] | "";
    const char* type = configured["deviceType"] | "";
    if (key[0] == '\0' || type[0] == '\0') {
      continue;
    }

    DeviceRuntime& device = runtimeDevices[runtimeDeviceCount++];
    device = DeviceRuntime{};
    device.deviceKey = key;
    device.deviceType = type;

    JsonObject binding = configured["binding"].as<JsonObject>();
    device.bindingType = binding["bindingType"] | "";
    JsonObject bindingConfig = binding["bindingConfig"].as<JsonObject>();
    device.bindingChannel = bindingConfig["channel"] | -1;

    JsonArray capabilities = configured["capabilities"].as<JsonArray>();
    device.turnOn = hasCapability(capabilities, "TURN_ON");
    device.turnOff = hasCapability(capabilities, "TURN_OFF");
    device.brightness = hasCapability(capabilities, "SET_BRIGHTNESS");
    device.temperature = hasCapability(capabilities, "READ_TEMPERATURE");
    device.humidity = hasCapability(capabilities, "READ_HUMIDITY");
    device.gas = hasCapability(capabilities, "READ_GAS");

    const RuntimeSnapshot* old = findSnapshot(previous, previousCount, device.deviceKey);
    if (old != nullptr && old->deviceType.equalsIgnoreCase(device.deviceType)) {
      device.powerOn = old->powerOn;
      device.brightnessValue = old->brightnessValue;
    }

    if (equalsIgnoreCase(device.deviceType, "LIGHT")) {
      const bool relayBinding = equalsIgnoreCase(device.bindingType, "RELAY");
      device.outputPin = relayBinding
          ? relayChannelToPin(device.bindingChannel)
          : -1;
      if (device.outputPin != KITCHEN_LIGHT_GPIO || !kitchenLightReady) {
        Serial.print("[CONFIG] Kitchen Light mapping rejected channel=");
        Serial.print(device.bindingChannel);
        Serial.print(" binding=");
        Serial.print(device.bindingType);
        Serial.print(" expected=RELAY/");
        Serial.print(KITCHEN_LIGHT_RELAY_CHANNEL);
        Serial.print(" -> GPIO");
        Serial.println(KITCHEN_LIGHT_GPIO);
        device.outputPin = -1;
      } else if (!setKitchenLight(device.powerOn, device.brightnessValue)) {
        Serial.println("[CONFIG] Kitchen Light state could not be applied");
        device.outputPin = -1;
      }
    } else if (equalsIgnoreCase(device.deviceType, "TEMPERATURE_SENSOR") &&
               (device.temperature || device.humidity)) {
      // The logical CONFIG remains unchanged.  Velxio's native interactive
      // potentiometers provide the temperature/humidity adapter inputs.
      environmentDevice = &device;
    } else if (equalsIgnoreCase(device.deviceType, "GAS_SENSOR") && device.gas) {
      device.analogPin = analogChannelToPin(device.bindingChannel);
      gasDevice = &device;
    }

    Serial.print("[CONFIG] device=");
    Serial.print(device.deviceKey);
    Serial.print(" type=");
    Serial.print(device.deviceType);
    Serial.print(" binding=");
    Serial.print(device.bindingType);
    Serial.print(" channel=");
    Serial.print(device.bindingChannel);
    Serial.print(" outputPin=");
    Serial.print(device.outputPin);
    Serial.print(" analogPin=");
    Serial.println(device.analogPin);
  }

  Serial.print("[CONFIG] runtimeDevices=");
  Serial.println(runtimeDeviceCount);
  return runtimeDeviceCount > 0;
}

void initializeSensors() {
  environmentReady = false;
  gasReady = false;
  lastEnvironmentTelemetry = 0;
  lastGasTelemetry = 0;

  if (environmentDevice != nullptr) {
    // Velxio exposes potentiometer outputs as the full ESP32 ADC range.
    // Selecting 12-bit resolution keeps the control range 0..4095 and
    // prevents the engineering values from being compressed to ~0..10.
    analogReadResolution(12);
    pinMode(TEMPERATURE_PIN, INPUT);
    pinMode(HUMIDITY_PIN, INPUT);
    environmentReady = true;
    Serial.print("[TELEMETRY] analogue environment inputs ready temperature GPIO=");
    Serial.print(TEMPERATURE_PIN);
    Serial.print(" humidity GPIO=");
    Serial.println(HUMIDITY_PIN);
  } else {
    Serial.println("[TELEMETRY] no configured temperature/humidity device");
  }

  if (gasDevice != nullptr && gasDevice->analogPin >= 0) {
    analogReadResolution(12);
    pinMode(gasDevice->analogPin, INPUT);
    gasReady = true;
    Serial.print("[TELEMETRY] gas input ready GPIO=");
    Serial.println(gasDevice->analogPin);
  } else {
    Serial.println("[TELEMETRY] no configured gas input");
  }
}

String deviceStateTopic(const String& key) {
  return String("casahost/v1/controllers/") + CONTROLLER_KEY +
      "/devices/" + key + "/state";
}

String deviceTelemetryTopic(const String& key) {
  return String("casahost/v1/controllers/") + CONTROLLER_KEY +
      "/devices/" + key + "/telemetry";
}

void publishAvailability(const char* status) {
  StaticJsonDocument<256> document;
  document["controllerKey"] = CONTROLLER_KEY;
  document["status"] = status;
  document["protocolVersion"] = "1";
  String payload;
  serializeJson(document, payload);
  mqttClient.publish(availabilityTopic.c_str(), payload.c_str(), true);
  Serial.print("[MQTT] availability=");
  Serial.println(status);
}

void publishConfigAck(long version, const char* status, const char* errorCode) {
  StaticJsonDocument<384> document;
  document["controllerKey"] = CONTROLLER_KEY;
  document["configurationVersion"] = version;
  document["status"] = status;
  document["errorCode"] = errorCode;
  document["protocolVersion"] = "1";
  String payload;
  serializeJson(document, payload);
  const String topic = configTopic + "/ack";
  mqttClient.publish(topic.c_str(), payload.c_str(), false);
  Serial.print("[CONFIG] ACK ");
  Serial.print(status);
  Serial.print(" v");
  Serial.println(version);
}

void publishCommandAck(
    const char* requestId,
    const char* deviceKey,
    const char* status,
    const char* errorCode
) {
  StaticJsonDocument<512> document;
  document["requestId"] = requestId;
  document["deviceKey"] = deviceKey;
  document["status"] = status;
  document["errorCode"] = errorCode;
  document["protocolVersion"] = "1";
  String payload;
  serializeJson(document, payload);
  mqttClient.publish(ackTopic.c_str(), payload.c_str(), false);
  Serial.print("[ACK] ");
  Serial.print(status);
  Serial.print(" requestId=");
  Serial.println(requestId);
}

void publishLightState(
    const DeviceRuntime& device,
    const char* requestId,
    const char* reason
) {
  StaticJsonDocument<384> document;
  document["deviceKey"] = device.deviceKey;
  if (requestId != nullptr && requestId[0] != '\0') {
    document["requestId"] = requestId;
  }
  if (reason != nullptr && reason[0] != '\0') {
    document["stateReason"] = reason;
  }
  JsonObject state = document.createNestedObject("state");
  state["power"] = device.powerOn ? "ON" : "OFF";
  state["brightness"] = device.brightnessValue;
  document["protocolVersion"] = "1";
  String payload;
  serializeJson(document, payload);
  const String topic = deviceStateTopic(device.deviceKey);
  if (!mqttClient.publish(topic.c_str(), payload.c_str(), true)) {
    Serial.println("[STATE] publish failed");
    return;
  }
  Serial.print("[STATE] ");
  Serial.print(reason == nullptr ? "UNKNOWN" : reason);
  Serial.print(" power=");
  Serial.print(device.powerOn ? "ON" : "OFF");
  Serial.print(" brightness=");
  Serial.print(device.brightnessValue);
  Serial.print(" requestId=");
  Serial.println(requestId == nullptr ? "NONE" : requestId);
}

void publishBootSync() {
  if (!configReady || !mqttClient.connected() ||
      bootSyncConfigVersion == appliedConfigVersion) {
    return;
  }

  Serial.println("[BOOT_SYNC] publishing actual actuator state");
  for (size_t i = 0; i < runtimeDeviceCount; ++i) {
    DeviceRuntime& device = runtimeDevices[i];
    if (equalsIgnoreCase(device.deviceType, "LIGHT") && device.outputPin >= 0) {
      // Deliberately no requestId: a controller reboot/reconnect cannot carry
      // an old command's causal identity into a reconciliation snapshot.
      publishLightState(device, nullptr, "BOOT_SYNC");
    }
  }
  bootSyncConfigVersion = appliedConfigVersion;
}

void publishEnvironmentTelemetry() {
  if (!configReady || !mqttClient.connected() || !environmentReady || environmentDevice == nullptr) {
    return;
  }
  const unsigned long now = millis();
  if (lastEnvironmentTelemetry != 0 && now - lastEnvironmentTelemetry < TELEMETRY_INTERVAL_MS) {
    return;
  }

  const int temperatureRaw = analogRead(TEMPERATURE_PIN);
  const int humidityRaw = analogRead(HUMIDITY_PIN);
  const int boundedTemperature = temperatureRaw < 0 ? 0 : (temperatureRaw > ADC_MAX_VALUE ? ADC_MAX_VALUE : temperatureRaw);
  const int boundedHumidity = humidityRaw < 0 ? 0 : (humidityRaw > ADC_MAX_VALUE ? ADC_MAX_VALUE : humidityRaw);
  // Native Velxio potentiometers are interactive simulator controls. Their
  // values are sampled through real ESP32 ADC inputs and adapted to the same
  // CASAHOST temperature (0..50 C) and humidity (0..100 %) fields.
  const float temperature = static_cast<float>(boundedTemperature) * 50.0f / static_cast<float>(ADC_MAX_VALUE);
  const float humidity = static_cast<float>(boundedHumidity) * 100.0f / static_cast<float>(ADC_MAX_VALUE);

  StaticJsonDocument<384> document;
  document["deviceKey"] = environmentDevice->deviceKey;
  JsonObject telemetry = document.createNestedObject("telemetry");
  if (environmentDevice->temperature) {
    telemetry["temperature"] = temperature;
  }
  if (environmentDevice->humidity) {
    telemetry["humidity"] = humidity;
  }
  document["protocolVersion"] = "1";
  String payload;
  serializeJson(document, payload);
  if (!mqttClient.publish(deviceTelemetryTopic(environmentDevice->deviceKey).c_str(), payload.c_str(), false)) {
    Serial.println("[TELEMETRY] environment publish failed");
    return;
  }
  lastEnvironmentTelemetry = now;
  Serial.print("[TELEMETRY] temperature=");
  Serial.print(temperature, 2);
  Serial.print(" humidity=");
  Serial.println(humidity, 2);
}

void publishGasTelemetry() {
  if (!configReady || !mqttClient.connected() || !gasReady || gasDevice == nullptr) {
    return;
  }
  const unsigned long now = millis();
  if (lastGasTelemetry != 0 && now - lastGasTelemetry < TELEMETRY_INTERVAL_MS) {
    return;
  }

  const int raw = analogRead(gasDevice->analogPin);
  const int bounded = raw < 0 ? 0 : (raw > ADC_MAX_VALUE ? ADC_MAX_VALUE : raw);
  const uint8_t percent = static_cast<uint8_t>((static_cast<long>(bounded) * 100L + (ADC_MAX_VALUE / 2)) / ADC_MAX_VALUE);

  StaticJsonDocument<256> document;
  document["deviceKey"] = gasDevice->deviceKey;
  JsonObject telemetry = document.createNestedObject("telemetry");
  telemetry["gasLevelPercent"] = percent;
  document["protocolVersion"] = "1";
  String payload;
  serializeJson(document, payload);
  if (!mqttClient.publish(deviceTelemetryTopic(gasDevice->deviceKey).c_str(), payload.c_str(), false)) {
    Serial.println("[TELEMETRY] gas publish failed");
    return;
  }
  lastGasTelemetry = now;
  Serial.print("[TELEMETRY] gasLevelPercent=");
  Serial.println(percent);
}

void handleConfig(const uint8_t* bytes, unsigned int length) {
  StaticJsonDocument<8192> document;
  if (deserializeJson(document, bytes, length)) {
    configReady = false;
    bootSyncConfigVersion = 0;
    Serial.println("[CONFIG] invalid JSON");
    return;
  }

  JsonObject root = document.as<JsonObject>();
  const char* incomingKey = root["controllerKey"] | "";
  const long version = root["configurationVersion"] | 0L;

  if (String(incomingKey) != CONTROLLER_KEY || version <= 0 || !buildRuntimeRegistry(root)) {
    configReady = false;
    bootSyncConfigVersion = 0;
    publishConfigAck(version, "REJECTED", "INVALID_CONFIGURATION");
    return;
  }

  initializeSensors();
  appliedConfigVersion = version;
  configReady = true;
  publishConfigAck(appliedConfigVersion, "APPLIED", nullptr);
  publishAvailability("ONLINE");
  if (mqttClient.subscribe(commandTopic.c_str(), 1)) {
    Serial.println("[BOOT] command subscription active");
  }
  Serial.println("[BOOT] READY");
  publishBootSync();
}

void handleCommand(const uint8_t* bytes, unsigned int length) {
  StaticJsonDocument<2048> document;
  if (deserializeJson(document, bytes, length)) {
    Serial.println("[COMMAND] invalid JSON");
    publishCommandAck(nullptr, nullptr, "REJECTED", "MALFORMED_COMMAND");
    return;
  }

  const char* requestId = document["requestId"] | "";
  const char* deviceKey = document["deviceKey"] | "";
  const char* capability = document["capabilityCode"] | "";
  if (requestId[0] == '\0' || deviceKey[0] == '\0' || capability[0] == '\0') {
    Serial.println("[COMMAND] malformed command");
    publishCommandAck(requestId, deviceKey, "REJECTED", "MALFORMED_COMMAND");
    return;
  }

  const String request(requestId);
  RecentCommand* duplicate = findRecentCommand(request);
  if (duplicate != nullptr) {
    Serial.print("[COMMAND] duplicate requestId=");
    Serial.println(request);
    replayRecentCommand(*duplicate);
    return;
  }

  DeviceRuntime* device = configReady ? findDevice(deviceKey) : nullptr;
  if (device == nullptr || device->outputPin < 0) {
    Serial.println("[KITCHEN] Light resolution/mapping failed; output not applied");
    publishCommandAck(requestId, deviceKey, "REJECTED", configReady ? "DEVICE_NOT_CONFIGURED" : "CONTROLLER_NOT_READY");
    rememberRecentCommand(request, deviceKey, capability, "REJECTED",
                          configReady ? "DEVICE_NOT_CONFIGURED" : "CONTROLLER_NOT_READY", nullptr);
    return;
  }

  const String command(capability);
  bool nextPowerOn = device->powerOn;
  uint8_t nextBrightnessValue = device->brightnessValue;
  if ((command.equalsIgnoreCase("TURN_ON") && !device->turnOn) ||
      (command.equalsIgnoreCase("TURN_OFF") && !device->turnOff) ||
      (command.equalsIgnoreCase("SET_BRIGHTNESS") && !device->brightness)) {
    publishCommandAck(requestId, deviceKey, "REJECTED", "UNSUPPORTED_CAPABILITY");
    rememberRecentCommand(request, deviceKey, capability, "REJECTED", "UNSUPPORTED_CAPABILITY", nullptr);
    return;
  }

  if (command.equalsIgnoreCase("TURN_ON")) {
    if (nextBrightnessValue == 0) {
      nextBrightnessValue = 100;
    }
    nextPowerOn = true;
  } else if (command.equalsIgnoreCase("TURN_OFF")) {
    nextPowerOn = false;
  } else if (command.equalsIgnoreCase("SET_BRIGHTNESS")) {
    JsonVariant value = document["parameters"]["brightness"];
    if (value.isNull() || !value.is<int>() || value.as<int>() < 0 || value.as<int>() > 100) {
      publishCommandAck(requestId, deviceKey, "REJECTED", "INVALID_PARAMETER");
      rememberRecentCommand(request, deviceKey, capability, "REJECTED", "INVALID_PARAMETER", nullptr);
      return;
    }
    nextBrightnessValue = static_cast<uint8_t>(value.as<int>());
    nextPowerOn = nextBrightnessValue > 0;
  } else {
    publishCommandAck(requestId, deviceKey, "REJECTED", "UNSUPPORTED_CAPABILITY");
    rememberRecentCommand(request, deviceKey, capability, "REJECTED", "UNSUPPORTED_CAPABILITY", nullptr);
    return;
  }

  Serial.print("[KITCHEN] device resolved: LIGHT channel=");
  Serial.print(device->bindingChannel);
  Serial.print(" gpio=");
  Serial.print(KITCHEN_LIGHT_GPIO);
  Serial.print(" operation=");
  Serial.println(command);
  if (!setKitchenLight(nextPowerOn, nextBrightnessValue)) {
    publishCommandAck(requestId, deviceKey, "REJECTED", "OUTPUT_APPLY_FAILED");
    rememberRecentCommand(request, deviceKey, capability,
                          "REJECTED", "OUTPUT_APPLY_FAILED", nullptr);
    return;
  }

  // Canonical software state advances only after the output driver succeeds.
  device->powerOn = nextPowerOn;
  device->brightnessValue = nextBrightnessValue;
  publishCommandAck(requestId, deviceKey, "SUCCESS", nullptr);
  publishLightState(*device, requestId, "COMMAND");
  rememberRecentCommand(request, deviceKey, capability, "SUCCESS", nullptr, device);
}

void mqttCallback(char* topic, uint8_t* bytes, unsigned int length) {
  const String incoming(topic);
  if (incoming == configTopic) {
    Serial.println("[CONFIG] retained/config received");
    handleConfig(bytes, length);
  } else if (incoming == commandTopic) {
    handleCommand(bytes, length);
  }
}

void connectWifi() {
  if (WiFi.status() == WL_CONNECTED) {
    return;
  }
  const unsigned long now = millis();
  if (lastWifiAttempt != 0 && now - lastWifiAttempt < WIFI_RETRY_MS) {
    return;
  }
  lastWifiAttempt = now;
  Serial.print("[WiFi] connecting to ");
  Serial.println(WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
}

void connectMqtt() {
  if (WiFi.status() != WL_CONNECTED || mqttClient.connected()) {
    return;
  }
  const unsigned long now = millis();
  if (lastMqttAttempt != 0 && now - lastMqttAttempt < MQTT_RETRY_MS) {
    return;
  }
  lastMqttAttempt = now;

  const String offlinePayload = String("{\"controllerKey\":\"") + CONTROLLER_KEY +
      "\",\"status\":\"OFFLINE\",\"protocolVersion\":\"1\"}";
  Serial.println("[MQTT] TLS connecting");
  if (!mqttClient.connect(MQTT_CLIENT_ID, MQTT_USERNAME, MQTT_PASSWORD,
                          availabilityTopic.c_str(), 1, true,
                          offlinePayload.c_str())) {
    Serial.print("[MQTT] connect failed state=");
    Serial.println(mqttClient.state());
    return;
  }

  Serial.println("[MQTT] connected");
  // Preserve actuator state in RAM across a broker reconnect.  CONFIG will
  // rebuild the registry and copy matching keys before BOOT_SYNC is sent.
  configReady = false;
  bootSyncConfigVersion = 0;
  if (mqttClient.subscribe(configTopic.c_str(), 1)) {
    Serial.println("[MQTT] waiting for retained CONFIG");
  }
}

} // namespace

void setup() {
  Serial.begin(115200);
  delay(300);
  Serial.println();
  Serial.println("[BOOT] CASAHOST Kitchen Controller / Velxio");
  Serial.print("[BOOT] controller=");
  Serial.println(CONTROLLER_KEY);

  if (!initializeKitchenLightOutput()) {
    Serial.println("[BOOT] Kitchen Light GPIO initialization failed");
  }
#if CASAHOST_VELXIO_SELF_TEST
  runKitchenLightSelfTest();
#endif

  configTopic = String("casahost/v1/controllers/") + CONTROLLER_KEY + "/config";
  commandTopic = String("casahost/v1/controllers/") + CONTROLLER_KEY + "/commands";
  ackTopic = String("casahost/v1/controllers/") + CONTROLLER_KEY + "/ack";
  availabilityTopic = String("casahost/v1/controllers/") + CONTROLLER_KEY + "/availability";

  if (strlen(MQTT_ROOT_CA) > 0) {
    tlsClient.setCACert(MQTT_ROOT_CA);
    Serial.println("[MQTT] TLS certificate verification enabled");
  } else {
    tlsClient.setInsecure();
    Serial.println("[MQTT] TLS active; verification disabled for Velxio simulation");
  }
  mqttClient.setServer(MQTT_HOST, MQTT_PORT);
  mqttClient.setCallback(mqttCallback);
  mqttClient.setBufferSize(8192);
  mqttClient.setKeepAlive(60);
  // A failed TLS handshake must not monopolize the main loop for the full
  // command TTL.  PubSubClient reconnect is synchronous, so keep its bounded
  // socket wait short and let the millis()-based retry state machine try
  // again while the loop continues servicing the actuator.
  mqttClient.setSocketTimeout(5);
  connectWifi();
}

void loop() {
#if CASAHOST_VELXIO_SERIAL_DIAGNOSTIC
  serviceKitchenLightSerialDiagnostic();
#endif
  connectWifi();
  if (WiFi.status() == WL_CONNECTED) {
    if (!wifiAnnounced) {
      Serial.print("[WiFi] connected IP=");
      Serial.println(WiFi.localIP());
      wifiAnnounced = true;
    }
  } else {
    wifiAnnounced = false;
  }

  connectMqtt();
  if (mqttClient.connected()) {
    mqttClient.loop();
  }
  publishEnvironmentTelemetry();
  publishGasTelemetry();
  delay(10);
}
