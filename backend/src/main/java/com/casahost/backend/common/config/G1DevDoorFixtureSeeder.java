package com.casahost.backend.common.config;

import com.casahost.backend.devices.entity.CapabilityCode;
import com.casahost.backend.devices.entity.ConfigurationStatus;
import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.entity.DeviceCapability;
import com.casahost.backend.devices.entity.DeviceType;
import com.casahost.backend.devices.entity.ValueType;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.properties.repository.PropertyRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.CommandLineRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Opt-in development fixture for the G1 runtime acceptance suite.
 *
 * This is deliberately disabled by default and creates no controller or
 * physical-device binding. It is safe to run repeatedly because the stable
 * device key is used as the idempotency key.
 */
@Component
@ConditionalOnProperty(name = "casahost.g1.dev-fixture.enabled", havingValue = "true")
@RequiredArgsConstructor
@Slf4j
public class G1DevDoorFixtureSeeder implements CommandLineRunner {

    private static final long PROPERTY_ID = 4L;
    private static final String DEVICE_KEY = "g1_test_front_door";

    private final ControllableDeviceRepository controllableDeviceRepository;
    private final PropertyRepository propertyRepository;

    @Override
    @Transactional
    public void run(String... args) {
        if (!propertyRepository.existsById(PROPERTY_ID)) {
            log.warn("G1 dev door fixture skipped: property {} does not exist", PROPERTY_ID);
            return;
        }

        ControllableDevice device = controllableDeviceRepository.findByDeviceKey(DEVICE_KEY)
                .orElseGet(() -> ControllableDevice.builder()
                        .deviceKey(DEVICE_KEY)
                        .displayName("G1 Test Front Door")
                        .deviceType(DeviceType.DOOR_LOCK)
                        .configurationStatus(ConfigurationStatus.ACTIVE)
                        .propertyId(PROPERTY_ID)
                        .build());

        device.setDisplayName("G1 Test Front Door");
        device.setDeviceType(DeviceType.DOOR_LOCK);
        device.setConfigurationStatus(ConfigurationStatus.ACTIVE);
        device.setPropertyId(PROPERTY_ID);
        device.setControllerNodeId(null);
        device.setRoomId(null);

        device.getCapabilities().clear();
        device.getCapabilities().add(DeviceCapability.builder()
                .controllableDevice(device)
                .capabilityCode(CapabilityCode.UNLOCK)
                .valueType(ValueType.ACTION)
                .build());
        device.getCapabilities().add(DeviceCapability.builder()
                .controllableDevice(device)
                .capabilityCode(CapabilityCode.LOCK)
                .valueType(ValueType.ACTION)
                .build());

        ControllableDevice saved = controllableDeviceRepository.save(device);
        log.info("G1 dev door fixture ready: propertyId={} deviceId={} deviceKey={}",
                PROPERTY_ID, saved.getId(), DEVICE_KEY);
    }
}
