#include <Arduino.h>
#include <ArduinoJson.h>
#include <Adafruit_BME280.h>
#include <PubSubClient.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <Wire.h>

#if __has_include("secrets.h")
#include "secrets.h"
#else
#define WIFI_SSID "Wokwi-GUEST"
#define WIFI_PASSWORD ""

#define MQTT_HOST "YOUR_HIVEMQ_HOST"
#define MQTT_PORT 8883
#define MQTT_USERNAME "YOUR_MQTT_USERNAME"
#define MQTT_PASSWORD "YOUR_MQTT_PASSWORD"

#define MQTT_ROOT_CA ""
#define MQTT_CLIENT_ID "casahost-kitchen-wokwi-test-01"
#endif

namespace {

constexpr char CONTROLLER_KEY[] =
    "ctrl_94180564249047b4bb019c0c1a13565c";

constexpr uint8_t LED_PIN = 2;
constexpr uint8_t SENSOR_SDA_PIN = 21;
constexpr uint8_t SENSOR_SCL_PIN = 22;
constexpr uint8_t SENSOR_I2C_ADDRESS = 0x76;
constexpr uint8_t GAS_SENSOR_ADC_PIN = 34;

constexpr size_t MAX_RUNTIME_DEVICES = 16;

constexpr unsigned long WIFI_RETRY_INTERVAL_MS = 5000;
constexpr unsigned long MQTT_RETRY_INTERVAL_MS = 5000;
constexpr unsigned long DEBUG_INTERVAL_MS = 2000;
constexpr unsigned long TELEMETRY_INTERVAL_MS = 5000;

struct DeviceRuntime {
  String deviceKey;
  String deviceType;
  String bindingType;

  int bindingChannel = -1;
  int ledPin = -1;
  int analogPin = -1;

  bool supportsTurnOn = false;
  bool supportsTurnOff = false;
  bool supportsBrightness = false;
  bool supportsTemperature = false;
  bool supportsHumidity = false;
  bool supportsGas = false;

