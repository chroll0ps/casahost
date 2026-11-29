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
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.time.LocalDateTime;
import java.util.Base64;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/**
 * Current QR/temporary-code contract regression tests. These fixtures use
 * access tokens bound to live WebSession rows and device-bound RSA approval
 * keys, matching the production authentication filter and service contract.
 */
@TestPropertySource(properties = {
        "casahost.auth.qr.approval.enabled=true",
        "casahost.auth.web-temporary-code-enabled=true"
})
class OwnerQrChallengeIntegrationTest extends BaseIntegrationTest {

    @Autowired MockMvc mockMvc;
    @Autowired UserRepository userRepository;
    @Autowired TrustedDeviceRepository trustedDeviceRepository;
    @Autowired WebLoginChallengeRepository challengeRepository;
    @Autowired WebSessionRepository sessionRepository;
    @Autowired OwnerPortalEntitlementRepository entitlementRepository;
    @Autowired JwtUtils jwtUtils;
    @Autowired ObjectMapper objectMapper;

    private User owner;
    private User otherOwner;
    private TrustedDevice device;
    private TrustedDevice otherDevice;
    private KeyPair approvalKey;
    private String ownerToken;
    private String otherToken;

    @BeforeEach
    void setUp() throws Exception {
        sessionRepository.deleteAll();
        challengeRepository.deleteAll();
        trustedDeviceRepository.deleteAll();
        entitlementRepository.deleteAll();
        userRepository.deleteAll();

        owner = userRepository.save(User.builder().firstName("Youssef").lastName("Benkirane")
                .email("qr-owner@casahost.test").password("encoded").role(Role.VIP_OWNER).build());
        otherOwner = userRepository.save(User.builder().firstName("Karim").lastName("Alami")
                .email("qr-other@casahost.test").password("encoded").role(Role.OWNER).build());
        entitlementRepository.save(OwnerPortalEntitlement.builder().userId(owner.getId())
                .status(EntitlementStatus.ACTIVE).invitationReference("qr-owner").invitationStatus("PENDING").build());
        entitlementRepository.save(OwnerPortalEntitlement.builder().userId(otherOwner.getId())
                .status(EntitlementStatus.ACTIVE).invitationReference("qr-other").invitationStatus("PENDING").build());

        device = trustedDeviceRepository.save(TrustedDevice.builder().userId(owner.getId())
                .deviceName("QR Owner Phone").deviceType(DeviceType.PHONE).credentialFingerprint("qr-owner-device")
                .status(DeviceEnrollmentStatus.ACTIVE).build());
        otherDevice = trustedDeviceRepository.save(TrustedDevice.builder().userId(otherOwner.getId())
                .deviceName("QR Other Phone").deviceType(DeviceType.PHONE).credentialFingerprint("qr-other-device")
                .status(DeviceEnrollmentStatus.ACTIVE).build());

        WebSession ownerSession = sessionRepository.saveAndFlush(WebSession.builder()
                .sessionTokenHash("qr-owner-session-" + owner.getId()).userId(owner.getId())
                .tokenFamily("qr-owner-family-" + owner.getId()).clientType("MOBILE").platform("IOS")
                .trustedDeviceId(device.getId()).status(SessionStatus.ACTIVE)
                .expiresAt(LocalDateTime.now().plusHours(1)).build());
        WebSession otherSession = sessionRepository.saveAndFlush(WebSession.builder()
                .sessionTokenHash("qr-other-session-" + otherOwner.getId()).userId(otherOwner.getId())
                .tokenFamily("qr-other-family-" + otherOwner.getId()).clientType("MOBILE").platform("ANDROID")
                .trustedDeviceId(otherDevice.getId()).status(SessionStatus.ACTIVE)
                .expiresAt(LocalDateTime.now().plusHours(1)).build());
        ownerToken = "Bearer " + jwtUtils.generateToken(owner.getEmail(), owner.getRole().name(), device.getId(), ownerSession.getId());
        otherToken = "Bearer " + jwtUtils.generateToken(otherOwner.getEmail(), otherOwner.getRole().name(), otherDevice.getId(), otherSession.getId());

        approvalKey = KeyPairGenerator.getInstance("RSA").generateKeyPair();
        mockMvc.perform(put("/api/auth/owner/trusted-devices/{id}/approval-key", device.getId())
                        .header(HttpHeaders.AUTHORIZATION, ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "approvalPublicKey", Base64.getEncoder().encodeToString(approvalKey.getPublic().getEncoded()),
                                "approvalKeyAlgorithm", "RSA_SHA256"))))
                .andExpect(status().isOk());
    }

    @Test
    void temporaryChallengeUsesCurrentContractAndStrongAuthorities() throws Exception {
        JsonNode response = objectMapper.readTree(mockMvc.perform(post("/api/auth/owner/challenges")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"mode\":\"TEMPORARY_CODE\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.challengeId").isString())
                .andExpect(jsonPath("$.qrPayload").value(org.hamcrest.Matchers.startsWith("casahost://auth/web/temporary/")))
                .andExpect(jsonPath("$.browserToken").isString())
                .andExpect(jsonPath("$.expiresAt").isString())
                .andReturn().getResponse().getContentAsString());

        assertThat(response.get("challengeId").asText()).startsWith("ch-");
        assertThat(response.get("browserToken").asText().length()).isGreaterThanOrEqualTo(43);
        assertThat(LocalDateTime.parse(response.get("expiresAt").asText())).isAfter(LocalDateTime.now());
    }

    @Test
    void temporaryCodeVerifiesAgainstTheSameBoundChallengeAndIsOneTime() throws Exception {
        JsonNode initialized = objectMapper.readTree(mockMvc.perform(post("/api/auth/owner/challenges")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"mode\":\"TEMPORARY_CODE\"}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
        String challengeId = initialized.get("challengeId").asText();
        String browserToken = initialized.get("browserToken").asText();

        mockMvc.perform(post("/api/auth/owner/challenges/{id}/temporary-code/bind", challengeId)
                        .header(HttpHeaders.AUTHORIZATION, ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(OwnerChallengeScanRequest.builder()
                                .trustedDeviceId(device.getId()).build())))
                .andExpect(status().isOk());

        JsonNode generated = objectMapper.readTree(mockMvc.perform(post("/api/auth/owner/challenges/{id}/temporary-code", challengeId)
                        .header(HttpHeaders.AUTHORIZATION, ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"validitySeconds\":120}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
        assertThat(generated.get("challengeId").asText()).isEqualTo(challengeId);
        String code = generated.get("code").asText();
        assertThat(code).matches("[0-9]{8}");

        mockMvc.perform(post("/api/auth/owner/challenges/{id}/temporary-code/verify", challengeId)
                        .header("X-Casahost-Browser-Token", browserToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("code", code))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("AUTHENTICATED"))
                .andExpect(header().string(HttpHeaders.SET_COOKIE, org.hamcrest.Matchers.containsString("HttpOnly")));

        mockMvc.perform(post("/api/auth/owner/challenges/{id}/temporary-code/verify", challengeId)
                        .header("X-Casahost-Browser-Token", browserToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("code", code))))
                .andExpect(status().isConflict());
    }

    @Test
    void temporaryCodeAlwaysUsesTheExactChallengeIdentity() throws Exception {
        Challenge first = createChallenge(true);
        Challenge newer = createChallenge(true);
        TemporaryChallenge firstCode = bindAndGenerateTemporaryCode(first);
        bindAndGenerateTemporaryCode(newer);

        WebLoginChallenge firstRow = challengeRepository.findByChallengeId(first.id).orElseThrow();
        WebLoginChallenge newerRow = challengeRepository.findByChallengeId(newer.id).orElseThrow();
        String firstHash = firstRow.getTemporaryCodeHash();
        String newerHash = newerRow.getTemporaryCodeHash();
        assertThat(firstHash).isNotBlank();
        assertThat(newerHash).isNotBlank();

        // The newer challenge must not be selected by browser/device lookup.
        // Using the first code against the newer endpoint is rejected by the
        // newer challenge's own browser authority before hash evaluation.
        mockMvc.perform(post("/api/auth/owner/challenges/{id}/temporary-code/verify", newer.id)
                        .header("X-Casahost-Browser-Token", first.browserToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("code", firstCode.code))))
                .andExpect(status().isNotFound());

        mockMvc.perform(post("/api/auth/owner/challenges/{id}/temporary-code/verify", first.id)
                        .header("X-Casahost-Browser-Token", first.browserToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("code", firstCode.code))))
                .andExpect(status().isOk());

        WebLoginChallenge newerAfter = challengeRepository.findByChallengeId(newer.id).orElseThrow();
        assertThat(newerAfter.getTemporaryCodeHash()).isEqualTo(newerHash);
        assertThat(challengeRepository.findByChallengeId(first.id).orElseThrow().getTemporaryCodeHash())
                .isEqualTo(firstHash);
    }

    private TemporaryChallenge bindAndGenerateTemporaryCode(Challenge challenge) throws Exception {
        mockMvc.perform(post("/api/auth/owner/challenges/{id}/temporary-code/bind", challenge.id)
                        .header(HttpHeaders.AUTHORIZATION, ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(OwnerChallengeScanRequest.builder()
                                .trustedDeviceId(device.getId()).build())))
                .andExpect(status().isOk());
        JsonNode generated = objectMapper.readTree(mockMvc.perform(post("/api/auth/owner/challenges/{id}/temporary-code", challenge.id)
                        .header(HttpHeaders.AUTHORIZATION, ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"validitySeconds\":120}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        return new TemporaryChallenge(generated.get("challengeId").asText(), generated.get("code").asText());
    }

    @Test
    void secureChallengeLifecycleIsBrowserBoundAndOneTime() throws Exception {
        Challenge challenge = prepareScannedChallenge(false);
        String payload = preview(challenge.id).get("approvalPayload").asText();
        approve(challenge.id, payload);

        mockMvc.perform(get("/api/auth/owner/challenges/{id}/status", challenge.id)
                        .header("X-Casahost-Browser-Token", challenge.browserToken))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("APPROVED"));

        mockMvc.perform(post("/api/auth/owner/challenges/{id}/consume", challenge.id)
                        .header("X-Casahost-Browser-Token", "wrong-browser-authority"))
                .andExpect(status().isForbidden())
                .andExpect(header().doesNotExist(HttpHeaders.SET_COOKIE));

        mockMvc.perform(post("/api/auth/owner/challenges/{id}/consume", challenge.id)
                        .header("X-Casahost-Browser-Token", challenge.browserToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("AUTHENTICATED"))
                .andExpect(header().string(HttpHeaders.SET_COOKIE, org.hamcrest.Matchers.containsString("HttpOnly")));

        assertThat(sessionRepository.findByUserId(owner.getId())).hasSize(2);
        mockMvc.perform(post("/api/auth/owner/challenges/{id}/consume", challenge.id)
                        .header("X-Casahost-Browser-Token", challenge.browserToken))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("CHALLENGE_ALREADY_CONSUMED"));
    }

    @Test
    void validApprovalIsRequiredAndWrongOwnerCannotApprove() throws Exception {
        Challenge challenge = prepareScannedChallenge(false);
        JsonNode preview = preview(challenge.id);
        String payload = preview.get("approvalPayload").asText();

        mockMvc.perform(post("/api/auth/owner/challenges/{id}/approve", challenge.id)
                        .header(HttpHeaders.AUTHORIZATION, otherToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(OwnerChallengeApproveRequest.builder()
                                .trustedDeviceId(otherDevice.getId()).approvalPayload(payload)
                                .signature(sign(payload, approvalKey)).build())))
                .andExpect(status().isNotFound());

        mockMvc.perform(post("/api/auth/owner/challenges/{id}/approve", challenge.id)
                        .header(HttpHeaders.AUTHORIZATION, ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(OwnerChallengeApproveRequest.builder()
                                .trustedDeviceId(device.getId()).approvalPayload(payload + "-tampered")
                                .signature(sign(payload, approvalKey)).build())))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("INVALID_APPROVAL_PROOF"));

        assertThat(challengeRepository.findByChallengeId(challenge.id).orElseThrow().getStatus())
                .isEqualTo(ChallengeStatus.SCANNED);
    }

    @Test
    void rejectIsOwnerBoundAndIdempotent() throws Exception {
        Challenge challenge = prepareScannedChallenge(false);

        mockMvc.perform(post("/api/auth/owner/challenges/{id}/reject", challenge.id)
                        .header(HttpHeaders.AUTHORIZATION, otherToken))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/auth/owner/challenges/{id}/reject", challenge.id)
                        .header(HttpHeaders.AUTHORIZATION, ownerToken))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("REJECTED"));
        mockMvc.perform(post("/api/auth/owner/challenges/{id}/reject", challenge.id)
                        .header(HttpHeaders.AUTHORIZATION, ownerToken))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("REJECTED"));
    }

    @Test
    void revokedDeviceCannotScan() throws Exception {
        device.setStatus(DeviceEnrollmentStatus.REVOKED);
        trustedDeviceRepository.saveAndFlush(device);
        Challenge challenge = createChallenge(false);
        mockMvc.perform(post("/api/auth/owner/challenges/{id}/scanned", challenge.id)
                        .header(HttpHeaders.AUTHORIZATION, ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(OwnerChallengeScanRequest.builder()
                                .trustedDeviceId(device.getId()).build())))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("DEVICE_REVOKED"));
    }

    private Challenge prepareScannedChallenge(boolean temporary) throws Exception {
        Challenge challenge = createChallenge(temporary);
        mockMvc.perform(post("/api/auth/owner/challenges/{id}/scanned", challenge.id)
                        .header(HttpHeaders.AUTHORIZATION, ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(OwnerChallengeScanRequest.builder()
                                .trustedDeviceId(device.getId()).build())))
                .andExpect(status().isOk());
        return challenge;
    }

    private Challenge createChallenge(boolean temporary) throws Exception {
        var request = post("/api/auth/owner/challenges");
        if (temporary) {
            request.contentType(MediaType.APPLICATION_JSON).content("{\"mode\":\"TEMPORARY_CODE\"}");
        }
        JsonNode json = objectMapper.readTree(mockMvc.perform(request)
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        return new Challenge(json.get("challengeId").asText(), json.get("browserToken").asText());
    }

    private JsonNode preview(String challengeId) throws Exception {
        return objectMapper.readTree(mockMvc.perform(get("/api/auth/owner/challenges/{id}/preview", challengeId)
                        .header(HttpHeaders.AUTHORIZATION, ownerToken))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }

    private void approve(String challengeId, String payload) throws Exception {
        mockMvc.perform(post("/api/auth/owner/challenges/{id}/approve", challengeId)
                        .header(HttpHeaders.AUTHORIZATION, ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(OwnerChallengeApproveRequest.builder()
                                .trustedDeviceId(device.getId()).approvalPayload(payload)
                                .signature(sign(payload, approvalKey)).build())))
                .andExpect(status().isOk());
    }

    private String sign(String payload, KeyPair pair) throws Exception {
        Signature signer = Signature.getInstance("SHA256withRSA");
        signer.initSign(pair.getPrivate());
        signer.update(payload.getBytes(StandardCharsets.UTF_8));
        return Base64.getEncoder().encodeToString(signer.sign());
    }

    private record Challenge(String id, String browserToken) { }

    private record TemporaryChallenge(String challengeId, String code) { }
}
