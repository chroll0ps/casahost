package com.casahost.backend.devices.service;

import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.devices.entity.CapabilityCode;
import com.casahost.backend.devices.entity.DeviceType;
import com.casahost.backend.devices.entity.ValueType;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.util.EnumSet;
import java.util.Map;
import java.util.Set;

@Service
public class DeviceCapabilityValidationService {

    private static final Map<DeviceType, Set<CapabilityCode>> ALLOWED_CAPABILITIES = Map.of(
            DeviceType.LIGHT, EnumSet.of(CapabilityCode.TURN_ON, CapabilityCode.TURN_OFF, CapabilityCode.SET_BRIGHTNESS),
            DeviceType.AIR_CONDITIONER, EnumSet.of(CapabilityCode.TURN_ON, CapabilityCode.TURN_OFF, CapabilityCode.SET_TEMPERATURE, CapabilityCode.SET_MODE, CapabilityCode.SET_FAN_SPEED),
            DeviceType.DOOR_LOCK, EnumSet.of(CapabilityCode.LOCK, CapabilityCode.UNLOCK),
            DeviceType.CURTAIN, EnumSet.of(CapabilityCode.OPEN, CapabilityCode.CLOSE, CapabilityCode.SET_POSITION),
            DeviceType.HEATING, EnumSet.of(CapabilityCode.TURN_ON, CapabilityCode.TURN_OFF, CapabilityCode.SET_TEMPERATURE),
            DeviceType.TEMPERATURE_SENSOR, EnumSet.of(CapabilityCode.READ_TEMPERATURE, CapabilityCode.READ_HUMIDITY),
            DeviceType.PRESENCE_SENSOR, EnumSet.of(CapabilityCode.READ_PRESENCE),
            DeviceType.GAS_SENSOR, EnumSet.of(CapabilityCode.READ_GAS),
            DeviceType.SMOKE_SENSOR, EnumSet.of(CapabilityCode.READ_SMOKE),
            DeviceType.ENERGY_METER, EnumSet.of(CapabilityCode.READ_POWER)
    );

    public void validateCapabilityForDeviceType(DeviceType deviceType, CapabilityCode capabilityCode) {
        Set<CapabilityCode> allowed = ALLOWED_CAPABILITIES.get(deviceType);
        if (allowed == null || !allowed.contains(capabilityCode)) {
            throw new CustomException(
                    String.format("Capability '%s' is not supported for DeviceType '%s'", capabilityCode, deviceType),
                    HttpStatus.UNPROCESSABLE_ENTITY,
                    "UNSUPPORTED_CAPABILITY"
            );
        }
    }

    public void validateCapabilityMetadata(CapabilityCode capabilityCode, ValueType valueType, BigDecimal min, BigDecimal max, String allowedValuesJson) {
        if (valueType == ValueType.NUMERIC) {
            if (min != null && max != null && min.compareTo(max) > 0) {
                throw new CustomException("Minimum value cannot exceed maximum value", HttpStatus.UNPROCESSABLE_ENTITY, "INVALID_CAPABILITY_METADATA");
            }
        } else if (valueType == ValueType.ENUM) {
            if (allowedValuesJson == null || allowedValuesJson.trim().isEmpty()) {
                throw new CustomException("Allowed values JSON must be provided for ENUM value type", HttpStatus.UNPROCESSABLE_ENTITY, "INVALID_CAPABILITY_METADATA");
            }
        }
    }

    public void validateRoomRequired(DeviceType deviceType, Long roomId) {
        if (deviceType != DeviceType.ENERGY_METER && roomId == null) {
            throw new CustomException(
                    String.format("Room assignment is required for device type '%s'", deviceType),
                    HttpStatus.UNPROCESSABLE_ENTITY,
                    "ROOM_REQUIRED_FOR_DEVICE_TYPE"
            );
        }
    }
}