  bool powerOn = false;
  uint8_t brightness = 100;
};

WiFiClientSecure tlsClient;
PubSubClient mqttClient(tlsClient);
Adafruit_BME280 environmentalSensor;

DeviceRuntime runtimeDevices[MAX_RUNTIME_DEVICES];
size_t runtimeDeviceCount = 0;

struct RuntimeStateSnapshot {
  String deviceKey;
  String deviceType;
  bool powerOn = false;
  uint8_t brightness = 100;
};

String configTopic;
String commandTopic;
String ackTopic;
String availabilityTopic;

long appliedConfigVersion = 0;
long bootStatePublishedConfigVersion = 0;

bool configReady = false;
bool wifiConnectedAnnounced = false;
bool lastObservedWifiConnected = false;

unsigned long lastWifiAttempt = 0;
unsigned long lastMqttAttempt = 0;
unsigned long lastDebugPrint = 0;
unsigned long lastTelemetryPublish = 0;

DeviceRuntime* configuredEnvironmentalSensor = nullptr;
bool environmentalSensorReady = false;

unsigned long lastGasTelemetryPublish = 0;
DeviceRuntime* configuredGasSensor = nullptr;
bool gasSensorReady = false;

bool lastObservedMqttConnected = false;
bool lastMqttLoopResult = false;
unsigned long lastMqttLoopAt = 0;
unsigned long lastSuccessfulMqttLoopAt = 0;
unsigned long lastMqttLoopGapMs = 0;
unsigned long maxMqttLoopGapMs = 0;
unsigned long lastMqttLoopDurationMs = 0;
unsigned long maxMqttLoopDurationMs = 0;
unsigned long mqttLoopCount = 0;
unsigned long mqttLoopWindowStart = 0;
unsigned long mqttLoopsInWindow = 0;

int relayChannelToPin(int channel) {
  return channel == 3 ? LED_PIN : -1;
}

int analogChannelToPin(int channel) {
  return channel == 2 ? GAS_SENSOR_ADC_PIN : -1;
}

const char* mqttStateName(const int state) {
  switch (state) {
    case MQTT_CONNECTION_TIMEOUT:
      return "CONNECTION_TIMEOUT";
    case MQTT_CONNECTION_LOST:
      return "CONNECTION_LOST";
    case MQTT_CONNECT_FAILED:
      return "CONNECT_FAILED";
    case MQTT_DISCONNECTED:
      return "DISCONNECTED";
    case MQTT_CONNECTED:
      return "CONNECTED";
    case MQTT_CONNECT_BAD_PROTOCOL:
      return "BAD_PROTOCOL";
    case MQTT_CONNECT_BAD_CLIENT_ID:
      return "BAD_CLIENT_ID";
    case MQTT_CONNECT_UNAVAILABLE:
      return "UNAVAILABLE";
    case MQTT_CONNECT_BAD_CREDENTIALS:
      return "BAD_CREDENTIALS";
    case MQTT_CONNECT_UNAUTHORIZED:
      return "UNAUTHORIZED";
    default:
      return "UNKNOWN";
  }
}

void printMqttError() {
  const int state = mqttClient.state();

  Serial.print("[MQTT] connect failed, state=");
  Serial.print(state);
  Serial.print(" (");
  Serial.print(mqttStateName(state));
  Serial.println(")");
}

void observeMqttConnectionState() {
  const bool connected = mqttClient.connected();

  if (lastObservedMqttConnected && !connected) {
    Serial.println("[MQTT] DISCONNECTED");

    Serial.print("[MQTT] state=");
    const int state = mqttClient.state();
    Serial.print(state);
    Serial.print(" (");
    Serial.print(mqttStateName(state));
    Serial.println(")");

    Serial.print("[MQTT] millis=");
    Serial.println(millis());

    Serial.print("[MQTT] WiFi.status=");
    Serial.println(static_cast<int>(WiFi.status()));

    if (WiFi.status() == WL_CONNECTED) {
      Serial.print("[MQTT] WiFi.RSSI=");
      Serial.println(WiFi.RSSI());
    }

    Serial.print("[MQTT] freeHeap=");
    Serial.println(ESP.getFreeHeap());

    Serial.print("[MQTT] lastSuccessfulLoopMillis=");
    Serial.println(lastSuccessfulMqttLoopAt);

    Serial.print("[MQTT] lastLoopGapMs=");
    Serial.println(lastMqttLoopGapMs);
  }

  lastObservedMqttConnected = connected;
}

void observeWifiConnectionState() {
  const bool connected = WiFi.status() == WL_CONNECTED;

  if (lastObservedWifiConnected && !connected) {
    Serial.println("[WiFi] DISCONNECTED");

    Serial.print("[WiFi] status=");
    Serial.println(static_cast<int>(WiFi.status()));

    Serial.print("[WiFi] millis=");
    Serial.println(millis());
  }

  lastObservedWifiConnected = connected;
}

void serviceMqttLoop() {
  if (!mqttClient.connected()) {
    return;
  }

  const unsigned long startedAt = millis();

  if (lastMqttLoopAt != 0) {
    lastMqttLoopGapMs = startedAt - lastMqttLoopAt;

    if (lastMqttLoopGapMs > maxMqttLoopGapMs) {
      maxMqttLoopGapMs = lastMqttLoopGapMs;
    }
  }

  if (mqttLoopWindowStart == 0) {
    mqttLoopWindowStart = startedAt;
  }

  lastMqttLoopResult = mqttClient.loop();

  const unsigned long completedAt = millis();
  lastMqttLoopDurationMs = completedAt - startedAt;

  if (lastMqttLoopDurationMs > maxMqttLoopDurationMs) {
    maxMqttLoopDurationMs = lastMqttLoopDurationMs;
  }

  lastMqttLoopAt = completedAt;
  ++mqttLoopCount;
  ++mqttLoopsInWindow;

  if (lastMqttLoopResult) {
    lastSuccessfulMqttLoopAt = completedAt;
  }
}

void writeLight(DeviceRuntime& device) {
  if (device.ledPin < 0) {
    return;
  }

  const int duty =
      device.powerOn
          ? (static_cast<int>(device.brightness) * 255) / 100
          : 0;

  analogWrite(device.ledPin, duty);
}

RuntimeStateSnapshot* findExistingRuntimeDevice(
    RuntimeStateSnapshot* previousDevices,
    size_t previousDeviceCount,
    const String& deviceKey
) {
  for (size_t index = 0; index < previousDeviceCount; ++index) {
    if (previousDevices[index].deviceKey == deviceKey) {
      return &previousDevices[index];
    }
  }

  return nullptr;
}

DeviceRuntime* findRuntimeDevice(const String& deviceKey) {
  for (size_t index = 0; index < runtimeDeviceCount; ++index) {
    if (runtimeDevices[index].deviceKey == deviceKey) {
      return &runtimeDevices[index];
    }
  }

  return nullptr;
}

bool hasCapability(
    const JsonArray& capabilities,
    const char* expected
) {
  for (JsonVariant capability : capabilities) {
    const char* value = capability.as<const char*>();

    if (
        value != nullptr &&
        String(value).equalsIgnoreCase(expected)
    ) {
      return true;
    }
  }

  return false;
}

DeviceRuntime* findEnvironmentalSensor() {
  for (size_t index = 0; index < runtimeDeviceCount; ++index) {
    DeviceRuntime& device = runtimeDevices[index];

    if (
        device.deviceType.equalsIgnoreCase("TEMPERATURE_SENSOR") &&
        device.bindingType.equalsIgnoreCase("I2C") &&
        device.bindingChannel == 1 &&
        (device.supportsTemperature || device.supportsHumidity)
    ) {
      return &device;
    }
  }

  return nullptr;
}

void initializeEnvironmentalSensor() {
  configuredEnvironmentalSensor = findEnvironmentalSensor();
  environmentalSensorReady = false;
  lastTelemetryPublish = 0;

  if (configuredEnvironmentalSensor == nullptr) {
    Serial.println(
        "[TELEMETRY] no configured I2C temperature sensor discovered"
    );
    return;
  }

  environmentalSensorReady =
      environmentalSensor.begin(SENSOR_I2C_ADDRESS);

  Serial.print("[TELEMETRY] I2C sensor ");
  Serial.print(configuredEnvironmentalSensor->deviceKey);
  Serial.print(" channel=");
  Serial.print(configuredEnvironmentalSensor->bindingChannel);
  Serial.print(" address=0x");
  Serial.print(SENSOR_I2C_ADDRESS, HEX);
  Serial.print(" ready=");
  Serial.println(environmentalSensorReady ? "YES" : "NO");
}

void publishEnvironmentalTelemetry() {
  if (
      !configReady ||
      !mqttClient.connected() ||
      !environmentalSensorReady ||
      configuredEnvironmentalSensor == nullptr
  ) {
    return;
  }

  const unsigned long now = millis();

  if (
      lastTelemetryPublish != 0 &&
      now - lastTelemetryPublish < TELEMETRY_INTERVAL_MS
  ) {
    return;
  }

  const float temperature =
      environmentalSensor.readTemperature();

  const float humidity =
      environmentalSensor.readHumidity();

  if (isnan(temperature) || isnan(humidity)) {
    Serial.println("[TELEMETRY] sensor read failed");
    return;
  }

  StaticJsonDocument<384> document;
  document["deviceKey"] =
      configuredEnvironmentalSensor->deviceKey;

  JsonObject telemetry =
      document.createNestedObject("telemetry");

  telemetry["temperature"] = temperature;
  telemetry["humidity"] = humidity;
  document["protocolVersion"] = "1";

  String payload;
  serializeJson(document, payload);

  const String topic =
      String("casahost/v1/controllers/") +
      CONTROLLER_KEY +
      "/devices/" +
      configuredEnvironmentalSensor->deviceKey +
      "/telemetry";

  const bool published =
      mqttClient.publish(
          topic.c_str(),
          payload.c_str(),
          false
      );

  if (!published) {
    Serial.println("[TELEMETRY] publish failed");
    return;
  }

  lastTelemetryPublish = now;

  Serial.print("[TELEMETRY] published device=");
  Serial.print(configuredEnvironmentalSensor->deviceKey);
  Serial.print(" temperature=");
  Serial.print(temperature, 2);
  Serial.print(" humidity=");
  Serial.println(humidity, 2);
}

DeviceRuntime* findGasSensor() {
  for (size_t index = 0; index < runtimeDeviceCount; ++index) {
    DeviceRuntime& device = runtimeDevices[index];

    if (
        device.deviceType.equalsIgnoreCase("GAS_SENSOR") &&
        device.bindingType.equalsIgnoreCase("GPIO_ANALOG") &&
        device.bindingChannel == 2 &&
        device.supportsGas &&
        device.analogPin >= 0
    ) {
      return &device;
    }
  }

  return nullptr;
}

void initializeGasSensor() {
  configuredGasSensor = findGasSensor();
  gasSensorReady = false;
  lastGasTelemetryPublish = 0;

  if (configuredGasSensor == nullptr) {
    Serial.println(
        "[TELEMETRY] no configured GPIO_ANALOG gas sensor discovered"
    );
    return;
  }

  pinMode(configuredGasSensor->analogPin, INPUT);
  gasSensorReady = true;

  Serial.print("[TELEMETRY] gas sensor ");
  Serial.print(configuredGasSensor->deviceKey);
  Serial.print(" channel=");
  Serial.print(configuredGasSensor->bindingChannel);
  Serial.print(" adcPin=");
  Serial.print(configuredGasSensor->analogPin);
  Serial.println(" ready=YES");
}

void publishGasTelemetry() {
  if (
      !configReady ||
      !mqttClient.connected() ||
      !gasSensorReady ||
      configuredGasSensor == nullptr
  ) {
    return;
  }

  const unsigned long now = millis();

  if (
      lastGasTelemetryPublish != 0 &&
      now - lastGasTelemetryPublish <
          TELEMETRY_INTERVAL_MS
  ) {
    return;
  }

  const int raw =
      analogRead(configuredGasSensor->analogPin);

  const int boundedRaw =
      raw < 0
          ? 0
          : (raw > 4095 ? 4095 : raw);

  const uint8_t gasLevelPercent =
      static_cast<uint8_t>(
          (static_cast<long>(boundedRaw) * 100L + 2047L) /
          4095L
      );

  StaticJsonDocument<256> document;
  document["deviceKey"] = configuredGasSensor->deviceKey;

  JsonObject telemetry =
      document.createNestedObject("telemetry");

  telemetry["gasLevelPercent"] =
      gasLevelPercent;

  document["protocolVersion"] = "1";

  String payload;
  serializeJson(document, payload);

  const String topic =
      String("casahost/v1/controllers/") +
      CONTROLLER_KEY +
      "/devices/" +
      configuredGasSensor->deviceKey +
      "/telemetry";

  const bool published =
      mqttClient.publish(
          topic.c_str(),
          payload.c_str(),
          false
      );

  if (!published) {
    Serial.println("[TELEMETRY] gas publish failed");
    return;
  }

  lastGasTelemetryPublish = now;

  Serial.print("[TELEMETRY] published gas device=");
  Serial.print(configuredGasSensor->deviceKey);
  Serial.print(" adc=");
  Serial.print(boundedRaw);
  Serial.print(" gasLevelPercent=");
  Serial.println(gasLevelPercent);
}

void publishAvailability(const char* status) {
  StaticJsonDocument<256> document;

  document["controllerKey"] = CONTROLLER_KEY;
  document["status"] = status;
  document["protocolVersion"] = "1";

  String payload;
  serializeJson(document, payload);

  const bool published =
      mqttClient.publish(
          availabilityTopic.c_str(),
          payload.c_str(),
          true
      );

  if (!published) {
    Serial.println("[MQTT] availability publish failed");
    return;
  }

  Serial.print("[MQTT] availability: ");
  Serial.println(status);
}

void publishConfigAck(
    long configurationVersion,
    const char* status,
    const char* errorCode
) {
  StaticJsonDocument<384> document;

  document["controllerKey"] = CONTROLLER_KEY;
  document["configurationVersion"] =
      configurationVersion;
  document["status"] = status;

  if (errorCode == nullptr) {
    document["errorCode"] = nullptr;
  } else {
    document["errorCode"] = errorCode;
  }

  document["protocolVersion"] = "1";

  String payload;
  serializeJson(document, payload);

  const String topic = configTopic + "/ack";

  const bool published =
      mqttClient.publish(
          topic.c_str(),
          payload.c_str(),
          false
      );

  if (!published) {
    Serial.println("[MQTT] CONFIG_ACK publish failed");
    return;
  }

  Serial.print("[CONFIG] ACK ");
  Serial.print(status);
  Serial.print(" v");
  Serial.println(configurationVersion);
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

  if (errorCode == nullptr) {
    document["errorCode"] = nullptr;
  } else {
    document["errorCode"] = errorCode;
  }

  document["protocolVersion"] = "1";

  String payload;
  serializeJson(document, payload);

  Serial.print("[TRACE] ACK_PUBLISH_START millis=");
  Serial.println(millis());

  const bool published =
      mqttClient.publish(
          ackTopic.c_str(),
          payload.c_str(),
          false
      );

  Serial.print("[TRACE] ACK_PUBLISH_END millis=");
  Serial.print(millis());
  Serial.print(" result=");
  Serial.println(published ? "true" : "false");

  if (!published) {
    Serial.println("[COMMAND] ACK publish failed");
    return;
  }

  Serial.print("[COMMAND] ACK ");
  Serial.print(status);
  Serial.print(" requestId=");
  Serial.println(requestId);
}

void publishLightState(
    const DeviceRuntime& device,
    const char* requestId = nullptr,
    const char* stateReason = nullptr
) {
  StaticJsonDocument<512> document;

  document["deviceKey"] = device.deviceKey;

  if (
      requestId != nullptr &&
      requestId[0] != '\0'
  ) {
    document["requestId"] = requestId;
  }

  if (
      stateReason != nullptr &&
      stateReason[0] != '\0'
  ) {
    document["stateReason"] = stateReason;
  }

  JsonObject state =
      document.createNestedObject("state");

  state["power"] =
      device.powerOn ? "ON" : "OFF";

  state["brightness"] =
      device.brightness;

  document["protocolVersion"] = "1";

  String payload;
  serializeJson(document, payload);

  const String stateTopic =
      String("casahost/v1/controllers/") +
      CONTROLLER_KEY +
      "/devices/" +
      device.deviceKey +
      "/state";

  Serial.print("[TRACE] STATE_PUBLISH_START millis=");
  Serial.println(millis());

  const bool published =
      mqttClient.publish(
          stateTopic.c_str(),
          payload.c_str(),
          true
      );

  Serial.print("[TRACE] STATE_PUBLISH_END millis=");
  Serial.print(millis());
  Serial.print(" result=");
  Serial.println(published ? "true" : "false");

  if (!published) {
    Serial.println("[COMMAND] STATE publish failed");
    return;
  }

  Serial.print("[COMMAND] STATE power=");
  Serial.print(device.powerOn ? "ON" : "OFF");

  Serial.print(" brightness=");
  Serial.println(device.brightness);
}

bool buildRuntimeRegistry(JsonObject root) {
  JsonArray configuredDevices =
      root["devices"].as<JsonArray>();

  if (configuredDevices.isNull()) {
    return false;
  }

  RuntimeStateSnapshot
      previousDevices[MAX_RUNTIME_DEVICES];

  const size_t previousDeviceCount =
      runtimeDeviceCount;

  for (
      size_t index = 0;
      index < previousDeviceCount;
      ++index
  ) {
    previousDevices[index].deviceKey =
        runtimeDevices[index].deviceKey;

    previousDevices[index].deviceType =
        runtimeDevices[index].deviceType;

    previousDevices[index].powerOn =
        runtimeDevices[index].powerOn;

    previousDevices[index].brightness =
        runtimeDevices[index].brightness;
  }

  runtimeDeviceCount = 0;

  for (
      JsonObject configuredDevice :
      configuredDevices
  ) {
    if (
        runtimeDeviceCount >=
        MAX_RUNTIME_DEVICES
    ) {
      break;
    }

    const char* key =
        configuredDevice["deviceKey"] | "";

    const char* type =
        configuredDevice["deviceType"] | "";

    if (
        key[0] == '\0' ||
        type[0] == '\0'
    ) {
      continue;
    }

    DeviceRuntime& runtime =
        runtimeDevices[runtimeDeviceCount++];

    const RuntimeStateSnapshot* previous =
        findExistingRuntimeDevice(
            previousDevices,
            previousDeviceCount,
            key
        );

    runtime = DeviceRuntime{};

    runtime.deviceKey = key;
    runtime.deviceType = type;

    JsonObject binding =
        configuredDevice["binding"]
            .as<JsonObject>();

    runtime.bindingType =
        binding["bindingType"] | "";

    JsonObject bindingConfig =
        binding["bindingConfig"]
            .as<JsonObject>();

    runtime.bindingChannel =
        bindingConfig["channel"] | -1;

    JsonArray capabilities =
        configuredDevice["capabilities"]
            .as<JsonArray>();

    runtime.supportsTurnOn =
        hasCapability(
            capabilities,
            "TURN_ON"
        );

    runtime.supportsTurnOff =
        hasCapability(
            capabilities,
            "TURN_OFF"
        );

    runtime.supportsBrightness =
        hasCapability(
            capabilities,
            "SET_BRIGHTNESS"
        );

    runtime.supportsTemperature =
        hasCapability(
            capabilities,
            "READ_TEMPERATURE"
        );

    runtime.supportsHumidity =
        hasCapability(
            capabilities,
            "READ_HUMIDITY"
        );

    runtime.supportsGas =
        hasCapability(
            capabilities,
            "READ_GAS"
        );

    if (
        previous != nullptr &&
        previous->deviceType.equalsIgnoreCase(
            runtime.deviceType
        )
    ) {
      runtime.powerOn =
          previous->powerOn;

      runtime.brightness =
          previous->brightness;
    }

    if (
        runtime.deviceType.equalsIgnoreCase(
            "GAS_SENSOR"
        ) &&
        runtime.bindingType.equalsIgnoreCase(
            "GPIO_ANALOG"
        )
    ) {
      runtime.analogPin =
          analogChannelToPin(
              runtime.bindingChannel
          );
    }

    if (
        runtime.deviceType.equalsIgnoreCase(
            "LIGHT"
        ) &&
        runtime.bindingType.equalsIgnoreCase(
            "RELAY"
        )
    ) {
      runtime.ledPin =
          relayChannelToPin(
              runtime.bindingChannel
          );

      if (runtime.ledPin >= 0) {
        pinMode(runtime.ledPin, OUTPUT);
        writeLight(runtime);
      }
    }

    Serial.print("[CONFIG] device=");
    Serial.print(runtime.deviceKey);

    Serial.print(" type=");
    Serial.print(runtime.deviceType);

    Serial.print(" binding=");
    Serial.print(runtime.bindingType);

    Serial.print(" channel=");
    Serial.print(runtime.bindingChannel);

    Serial.print(" ledPin=");
    Serial.print(runtime.ledPin);

    Serial.print(" analogPin=");
    Serial.print(runtime.analogPin);

    Serial.print(" temperature=");
    Serial.print(
        runtime.supportsTemperature
            ? "YES"
            : "NO"
    );

    Serial.print(" humidity=");
    Serial.print(
        runtime.supportsHumidity
            ? "YES"
            : "NO"
    );

    Serial.print(" gas=");
    Serial.println(
        runtime.supportsGas
            ? "YES"
            : "NO"
    );
  }

  Serial.print(
      "[CONFIG] runtime devices discovered="
  );
  Serial.println(runtimeDeviceCount);

  return runtimeDeviceCount > 0;
}

void handleConfig(
    const uint8_t* bytes,
    unsigned int length
) {
  Serial.println("[CONFIG] message received");

  StaticJsonDocument<8192> document;

  DeserializationError error =
      deserializeJson(
          document,
          bytes,
          length
      );

  if (error) {
    Serial.print("[CONFIG] invalid JSON: ");
    Serial.println(error.c_str());

    configReady = false;
    bootStatePublishedConfigVersion = 0;
    return;
  }

  JsonObject root =
      document.as<JsonObject>();

  const char* incomingControllerKey =
      root["controllerKey"] | "";

  long version =
      root["configurationVersion"] | 0L;

  Serial.print("[CONFIG] controllerKey=");
  Serial.println(incomingControllerKey);

  Serial.print(
      "[CONFIG] configurationVersion="
  );
  Serial.println(version);

  if (
      String(incomingControllerKey) !=
          CONTROLLER_KEY ||
      version <= 0 ||
      !buildRuntimeRegistry(root)
  ) {
    Serial.println(
        "[CONFIG] rejected: controller key, version, or device registry invalid"
    );

    configReady = false;
    bootStatePublishedConfigVersion = 0;

    publishConfigAck(
        version,
        "REJECTED",
        "INVALID_CONFIGURATION"
    );

    return;
  }

  initializeEnvironmentalSensor();
  initializeGasSensor();

  appliedConfigVersion = version;
  configReady = true;

  Serial.print("[CONFIG] received version ");
  Serial.println(appliedConfigVersion);

  publishConfigAck(
      appliedConfigVersion,
      "APPLIED",
      nullptr
  );

  publishAvailability("ONLINE");

  if (
      mqttClient.subscribe(
          commandTopic.c_str(),
          1
      )
  ) {
    Serial.println(
        "[BOOT] command subscription active"
    );
  } else {
    Serial.println(
        "[BOOT] command subscription failed"
    );
  }

  Serial.println("[BOOT] READY");

  if (
      bootStatePublishedConfigVersion !=
      appliedConfigVersion
  ) {
    Serial.println(
        "[BOOT] publishing BOOT_SYNC state snapshot"
    );

    for (
        size_t index = 0;
        index < runtimeDeviceCount;
        ++index
    ) {
      DeviceRuntime& device =
          runtimeDevices[index];

      if (
          device.deviceType.equalsIgnoreCase(
              "LIGHT"
          ) &&
          device.ledPin >= 0
      ) {
        publishLightState(
            device,
            nullptr,
            "BOOT_SYNC"
        );
      }
    }

    bootStatePublishedConfigVersion =
        appliedConfigVersion;
  }
}

void handleCommand(
    const uint8_t* bytes,
    unsigned int length
) {
  StaticJsonDocument<2048> document;

  DeserializationError error =
      deserializeJson(
          document,
          bytes,
          length
      );

  if (error) {
    Serial.print("[COMMAND] invalid JSON: ");
    Serial.println(error.c_str());
    return;
  }

  const char* requestId =
      document["requestId"] | "";

  Serial.print(
      "[TRACE] COMMAND_RECEIVED millis="
  );
  Serial.print(millis());
  Serial.print(" requestId=");
  Serial.println(requestId);

  const char* deviceKey =
      document["deviceKey"] | "";

  const char* capability =
      document["capabilityCode"] | "";

  if (
      requestId[0] == '\0' ||
      deviceKey[0] == '\0' ||
      capability[0] == '\0'
  ) {
    Serial.println(
        "[COMMAND] ignored malformed command"
    );
    return;
  }

  Serial.print(
      "[COMMAND] received requestId="
  );
  Serial.print(requestId);

  Serial.print(" deviceKey=");
  Serial.print(deviceKey);

  Serial.print(" capability=");
  Serial.println(capability);

  DeviceRuntime* device =
      configReady
          ? findRuntimeDevice(deviceKey)
          : nullptr;

  if (
      device == nullptr ||
      device->ledPin < 0
  ) {
    publishCommandAck(
        requestId,
        deviceKey,
        "REJECTED",
        configReady
            ? "DEVICE_NOT_CONFIGURED"
            : "CONTROLLER_NOT_READY"
    );

    return;
  }

  if (
      (
          String(capability)
              .equalsIgnoreCase("TURN_ON") &&
          !device->supportsTurnOn
      ) ||
      (
          String(capability)
              .equalsIgnoreCase("TURN_OFF") &&
          !device->supportsTurnOff
      ) ||
      (
          String(capability)
              .equalsIgnoreCase(
                  "SET_BRIGHTNESS"
              ) &&
          !device->supportsBrightness
      )
  ) {
    publishCommandAck(
        requestId,
        deviceKey,
        "REJECTED",
        "UNSUPPORTED_CAPABILITY"
    );

    return;
  }

  if (
      String(capability)
          .equalsIgnoreCase("TURN_ON")
  ) {
    if (device->brightness == 0) {
      device->brightness = 100;
    }

    device->powerOn = true;
  } else if (
      String(capability)
          .equalsIgnoreCase("TURN_OFF")
  ) {
    device->powerOn = false;
  } else if (
      String(capability)
          .equalsIgnoreCase(
              "SET_BRIGHTNESS"
          )
  ) {
    JsonVariant brightnessValue =
        document["parameters"]["brightness"];

    if (
        brightnessValue.isNull() ||
        !brightnessValue.is<int>() ||
        brightnessValue.as<int>() < 0 ||
        brightnessValue.as<int>() > 100
    ) {
      publishCommandAck(
          requestId,
          deviceKey,
          "REJECTED",
          "INVALID_PARAMETER"
      );

      return;
    }

    device->brightness =
        static_cast<uint8_t>(
            brightnessValue.as<int>()
        );

    device->powerOn =
        device->brightness > 0;
  } else {
    publishCommandAck(
        requestId,
        deviceKey,
        "REJECTED",
        "UNSUPPORTED_CAPABILITY"
    );

    return;
  }

  writeLight(*device);

  publishCommandAck(
      requestId,
      deviceKey,
      "SUCCESS",
      nullptr
  );

  publishLightState(
      *device,
      requestId,
      "COMMAND"
  );
}

void mqttCallback(
    char* topic,
    uint8_t* bytes,
    unsigned int length
) {
  const String incomingTopic(topic);

  Serial.print("[MQTT] inbound topic=");
  Serial.println(incomingTopic);

  if (incomingTopic == configTopic) {
    handleConfig(bytes, length);
  } else if (
      incomingTopic == commandTopic
  ) {
    handleCommand(bytes, length);
  } else {
    Serial.println(
        "[MQTT] inbound topic ignored"
    );
  }
}

void connectWifi() {
  if (WiFi.status() == WL_CONNECTED) {
    return;
  }

  const unsigned long now = millis();

  if (
      lastWifiAttempt != 0 &&
      now - lastWifiAttempt <
          WIFI_RETRY_INTERVAL_MS
  ) {
    return;
  }

  lastWifiAttempt = now;

  Serial.print("[WiFi] connecting to ");
  Serial.println(WIFI_SSID);

  WiFi.mode(WIFI_STA);

  WiFi.begin(
      WIFI_SSID,
      WIFI_PASSWORD,
      6
  );
}

void connectMqtt() {
  if (
      WiFi.status() != WL_CONNECTED ||
      mqttClient.connected()
  ) {
    return;
  }

  const unsigned long now = millis();

  if (
      lastMqttAttempt != 0 &&
      now - lastMqttAttempt <
          MQTT_RETRY_INTERVAL_MS
  ) {
    return;
  }

  lastMqttAttempt = now;

  Serial.print("[MQTT] connecting to ");
  Serial.print(MQTT_HOST);
  Serial.print(":");
  Serial.println(MQTT_PORT);

  Serial.println(
      "[MQTT] TLS connection attempt"
  );

  const String offlinePayload =
      String("{\"controllerKey\":\"") +
      CONTROLLER_KEY +
      "\",\"status\":\"OFFLINE\"," +
      "\"protocolVersion\":\"1\"}";

  const bool connected =
      mqttClient.connect(
          MQTT_CLIENT_ID,
          MQTT_USERNAME,
          MQTT_PASSWORD,
          availabilityTopic.c_str(),
          1,
          true,
          offlinePayload.c_str()
      );

  if (!connected) {
    printMqttError();
    return;
  }

  Serial.println("[MQTT] connected");
  observeMqttConnectionState();

  configReady = false;
  bootStatePublishedConfigVersion = 0;

  const bool subscribed =
      mqttClient.subscribe(
          configTopic.c_str(),
          1
      );

  if (subscribed) {
    Serial.println(
        "[MQTT] config subscription active"
    );

    Serial.println(
        "[MQTT] waiting for retained CONFIG"
    );
  } else {
    Serial.println(
        "[MQTT] config subscription failed"
    );
  }
}

void printRuntimeDebug() {
  const unsigned long now = millis();

  if (
      now - lastDebugPrint <
      DEBUG_INTERVAL_MS
  ) {
    return;
  }

  lastDebugPrint = now;

  const unsigned long mqttLoopWindowElapsed =
      mqttLoopWindowStart == 0
          ? 0
          : now - mqttLoopWindowStart;

  unsigned long mqttLoopsPerSecond = 0;

  if (mqttLoopWindowElapsed > 0) {
    mqttLoopsPerSecond =
        (mqttLoopsInWindow * 1000UL) /
        mqttLoopWindowElapsed;
  }

  Serial.print("[DEBUG] alive");

  Serial.print(" | millis=");
  Serial.print(now);

  Serial.print(" | wifiStatus=");
  Serial.print(
      static_cast<int>(WiFi.status())
  );

  Serial.print(" | wifi=");
  Serial.print(
      WiFi.status() == WL_CONNECTED
          ? "CONNECTED"
          : "DISCONNECTED"
  );

  if (WiFi.status() == WL_CONNECTED) {
    Serial.print(" | IP=");
    Serial.print(WiFi.localIP());
  }

  Serial.print(" | mqtt=");
  Serial.print(
      mqttClient.connected()
          ? "CONNECTED"
          : "DISCONNECTED"
  );

  Serial.print(" | mqttState=");
  Serial.print(mqttClient.state());

  Serial.print(" | configReady=");
  Serial.print(
      configReady
          ? "YES"
          : "NO"
  );

  Serial.print(
      " | appliedConfigVersion="
  );
  Serial.print(appliedConfigVersion);

  Serial.print(" | runtimeDevices=");
  Serial.print(runtimeDeviceCount);

  Serial.print(" | mqttLoops=");
  Serial.print(mqttLoopCount);

  Serial.print(" | mqttLoopsPerSecond=");
  Serial.print(mqttLoopsPerSecond);

  Serial.print(" | mqttLoopWindowMs=");
  Serial.print(mqttLoopWindowElapsed);

  Serial.print(" | lastMqttLoopGapMs=");
  Serial.print(lastMqttLoopGapMs);

  Serial.print(" | maxMqttLoopGapMs=");
  Serial.print(maxMqttLoopGapMs);

  Serial.print(
      " | lastMqttLoopDurationMs="
  );
  Serial.print(lastMqttLoopDurationMs);

  Serial.print(
      " | maxMqttLoopDurationMs="
  );
  Serial.print(maxMqttLoopDurationMs);

  Serial.print(" | lastLoopOk=");
  Serial.print(
      lastMqttLoopResult
          ? "YES"
          : "NO"
  );

  Serial.print(
      " | lastSuccessfulLoopMillis="
  );
  Serial.println(
      lastSuccessfulMqttLoopAt
  );

  mqttLoopsInWindow = 0;
  mqttLoopWindowStart = now;
}

}

