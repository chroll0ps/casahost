package com.casahost.backend.devices.entity;

/** Physical hardware categories stocked and deployed by CASAHOST. */
public enum HardwareAssetType {
    RASPBERRY_PI,
    ESP32,
    CASAHOST_BOX,
    GATEWAY,
    RELAY_MODULE,
    IR_BLASTER,
    SENSOR_MODULE;

    public boolean isControllerCapable() {
        return this == RASPBERRY_PI || this == ESP32 || this == CASAHOST_BOX || this == GATEWAY;
    }

    public boolean isCompatibleWith(ControllerNodeType controllerType) {
        if (controllerType == null) return false;
        return switch (this) {
            case RASPBERRY_PI -> controllerType == ControllerNodeType.RASPBERRY_PI;
            case ESP32 -> controllerType == ControllerNodeType.ESP32;
            case CASAHOST_BOX -> controllerType == ControllerNodeType.CASAHOST_BOX;
            case GATEWAY -> controllerType == ControllerNodeType.GATEWAY;
            default -> false;
        };
    }
}
