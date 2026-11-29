package com.casahost.backend.scenes.service;

import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.devices.entity.CapabilityCode;
import com.casahost.backend.devices.entity.DeviceCapability;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Set;

@Service
@RequiredArgsConstructor
public class SceneActionParameterValidationService {

    private final ObjectMapper objectMapper;

    /**
     * Normalizes an API parameter value to an object and validates the
     * capability's existing device metadata contract. It has no command or
     * MQTT side effects and is intentionally limited to scene definitions.
     */
    public JsonNode normalizeAndValidate(CapabilityCode capabilityCode,
                                         DeviceCapability capability,
                                         JsonNode suppliedParameters) {
        JsonNode parameters = normalizeObject(suppliedParameters);
        if (!isActionable(capabilityCode)) {
            throw invalid("Capability '" + capabilityCode + "' cannot be used as a scene action", "CAPABILITY_NOT_ACTIONABLE");
        }

        switch (capabilityCode) {
            case TURN_ON, TURN_OFF, LOCK, UNLOCK, OPEN, CLOSE -> {
                // Parameterless capabilities: cleanly return empty object
                return objectMapper.createObjectNode();
            }
            case SET_BRIGHTNESS -> {
                JsonNode valNode = parameters.has("brightness") ? parameters.get("brightness") : parameters.get("value");
                if (valNode == null) {
                    throw invalid("Parameter 'brightness' must be numeric", "INVALID_SCENE_PARAMETERS");
                }
                validateNumberNode(valNode, "brightness", boundedMin(capability, BigDecimal.ZERO),
                        boundedMax(capability, BigDecimal.valueOf(100)));
                com.fasterxml.jackson.databind.node.ObjectNode clean = objectMapper.createObjectNode();
                clean.set("brightness", valNode);
                return clean;
            }
            case SET_POSITION -> {
                JsonNode valNode = parameters.has("position") ? parameters.get("position") : parameters.get("value");
                if (valNode == null) {
                    throw invalid("Parameter 'position' must be numeric", "INVALID_SCENE_PARAMETERS");
                }
                validateNumberNode(valNode, "position", boundedMin(capability, BigDecimal.ZERO),
                        boundedMax(capability, BigDecimal.valueOf(100)));
                com.fasterxml.jackson.databind.node.ObjectNode clean = objectMapper.createObjectNode();
                clean.set("position", valNode);
                return clean;
            }
            case SET_TEMPERATURE -> {
                JsonNode valNode = parameters.has("temperature") ? parameters.get("temperature")
                        : parameters.has("targetTemperature") ? parameters.get("targetTemperature")
                        : parameters.get("value");
                if (valNode == null) {
                    throw invalid("Parameter 'temperature' must be numeric", "INVALID_SCENE_PARAMETERS");
                }
                validateNumberNode(valNode, "temperature", capability.getMinValue(), capability.getMaxValue());
                com.fasterxml.jackson.databind.node.ObjectNode clean = objectMapper.createObjectNode();
                clean.set("temperature", valNode);
                return clean;
            }
            case SET_MODE -> {
                JsonNode modeNode = parameters.has("mode") ? parameters.get("mode") : parameters.get("value");
                if (modeNode == null || !modeNode.isTextual() || modeNode.textValue().isBlank()) {
                    throw invalid("Enum scene parameter must be a non-empty string", "INVALID_SCENE_PARAMETERS");
                }
                String modeStr = modeNode.textValue().trim().toUpperCase(java.util.Locale.ROOT);
                validateEnumText(modeStr, capability);
                com.fasterxml.jackson.databind.node.ObjectNode clean = objectMapper.createObjectNode();
                clean.put("mode", modeStr);
                return clean;
            }
            case SET_FAN_SPEED -> {
                JsonNode fanNode = parameters.has("fanSpeed") ? parameters.get("fanSpeed") : parameters.get("value");
                if (fanNode == null || !fanNode.isTextual() || fanNode.textValue().isBlank()) {
                    throw invalid("Enum scene parameter must be a non-empty string", "INVALID_SCENE_PARAMETERS");
                }
                String fanStr = fanNode.textValue().trim().toUpperCase(java.util.Locale.ROOT);
                validateEnumText(fanStr, capability);
                com.fasterxml.jackson.databind.node.ObjectNode clean = objectMapper.createObjectNode();
                clean.put("fanSpeed", fanStr);
                return clean;
            }
            default -> throw invalid("Unsupported scene capability '" + capabilityCode + "'", "CAPABILITY_NOT_ACTIONABLE");
        }
    }

