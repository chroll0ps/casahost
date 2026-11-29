package com.casahost.backend;

import com.casahost.backend.auth.entity.DeviceEnrollmentStatus;
import com.casahost.backend.auth.entity.DeviceType;
import com.casahost.backend.auth.entity.TrustedDevice;
import com.casahost.backend.auth.repository.TrustedDeviceRepository;
import com.casahost.backend.users.entity.Role;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.web.servlet.MockMvc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

public class TrustedDeviceIntegrationTest extends BaseIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private TrustedDeviceRepository trustedDeviceRepository;

    private User owner;
    private TrustedDevice device;

    @BeforeEach
    void setUp() {
        trustedDeviceRepository.deleteAll();
        userRepository.deleteAll();

        owner = userRepository.save(User.builder()
                .firstName("Youssef")
                .lastName("Benkirane")
                .email("youssef@casahost.com")
                .password("encoded_pass")
                .role(Role.VIP_OWNER)
                .build());

        device = trustedDeviceRepository.save(TrustedDevice.builder()
                .userId(owner.getId())
                .deviceName("iPad Pro 12.9")
                .deviceType(DeviceType.TABLET)
                .credentialFingerprint("fp-ipad-8822")
                .status(DeviceEnrollmentStatus.ACTIVE)
                .build());
    }

    @Test
    @DisplayName("List trusted devices returns owner enrolled hardware")
    void testListTrustedDevices() throws Exception {
        mockMvc.perform(get("/api/auth/owner/trusted-devices?userId=" + owner.getId()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].deviceName").value("iPad Pro 12.9"))
                .andExpect(jsonPath("$[0].status").value("ACTIVE"));
    }

    @Test
    @DisplayName("Revoke trusted device transitions device to REVOKED status")
    void testRevokeTrustedDevice() throws Exception {
        mockMvc.perform(delete("/api/auth/owner/trusted-devices/" + device.getId() + "?userId=" + owner.getId()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.message").value("Trusted device revoked successfully"));

        TrustedDevice updated = trustedDeviceRepository.findById(device.getId()).orElseThrow();
        assertThat(updated.getStatus()).isEqualTo(DeviceEnrollmentStatus.REVOKED);
        assertThat(updated.getRevokedAt()).isNotNull();
    }
}
