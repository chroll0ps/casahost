package com.casahost.backend;

import com.casahost.backend.auth.dto.OwnerChallengeApproveRequest;
import com.casahost.backend.auth.dto.OwnerChallengeScanRequest;
import com.casahost.backend.auth.entity.*;
import com.casahost.backend.auth.repository.*;
import com.casahost.backend.common.security.JwtUtils;
import com.casahost.backend.users.entity.Role;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;

import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.util.Base64;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/**
 * Focused R1A proof for device-bound QR approval. These tests use the real
 * Spring MVC/security/service/repository path and a PostgreSQL-backed test
 * profile when that profile is available.
 */
@TestPropertySource(properties = {
        "casahost.auth.qr.approval.enabled=true",
        "casahost.auth.test-harness.enabled=false"
})
class M8R1ASecureApprovalIntegrationTest extends BaseIntegrationTest {

    @Autowired MockMvc mockMvc;
    @Autowired UserRepository userRepository;
    @Autowired TrustedDeviceRepository trustedDeviceRepository;
    @Autowired WebLoginChallengeRepository challengeRepository;
    @Autowired WebSessionRepository sessionRepository;
    @Autowired OwnerPortalEntitlementRepository entitlementRepository;
    @Autowired ActivationCredentialRepository activationCredentialRepository;
    @Autowired OwnerWebLoginPinRepository webLoginPinRepository;
    @Autowired JwtUtils jwtUtils;
    @Autowired ObjectMapper objectMapper;

    private User owner;
    private User otherOwner;
    private TrustedDevice device;
    private TrustedDevice otherDevice;
    private KeyPair keyPair;
    private String ownerToken;
    private String otherToken;