void setup() {
  Serial.begin(115200);

  delay(500);

  Serial.println();
  Serial.println(
      "============================================"
  );
  Serial.println(
      "        CASAHOST KITCHEN CONTROLLER"
  );
  Serial.println(
      "============================================"
  );

  pinMode(LED_PIN, OUTPUT);
  analogWrite(LED_PIN, 0);

  Wire.begin(
      SENSOR_SDA_PIN,
      SENSOR_SCL_PIN
  );

  Serial.print(
      "[TELEMETRY] I2C master SDA="
  );
  Serial.print(SENSOR_SDA_PIN);
  Serial.print(" SCL=");
  Serial.println(SENSOR_SCL_PIN);

  configTopic =
      String("casahost/v1/controllers/") +
      CONTROLLER_KEY +
      "/config";

  commandTopic =
      String("casahost/v1/controllers/") +
      CONTROLLER_KEY +
      "/commands";

  ackTopic =
      String("casahost/v1/controllers/") +
      CONTROLLER_KEY +
      "/ack";

  availabilityTopic =
      String("casahost/v1/controllers/") +
      CONTROLLER_KEY +
      "/availability";

  if (strlen(MQTT_ROOT_CA) > 0) {
    tlsClient.setCACert(MQTT_ROOT_CA);

    Serial.println(
        "[MQTT] TLS certificate verification enabled"
    );
  } else {
    tlsClient.setInsecure();

    Serial.println(
        "[MQTT] TLS active; certificate verification disabled for Wokwi simulation"
    );
  }

  mqttClient.setServer(
      MQTT_HOST,
      MQTT_PORT
  );

  mqttClient.setCallback(
      mqttCallback
  );

  mqttClient.setBufferSize(8192);
  mqttClient.setKeepAlive(60);
  mqttClient.setSocketTimeout(15);

  Serial.print("[BOOT] controller=");
  Serial.println(CONTROLLER_KEY);

  Serial.print("[BOOT] CONFIG topic=");
  Serial.println(configTopic);

  Serial.print("[BOOT] COMMAND topic=");
  Serial.println(commandTopic);

  Serial.println(
      "[BOOT] starting WiFi"
  );

  connectWifi();
}

void loop() {
  connectWifi();

  if (WiFi.status() == WL_CONNECTED) {
    if (!wifiConnectedAnnounced) {
      Serial.println("[WiFi] connected");

      Serial.print("[WiFi] IP=");
      Serial.println(WiFi.localIP());

      wifiConnectedAnnounced = true;
    }
  } else {
    wifiConnectedAnnounced = false;
  }

  observeWifiConnectionState();

  observeMqttConnectionState();
  connectMqtt();
  serviceMqttLoop();
  observeMqttConnectionState();

  publishEnvironmentalTelemetry();
  publishGasTelemetry();

  printRuntimeDebug();

  delay(10);
}