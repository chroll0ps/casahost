package com.casahost.backend.rules.service;

import com.casahost.backend.devices.entity.CapabilityCode;
import com.casahost.backend.devices.entity.DeviceType;
import com.casahost.backend.rules.entity.RuleTriggerType;
import com.casahost.backend.rules.entity.RuleValueType;

import java.util.Collections;
import java.util.EnumSet;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

/**
 * Central V1 trigger contract. Keeping this list explicit prevents clients from
 * turning arbitrary JSON paths into executable automation configuration.
 */
public final class RuleTriggerFieldRegistry {

    private static final Map<String, Definition> TELEMETRY_FIELDS = Map.of(
            "temperature", new Definition("temperature", RuleValueType.NUMBER,
                    CapabilityCode.READ_TEMPERATURE, EnumSet.of(DeviceType.TEMPERATURE_SENSOR), Collections.emptySet()),
            "humidity", new Definition("humidity", RuleValueType.NUMBER,
                    CapabilityCode.READ_HUMIDITY, EnumSet.of(DeviceType.TEMPERATURE_SENSOR), Collections.emptySet()),
            "gas", new Definition("gasLevelPercent", RuleValueType.NUMBER,
                    CapabilityCode.READ_GAS, EnumSet.of(DeviceType.GAS_SENSOR), Collections.emptySet()),
            "gaslevelpercent", new Definition("gasLevelPercent", RuleValueType.NUMBER,
                    CapabilityCode.READ_GAS, EnumSet.of(DeviceType.GAS_SENSOR), Collections.emptySet())
    );

    private static final Map<String, Definition> STATE_FIELDS = Map.of(
            "power", new Definition("power", RuleValueType.ENUM, null,
                    EnumSet.of(DeviceType.LIGHT, DeviceType.AIR_CONDITIONER), Set.of("ON", "OFF")),
            "state", new Definition("state", RuleValueType.ENUM, null,
                    EnumSet.of(DeviceType.CURTAIN), Set.of("OPEN", "CLOSED")),
            "position", new Definition("position", RuleValueType.NUMBER, null,
                    EnumSet.of(DeviceType.CURTAIN), Collections.emptySet()),
            "brightness", new Definition("brightness", RuleValueType.NUMBER, null,
                    EnumSet.of(DeviceType.LIGHT), Collections.emptySet()),
            "targettemperature", new Definition("targetTemperature", RuleValueType.NUMBER, null,
                    EnumSet.of(DeviceType.AIR_CONDITIONER), Collections.emptySet())
    );

    private RuleTriggerFieldRegistry() {
    }

    public static Optional<Definition> find(RuleTriggerType triggerType, String sourceField) {
        if (triggerType == null || sourceField == null) return Optional.empty();
        String normalized = sourceField.trim().toLowerCase(Locale.ROOT);
        return Optional.ofNullable(triggerType == RuleTriggerType.TELEMETRY_THRESHOLD
                ? TELEMETRY_FIELDS.get(normalized)
                : STATE_FIELDS.get(normalized));
    }

    public record Definition(String canonicalField,
                             RuleValueType valueType,
                             CapabilityCode requiredCapability,
                             Set<DeviceType> compatibleDeviceTypes,
                             Set<String> allowedValues) {

        public boolean supportsDeviceType(DeviceType type) {
            return compatibleDeviceTypes.isEmpty() || compatibleDeviceTypes.contains(type);
        }

        public boolean supportsEnumValue(String value) {
            return allowedValues.isEmpty() || allowedValues.contains(value);
        }
    }
}