    private BigDecimal boundedMin(DeviceCapability capability, BigDecimal fallback) {
        BigDecimal metadataMin = capability.getMinValue();
        return metadataMin == null ? fallback : metadataMin.max(fallback);
    }

    private BigDecimal boundedMax(DeviceCapability capability, BigDecimal fallback) {
        BigDecimal metadataMax = capability.getMaxValue();
        return metadataMax == null ? fallback : metadataMax.min(fallback);
    }

    private JsonNode normalizeObject(JsonNode supplied) {
        if (supplied == null || supplied.isNull()) {
            return objectMapper.createObjectNode();
        }
        if (supplied.isTextual()) {
            try {
                supplied = objectMapper.readTree(supplied.textValue());
            } catch (JsonProcessingException e) {
                throw invalid("Scene action parameters must be valid JSON", "INVALID_SCENE_PARAMETERS");
            }
        }
        if (supplied == null || !supplied.isObject()) {
            throw invalid("Scene action parameters must be a JSON object", "INVALID_SCENE_PARAMETERS");
        }
        return supplied;
    }

    private void validateNumberNode(JsonNode value, String field, BigDecimal metadataMin, BigDecimal metadataMax) {
        if (value == null || !value.isNumber()) {
            throw invalid("Parameter '" + field + "' must be numeric", "INVALID_SCENE_PARAMETERS");
        }
        BigDecimal number;
        try {
            number = value.decimalValue();
        } catch (ArithmeticException e) {
            throw invalid("Parameter '" + field + "' must be numeric", "INVALID_SCENE_PARAMETERS");
        }
        if (metadataMin != null && number.compareTo(metadataMin) < 0) {
            throw invalid("Parameter '" + field + "' is below the device minimum", "INVALID_SCENE_PARAMETERS");
        }
        if (metadataMax != null && number.compareTo(metadataMax) > 0) {
            throw invalid("Parameter '" + field + "' exceeds the device maximum", "INVALID_SCENE_PARAMETERS");
        }
    }

    private void validateEnumText(String value, DeviceCapability capability) {
        String allowed = capability.getAllowedValuesJson();
        if (allowed == null || allowed.isBlank()) {
            return;
        }
        try {
            JsonNode allowedValues = objectMapper.readTree(allowed);
            if (!allowedValues.isArray() || !containsText(allowedValues, value)) {
                throw invalid("Enum scene parameter is not allowed by the device capability", "INVALID_SCENE_PARAMETERS");
            }
        } catch (JsonProcessingException e) {
            throw invalid("Device capability allowed values are malformed", "INVALID_CAPABILITY_METADATA");
        }
    }

    private boolean containsText(JsonNode array, String value) {
        Iterator<JsonNode> iterator = array.elements();
        while (iterator.hasNext()) {
            JsonNode item = iterator.next();
            if (item.isTextual() && item.textValue().equalsIgnoreCase(value)) {
                return true;
            }
        }
        return false;
    }

    private boolean isActionable(CapabilityCode code) {
        return switch (code) {
            case TURN_ON, TURN_OFF, SET_BRIGHTNESS, SET_TEMPERATURE, SET_MODE,
                    SET_FAN_SPEED, LOCK, UNLOCK, OPEN, CLOSE, SET_POSITION -> true;
            default -> false;
        };
    }

    private CustomException invalid(String message, String error) {
        return new CustomException(message, HttpStatus.UNPROCESSABLE_ENTITY, error);
    }
}