    @BeforeEach
    void setUp() throws Exception {
        sessionRepository.deleteAll();
        challengeRepository.deleteAll();
        webLoginPinRepository.deleteAll();
        activationCredentialRepository.deleteAll();
        trustedDeviceRepository.deleteAll();
        entitlementRepository.deleteAll();
        userRepository.deleteAll();

        owner = userRepository.save(User.builder().firstName("R1A").lastName("Owner")
                .email("r1a-owner@casahost.test").password("encoded").role(Role.OWNER).build());
        otherOwner = userRepository.save(User.builder().firstName("Other").lastName("Owner")
                .email("r1a-other@casahost.test").password("encoded").role(Role.OWNER).build());
        entitlementRepository.save(OwnerPortalEntitlement.builder().userId(owner.getId())
                .status(EntitlementStatus.ACTIVE).invitationReference("r1a-owner").invitationStatus("PENDING").build());
        entitlementRepository.save(OwnerPortalEntitlement.builder().userId(otherOwner.getId())
                .status(EntitlementStatus.ACTIVE).invitationReference("r1a-other").invitationStatus("PENDING").build());

        device = trustedDeviceRepository.save(TrustedDevice.builder().userId(owner.getId())
                .deviceName("R1A iPhone").deviceType(DeviceType.PHONE).credentialFingerprint("r1a-device")
                .status(DeviceEnrollmentStatus.ACTIVE).build());
        otherDevice = trustedDeviceRepository.save(TrustedDevice.builder().userId(otherOwner.getId())
                .deviceName("Other iPhone").deviceType(DeviceType.PHONE).credentialFingerprint("r1a-other-device")
                .status(DeviceEnrollmentStatus.ACTIVE).build());
        // Access tokens are now bound to a live canonical WebSession.  The
        // pre-convergence tests generated unbound JWTs, which the production
        // filter correctly rejects with 401/403.
        WebSession ownerSession = sessionRepository.saveAndFlush(WebSession.builder()
                .sessionTokenHash("r1a-owner-session-" + owner.getId())
                .userId(owner.getId()).tokenFamily("r1a-owner-family-" + owner.getId())
                .clientType("MOBILE").platform("IOS").trustedDeviceId(device.getId())
                .status(SessionStatus.ACTIVE).expiresAt(LocalDateTime.now().plusHours(1))
                .build());
        WebSession otherSession = sessionRepository.saveAndFlush(WebSession.builder()
                .sessionTokenHash("r1a-other-session-" + otherOwner.getId())
                .userId(otherOwner.getId()).tokenFamily("r1a-other-family-" + otherOwner.getId())
                .clientType("MOBILE").platform("ANDROID").trustedDeviceId(otherDevice.getId())
                .status(SessionStatus.ACTIVE).expiresAt(LocalDateTime.now().plusHours(1))
                .build());
        ownerToken = "Bearer " + jwtUtils.generateToken(owner.getEmail(), owner.getRole().name(), device.getId(), ownerSession.getId());
        otherToken = "Bearer " + jwtUtils.generateToken(otherOwner.getEmail(), otherOwner.getRole().name(), otherDevice.getId(), otherSession.getId());

        keyPair = KeyPairGenerator.getInstance("RSA").generateKeyPair();
        String publicKey = Base64.getEncoder().encodeToString(keyPair.getPublic().getEncoded());
        mockMvc.perform(put("/api/auth/owner/trusted-devices/{id}/approval-key", device.getId())
                        .header(HttpHeaders.AUTHORIZATION, ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "approvalPublicKey", publicKey,
                                "approvalKeyAlgorithm", "RSA_SHA256"))))
                .andExpect(status().isOk());
    }

    @Test
    void validSignatureApprovesAndPreviewIsOwnerBound() throws Exception {
        Challenge challenge = prepareScannedChallenge();
        JsonNode preview = objectMapper.readTree(mockMvc.perform(get("/api/auth/owner/challenges/{id}/preview", challenge.id)
                        .header(HttpHeaders.AUTHORIZATION, ownerToken))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());

        String payload = preview.get("approvalPayload").asText();
        String signature = sign(payload, keyPair);
        mockMvc.perform(post("/api/auth/owner/challenges/{id}/approve", challenge.id)
                        .header(HttpHeaders.AUTHORIZATION, ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(OwnerChallengeApproveRequest.builder()
                                .trustedDeviceId(device.getId()).approvalPayload(payload).signature(signature).build())))
                .andExpect(status().isOk());

        assertThat(challengeRepository.findByChallengeId(challenge.id).orElseThrow().getStatus())
                .isEqualTo(ChallengeStatus.APPROVED);
    }

    @Test
    void invalidWrongDeviceAndTamperedProofsDoNotTransition() throws Exception {
        Challenge challenge = prepareScannedChallenge();
        JsonNode preview = objectMapper.readTree(mockMvc.perform(get("/api/auth/owner/challenges/{id}/preview", challenge.id)
                        .header(HttpHeaders.AUTHORIZATION, ownerToken))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        String payload = preview.get("approvalPayload").asText();

        mockMvc.perform(post("/api/auth/owner/challenges/{id}/approve", challenge.id)
                        .header(HttpHeaders.AUTHORIZATION, otherToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(OwnerChallengeApproveRequest.builder()
                                .trustedDeviceId(otherDevice.getId()).approvalPayload(payload)
                                .signature(sign(payload, keyPair)).build())))
                .andExpect(status().isNotFound());

        mockMvc.perform(post("/api/auth/owner/challenges/{id}/approve", challenge.id)
                        .header(HttpHeaders.AUTHORIZATION, ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(OwnerChallengeApproveRequest.builder()
                                .trustedDeviceId(device.getId()).approvalPayload(payload + "-tampered")
                                .signature(sign(payload, keyPair)).build())))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("INVALID_APPROVAL_PROOF"));

        assertThat(challengeRepository.findByChallengeId(challenge.id).orElseThrow().getStatus())
                .isEqualTo(ChallengeStatus.SCANNED);
    }

    @Test
    void browserAuthorityIsRequiredAndConsumeIsOneTimeUnderConcurrency() throws Exception {
        Challenge challenge = prepareScannedChallenge();
        JsonNode preview = objectMapper.readTree(mockMvc.perform(get("/api/auth/owner/challenges/{id}/preview", challenge.id)
                        .header(HttpHeaders.AUTHORIZATION, ownerToken))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        approve(challenge.id, preview.get("approvalPayload").asText());

        mockMvc.perform(post("/api/auth/owner/challenges/{id}/consume", challenge.id))
                .andExpect(status().isNotFound());

        ExecutorService executor = Executors.newFixedThreadPool(2);
        try {
            Future<Integer> first = executor.submit(() -> consume(challenge));
            Future<Integer> second = executor.submit(() -> consume(challenge));
            int firstStatus = first.get();
            int secondStatus = second.get();
            assertThat(java.util.List.of(firstStatus, secondStatus)).containsExactlyInAnyOrder(200, 409);
        } finally {
            executor.shutdownNow();
        }

        assertThat(sessionRepository.findByUserId(owner.getId())).hasSize(2);
        assertThat(challengeRepository.findByChallengeId(challenge.id).orElseThrow().getStatus())
                .isEqualTo(ChallengeStatus.CONSUMED);
    }

    @Test
    void revokedDeviceCannotScanOrApprove() throws Exception {
        device.setStatus(DeviceEnrollmentStatus.REVOKED);
        trustedDeviceRepository.save(device);
        String init = mockMvc.perform(post("/api/auth/owner/challenges"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        String id = objectMapper.readTree(init).get("challengeId").asText();
        mockMvc.perform(post("/api/auth/owner/challenges/{id}/scanned", id)
                        .header(HttpHeaders.AUTHORIZATION, ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(OwnerChallengeScanRequest.builder()
                                .trustedDeviceId(device.getId()).build())))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("DEVICE_REVOKED"));
    }

    @Test
    void approvalKeyEnrollmentIsPrincipalScoped() throws Exception {
        KeyPair otherKey = KeyPairGenerator.getInstance("RSA").generateKeyPair();
        mockMvc.perform(put("/api/auth/owner/trusted-devices/{id}/approval-key", device.getId())
                        .header(HttpHeaders.AUTHORIZATION, otherToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "approvalPublicKey", Base64.getEncoder().encodeToString(otherKey.getPublic().getEncoded()),
                                "approvalKeyAlgorithm", "RSA_SHA256"))))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("DEVICE_NOT_FOUND"));
    }

    private Challenge prepareScannedChallenge() throws Exception {
        String init = mockMvc.perform(post("/api/auth/owner/challenges"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        JsonNode json = objectMapper.readTree(init);
        String id = json.get("challengeId").asText();
        String browserToken = json.get("browserToken").asText();
        mockMvc.perform(post("/api/auth/owner/challenges/{id}/scanned", id)
                        .header(HttpHeaders.AUTHORIZATION, ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(OwnerChallengeScanRequest.builder()
                                .trustedDeviceId(device.getId()).build())))
                .andExpect(status().isOk());
        return new Challenge(id, browserToken);
    }

    private void approve(String challengeId, String payload) throws Exception {
        mockMvc.perform(post("/api/auth/owner/challenges/{id}/approve", challengeId)
                        .header(HttpHeaders.AUTHORIZATION, ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(OwnerChallengeApproveRequest.builder()
                                .trustedDeviceId(device.getId()).approvalPayload(payload)
                                .signature(sign(payload, keyPair)).build())))
                .andExpect(status().isOk());
    }

    private int consume(Challenge challenge) throws Exception {
        return mockMvc.perform(post("/api/auth/owner/challenges/{id}/consume", challenge.id)
                        .header("X-Casahost-Browser-Token", challenge.browserToken))
                .andReturn().getResponse().getStatus();
    }

    private String sign(String payload, KeyPair pair) throws Exception {
        Signature signer = Signature.getInstance("SHA256withRSA");
        signer.initSign(pair.getPrivate());
        signer.update(payload.getBytes(StandardCharsets.UTF_8));
        return Base64.getEncoder().encodeToString(signer.sign());
    }

    private record Challenge(String id, String browserToken) { }
}
