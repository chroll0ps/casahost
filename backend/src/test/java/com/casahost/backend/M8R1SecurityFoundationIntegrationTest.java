package com.casahost.backend;

import com.casahost.backend.auth.entity.DeviceEnrollmentStatus;
import com.casahost.backend.auth.entity.DeviceType;
import com.casahost.backend.auth.entity.TrustedDevice;
import com.casahost.backend.auth.entity.WebSession;
import com.casahost.backend.auth.entity.SessionStatus;
import com.casahost.backend.auth.repository.TrustedDeviceRepository;
import com.casahost.backend.auth.repository.WebSessionRepository;
import com.casahost.backend.common.security.JwtUtils;
import com.casahost.backend.users.dto.UserResponse;
import com.casahost.backend.users.entity.Role;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import java.time.LocalDateTime;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Focused principal-scoping regression tests for M8-R1. */
class M8R1SecurityFoundationIntegrationTest extends BaseIntegrationTest {
    @Autowired MockMvc mockMvc;
    @Autowired UserRepository userRepository;
    @Autowired TrustedDeviceRepository trustedDeviceRepository;
    @Autowired WebSessionRepository webSessionRepository;
    @Autowired JwtUtils jwtUtils;
    @Autowired ObjectMapper objectMapper;

    private User owner;
    private User other;
    private String ownerToken;

    @BeforeEach
    void setUp() {
        webSessionRepository.deleteAll();
        trustedDeviceRepository.deleteAll();
        userRepository.deleteAll();
        owner = userRepository.save(User.builder().firstName("Owner").lastName("A")
                .email("m8-owner-a@casahost.test").password("encoded").role(Role.OWNER).build());
        other = userRepository.save(User.builder().firstName("Owner").lastName("B")
                .email("m8-owner-b@casahost.test").password("encoded").role(Role.OWNER).build());
        ownerToken = "Bearer " + jwtUtils.generateToken(owner.getEmail(), owner.getRole().name());
    }

    @Test
    void ownerCannotReadOrUpdateAnotherProfile() throws Exception {
        mockMvc.perform(get("/api/users/" + other.getId()).header(HttpHeaders.AUTHORIZATION, ownerToken))
                .andExpect(status().isNotFound());

        UserResponse request = UserResponse.builder().firstName("Changed").lastName("Nope").build();
        mockMvc.perform(put("/api/users/" + other.getId())
                        .header(HttpHeaders.AUTHORIZATION, ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isNotFound());
    }

    @Test
    void ownerSessionAndDeviceOperationsIgnoreCallerUserId() throws Exception {
        TrustedDevice otherDevice = trustedDeviceRepository.save(TrustedDevice.builder()
                .userId(other.getId()).deviceName("Other phone").deviceType(DeviceType.PHONE)
                .credentialFingerprint("m8-other-device").status(DeviceEnrollmentStatus.ACTIVE).build());
        WebSession otherSession = webSessionRepository.save(WebSession.builder()
                .sessionTokenHash("m8-other-session").userId(other.getId()).tokenFamily("m8-family")
                .status(SessionStatus.ACTIVE).expiresAt(LocalDateTime.now().plusDays(1)).build());

        mockMvc.perform(get("/api/auth/owner/trusted-devices?userId=" + other.getId())
                        .header(HttpHeaders.AUTHORIZATION, ownerToken))
                .andExpect(status().isOk());
        mockMvc.perform(delete("/api/auth/owner/trusted-devices/" + otherDevice.getId() + "?userId=" + other.getId())
                        .header(HttpHeaders.AUTHORIZATION, ownerToken))
                .andExpect(status().isNotFound());

        mockMvc.perform(get("/api/auth/owner/sessions?userId=" + other.getId())
                        .header(HttpHeaders.AUTHORIZATION, ownerToken))
                .andExpect(status().isOk());
        mockMvc.perform(delete("/api/auth/owner/sessions/" + otherSession.getId() + "?userId=" + other.getId())
                        .header(HttpHeaders.AUTHORIZATION, ownerToken))
                .andExpect(status().isNotFound());
    }
}
