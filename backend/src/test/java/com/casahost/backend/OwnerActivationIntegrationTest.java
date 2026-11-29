package com.casahost.backend;

import com.casahost.backend.auth.dto.ActivationPinRequest;
import com.casahost.backend.auth.dto.ActivationVerifyRequest;
import com.casahost.backend.auth.entity.ActivationCredential;
import com.casahost.backend.auth.entity.ActivationStatus;
import com.casahost.backend.auth.entity.DeviceType;
import com.casahost.backend.auth.repository.ActivationCredentialRepository;
import com.casahost.backend.auth.repository.TrustedDeviceRepository;
import com.casahost.backend.users.entity.Role;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import com.casahost.backend.auth.dto.RefreshTokenRequest;
import com.casahost.backend.auth.entity.DeviceEnrollmentStatus;
import com.casahost.backend.common.security.JwtUtils;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;

import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

public class OwnerActivationIntegrationTest extends BaseIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private ActivationCredentialRepository activationCredentialRepository;

    @Autowired
    private TrustedDeviceRepository trustedDeviceRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private JwtUtils jwtUtils;

    private User owner;

    @BeforeEach
    void setUp() {
        trustedDeviceRepository.deleteAll();
        activationCredentialRepository.deleteAll();
        userRepository.deleteAll();

        owner = userRepository.save(User.builder()
                .firstName("Youssef")
                .lastName("Benkirane")
                .email("youssef@casahost.com")
                .password(passwordEncoder.encode("Pass123!"))
                .role(Role.VIP_OWNER)
                .build());
    }

    @Test
    @DisplayName("Provision 6-digit activation PIN stores BCrypt hashed credential in DB")
    void testProvisionActivationPin() throws Exception {
        ActivationPinRequest request = ActivationPinRequest.builder()
                .userId(owner.getId())
                .build();

        String responseJson = mockMvc.perform(post("/api/auth/owner/activation/provision")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.userId").value(owner.getId()))
                .andExpect(jsonPath("$.pin").isString())
                .andExpect(jsonPath("$.maxAttempts").value(3))
                .andReturn().getResponse().getContentAsString();

        String pin = objectMapper.readTree(responseJson).get("pin").asText();
        assertThat(pin).matches("^[0-9]{6}$");

        List<ActivationCredential> credentials = activationCredentialRepository.findByUserId(owner.getId());
        assertThat(credentials).hasSize(1);
        ActivationCredential saved = credentials.get(0);
        assertThat(saved.getStatus()).isEqualTo(ActivationStatus.ACTIVE);
        // Raw PIN must NOT be stored in DB
        assertThat(saved.getHashedPin()).isNotEqualTo(pin);
        assertThat(passwordEncoder.matches(pin, saved.getHashedPin())).isTrue();
    }

    @Test
    @DisplayName("Verify valid activation PIN successfully enrolls trusted device and consumes PIN")
    void testVerifyValidPin() throws Exception {
        // Provision PIN
        String provisionJson = mockMvc.perform(post("/api/auth/owner/activation/provision")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new ActivationPinRequest(owner.getId()))))
                .andReturn().getResponse().getContentAsString();

        String pin = objectMapper.readTree(provisionJson).get("pin").asText();

        ActivationVerifyRequest verifyReq = ActivationVerifyRequest.builder()
                .userId(owner.getId())
                .pin(pin)
                .deviceName("iPhone 15 Pro Max")
                .deviceType(DeviceType.PHONE)
                .credentialFingerprint("fp-pubkey-sha256-xyz8899")
                .build();

        mockMvc.perform(post("/api/auth/owner/activation/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(verifyReq)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.trustedDevice.deviceName").value("iPhone 15 Pro Max"))
                .andExpect(jsonPath("$.trustedDevice.status").value("ACTIVE"))
                .andExpect(jsonPath("$.auth.token").isString())
                .andExpect(jsonPath("$.auth.refreshToken").isString())
                .andExpect(jsonPath("$.auth.user.email").value("youssef@casahost.com"));

        // Credential is now CONSUMED
        ActivationCredential cred = activationCredentialRepository.findByUserId(owner.getId()).get(0);
        assertThat(cred.getStatus()).isEqualTo(ActivationStatus.CONSUMED);
    }

    @Test
    @DisplayName("Incorrect PIN increments attempt count and locks after 3 failures")
    void testIncorrectPinLockout() throws Exception {
        mockMvc.perform(post("/api/auth/owner/activation/provision")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(new ActivationPinRequest(owner.getId()))));

        ActivationVerifyRequest badReq = ActivationVerifyRequest.builder()
                .userId(owner.getId())
                .pin("000000") // incorrect
                .deviceName("iPhone")
                .deviceType(DeviceType.PHONE)
                .credentialFingerprint("fp-bad-123")
                .build();

        // Attempt 1 -> 401
        mockMvc.perform(post("/api/auth/owner/activation/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(badReq)))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("INVALID_PIN"));

        // Attempt 2 -> 401
        mockMvc.perform(post("/api/auth/owner/activation/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(badReq)))
                .andExpect(status().isUnauthorized());

        // Attempt 3 -> 401
        mockMvc.perform(post("/api/auth/owner/activation/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(badReq)))
                .andExpect(status().isUnauthorized());

        // Attempt 4 -> 429 MAX_ATTEMPTS_EXCEEDED / Locked
        mockMvc.perform(post("/api/auth/owner/activation/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(badReq)))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.code").value("MAX_ATTEMPTS_EXCEEDED"));
    }

    @Test
    @DisplayName("A3: USER platform role activation -> 403 INELIGIBLE_OWNER_ROLE and credential NOT consumed")
    void testUserActivationDenied() throws Exception {
        User user = userRepository.save(User.builder()
                .firstName("Samir")
                .lastName("Guest")
                .email("samir@casahost.com")
                .password(passwordEncoder.encode("Pass123!"))
                .role(Role.USER)
                .build());

        String provJson = mockMvc.perform(post("/api/auth/owner/activation/provision")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new ActivationPinRequest(user.getId()))))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();

        String pin = objectMapper.readTree(provJson).get("pin").asText();

        ActivationVerifyRequest verifyReq = ActivationVerifyRequest.builder()
                .userId(user.getId())
                .pin(pin)
                .deviceName("Samsung Galaxy")
                .deviceType(DeviceType.PHONE)
                .credentialFingerprint("fp-samsung-123")
                .build();

        mockMvc.perform(post("/api/auth/owner/activation/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(verifyReq)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("INELIGIBLE_OWNER_ROLE"));

        // Credential MUST NOT be consumed
        ActivationCredential cred = activationCredentialRepository.findByUserId(user.getId()).get(0);
        assertThat(cred.getStatus()).isEqualTo(ActivationStatus.ACTIVE);
        assertThat(cred.getConsumedAt()).isNull();
    }

    @Test
    @DisplayName("A6: Expired PIN is rejected with 410 PIN_EXPIRED")
    void testExpiredPinRejection() throws Exception {
        String provJson = mockMvc.perform(post("/api/auth/owner/activation/provision")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new ActivationPinRequest(owner.getId()))))
                .andReturn().getResponse().getContentAsString();

        String pin = objectMapper.readTree(provJson).get("pin").asText();

        // Expire credential in DB
        ActivationCredential cred = activationCredentialRepository.findByUserId(owner.getId()).get(0);
        cred.setExpiresAt(LocalDateTime.now().minusMinutes(5));
        activationCredentialRepository.save(cred);

        ActivationVerifyRequest verifyReq = ActivationVerifyRequest.builder()
                .userId(owner.getId())
                .pin(pin)
                .deviceName("iPhone")
                .deviceType(DeviceType.PHONE)
                .credentialFingerprint("fp-exp-123")
                .build();

        mockMvc.perform(post("/api/auth/owner/activation/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(verifyReq)))
                .andExpect(status().isGone())
                .andExpect(jsonPath("$.code").value("PIN_EXPIRED"));
    }

    @Test
    @DisplayName("A7: Replay of consumed PIN is rejected with 400 PIN_ALREADY_USED")
    void testReplayRejected() throws Exception {
        String provJson = mockMvc.perform(post("/api/auth/owner/activation/provision")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new ActivationPinRequest(owner.getId()))))
                .andReturn().getResponse().getContentAsString();

        String pin = objectMapper.readTree(provJson).get("pin").asText();

        ActivationVerifyRequest verifyReq = ActivationVerifyRequest.builder()
                .userId(owner.getId())
                .pin(pin)
                .deviceName("iPhone 15")
                .deviceType(DeviceType.PHONE)
                .credentialFingerprint("fp-first-time")
                .build();

        // 1st time succeeds
        mockMvc.perform(post("/api/auth/owner/activation/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(verifyReq)))
                .andExpect(status().isOk());

        // 2nd time fails
        mockMvc.perform(post("/api/auth/owner/activation/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(verifyReq)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("PIN_ALREADY_USED"));
    }

    @Test
    @DisplayName("A8: Cross-user tampering with another user's PIN fails")
    void testCrossUserTamperingFails() throws Exception {
        User otherOwner = userRepository.save(User.builder()
                .firstName("Other")
                .lastName("Owner")
                .email("other@casahost.com")
                .password(passwordEncoder.encode("Pass123!"))
                .role(Role.OWNER)
                .build());

        String provJson = mockMvc.perform(post("/api/auth/owner/activation/provision")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new ActivationPinRequest(owner.getId()))))
                .andReturn().getResponse().getContentAsString();

        String ownerPin = objectMapper.readTree(provJson).get("pin").asText();

        // otherOwner tries to submit owner's PIN
        ActivationVerifyRequest crossReq = ActivationVerifyRequest.builder()
                .userId(otherOwner.getId())
                .pin(ownerPin)
                .deviceName("Attacker Phone")
                .deviceType(DeviceType.PHONE)
                .credentialFingerprint("fp-attacker")
                .build();

        mockMvc.perform(post("/api/auth/owner/activation/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(crossReq)))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("ACTIVATION_NOT_FOUND"));
    }

    @Test
    @DisplayName("R1: Owner activation returns refresh token containing trustedDeviceId claim")
    void testR1_ActivationRefreshTokenContainsDeviceClaim() throws Exception {
        String provJson = mockMvc.perform(post("/api/auth/owner/activation/provision")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new ActivationPinRequest(owner.getId()))))
                .andReturn().getResponse().getContentAsString();

        String pin = objectMapper.readTree(provJson).get("pin").asText();

        ActivationVerifyRequest verifyReq = ActivationVerifyRequest.builder()
                .userId(owner.getId())
                .pin(pin)
                .deviceName("iPhone 15 Pro")
                .deviceType(DeviceType.PHONE)
                .credentialFingerprint("fp-r1-device")
                .build();

        String verifyJson = mockMvc.perform(post("/api/auth/owner/activation/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(verifyReq)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();

        Long deviceId = objectMapper.readTree(verifyJson).get("trustedDevice").get("id").asLong();
        String refreshToken = objectMapper.readTree(verifyJson).get("auth").get("refreshToken").asText();

        Long claimDeviceId = jwtUtils.extractTrustedDeviceId(refreshToken);
        assertThat(claimDeviceId).isEqualTo(deviceId);
    }

    @Test
    @DisplayName("R2: Valid refresh token with ACTIVE device successfully refreshes and reissues token")
    void testR2_DeviceBoundRefreshTokenReissuesSuccess() throws Exception {
        String provJson = mockMvc.perform(post("/api/auth/owner/activation/provision")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new ActivationPinRequest(owner.getId()))))
                .andReturn().getResponse().getContentAsString();

        String pin = objectMapper.readTree(provJson).get("pin").asText();

        ActivationVerifyRequest verifyReq = ActivationVerifyRequest.builder()
                .userId(owner.getId())
                .pin(pin)
                .deviceName("iPhone 15 Pro")
                .deviceType(DeviceType.PHONE)
                .credentialFingerprint("fp-r2-device")
                .build();

        String verifyJson = mockMvc.perform(post("/api/auth/owner/activation/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(verifyReq)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();

        Long deviceId = objectMapper.readTree(verifyJson).get("trustedDevice").get("id").asLong();
        String initialRefreshToken = objectMapper.readTree(verifyJson).get("auth").get("refreshToken").asText();

        // Refresh token
        RefreshTokenRequest refreshReq = new RefreshTokenRequest(initialRefreshToken);
        String refreshJson = mockMvc.perform(post("/api/auth/refresh-token")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(refreshReq)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.token").isString())
                .andExpect(jsonPath("$.data.refreshToken").isString())
                .andReturn().getResponse().getContentAsString();

        String reissuedRefreshToken = objectMapper.readTree(refreshJson).get("data").get("refreshToken").asText();
        Long reissuedDeviceId = jwtUtils.extractTrustedDeviceId(reissuedRefreshToken);
        assertThat(reissuedDeviceId).isEqualTo(deviceId);
    }

    @Test
    @DisplayName("R3: Revoking trusted device causes /refresh-token to return 403 DEVICE_REVOKED")
    void testR3_RevokedDeviceRefreshTokenDenied() throws Exception {
        String provJson = mockMvc.perform(post("/api/auth/owner/activation/provision")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new ActivationPinRequest(owner.getId()))))
                .andReturn().getResponse().getContentAsString();

        String pin = objectMapper.readTree(provJson).get("pin").asText();

        ActivationVerifyRequest verifyReq = ActivationVerifyRequest.builder()
                .userId(owner.getId())
                .pin(pin)
                .deviceName("iPhone 15 Pro")
                .deviceType(DeviceType.PHONE)
                .credentialFingerprint("fp-r3-device")
                .build();

        String verifyJson = mockMvc.perform(post("/api/auth/owner/activation/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(verifyReq)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();

        Long deviceId = objectMapper.readTree(verifyJson).get("trustedDevice").get("id").asLong();
        String refreshToken = objectMapper.readTree(verifyJson).get("auth").get("refreshToken").asText();

        // Revoke the device
        com.casahost.backend.auth.entity.TrustedDevice enrolledDevice = trustedDeviceRepository.findById(deviceId).orElseThrow();
        enrolledDevice.setStatus(DeviceEnrollmentStatus.REVOKED);
        trustedDeviceRepository.save(enrolledDevice);

        // Attempt refresh
        RefreshTokenRequest refreshReq = new RefreshTokenRequest(refreshToken);
        mockMvc.perform(post("/api/auth/refresh-token")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(refreshReq)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("DEVICE_REVOKED"));
    }

    @Test
    @DisplayName("R4: Generic refresh token without trustedDeviceId continues to work")
    void testR4_GenericRefreshTokenPreserved() throws Exception {
        String legacyRefreshToken = jwtUtils.generateRefreshToken(owner.getEmail());
        assertThat(jwtUtils.extractTrustedDeviceId(legacyRefreshToken)).isNull();

        RefreshTokenRequest refreshReq = new RefreshTokenRequest(legacyRefreshToken);
        mockMvc.perform(post("/api/auth/refresh-token")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(refreshReq)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.token").isString())
                .andExpect(jsonPath("$.data.refreshToken").isString());
    }

    @Test
    @DisplayName("R5: Multi-device isolation: revoking Device A does NOT affect Device B refresh")
    void testR5_MultiDeviceRevocationIsolation() throws Exception {
        com.casahost.backend.auth.entity.TrustedDevice deviceA = trustedDeviceRepository.save(
                com.casahost.backend.auth.entity.TrustedDevice.builder()
                        .userId(owner.getId())
                        .deviceName("Device A")
                        .credentialFingerprint("fp-dev-a")
                        .status(DeviceEnrollmentStatus.REVOKED)
                        .build());

        com.casahost.backend.auth.entity.TrustedDevice deviceB = trustedDeviceRepository.save(
                com.casahost.backend.auth.entity.TrustedDevice.builder()
                        .userId(owner.getId())
                        .deviceName("Device B")
                        .credentialFingerprint("fp-dev-b")
                        .status(DeviceEnrollmentStatus.ACTIVE)
                        .build());

        String tokenA = jwtUtils.generateOwnerMobileRefreshToken(owner.getEmail(), deviceA.getId());
        String tokenB = jwtUtils.generateOwnerMobileRefreshToken(owner.getEmail(), deviceB.getId());

        // Device A refresh fails 403
        mockMvc.perform(post("/api/auth/refresh-token")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new RefreshTokenRequest(tokenA))))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("DEVICE_REVOKED"));

        // Device B refresh succeeds 200
        mockMvc.perform(post("/api/auth/refresh-token")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new RefreshTokenRequest(tokenB))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.token").isString());
    }

    @Test
    @DisplayName("R6: Validly signed refresh token referencing unowned device returns 403 UNTRUSTED_DEVICE")
    void testR6_UnownedDeviceIdRefreshTokenDenied() throws Exception {
        String tokenForUnownedDevice = jwtUtils.generateOwnerMobileRefreshToken(owner.getEmail(), 999999L);

        mockMvc.perform(post("/api/auth/refresh-token")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new RefreshTokenRequest(tokenForUnownedDevice))))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("UNTRUSTED_DEVICE"));
    }

    @Test
    @DisplayName("R7: Cryptographically tampered refresh token fails signature validation 401")
    void testR7_CryptographicallyTamperedRefreshTokenFailsSignature() throws Exception {
        String validToken = jwtUtils.generateOwnerMobileRefreshToken(owner.getEmail(), 1L);
        // Tamper with the signature bytes at the end of the JWT
        String tamperedToken = validToken.substring(0, validToken.length() - 5) + "abcde";

        mockMvc.perform(post("/api/auth/refresh-token")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new RefreshTokenRequest(tamperedToken))))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("INVALID_REFRESH_TOKEN"));
    }
}
