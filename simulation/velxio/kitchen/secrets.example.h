#pragma once

// Copy to secrets.h in this folder before compiling.  Keep real credentials
// local; secrets.h is ignored by the project.
#define WIFI_SSID "Velxio-GUEST"
#define WIFI_PASSWORD ""

#define MQTT_HOST "YOUR_HIVEMQ_HOST"
#define MQTT_PORT 8883
#define MQTT_USERNAME "YOUR_MQTT_USERNAME"
#define MQTT_PASSWORD "YOUR_MQTT_PASSWORD"

// Optional HiveMQ Cloud CA.  Empty keeps TLS enabled with certificate
// verification disabled for this local simulation only.
#define MQTT_ROOT_CA ""
#define MQTT_CLIENT_ID "casahost-kitchen-velxio-test-01"
