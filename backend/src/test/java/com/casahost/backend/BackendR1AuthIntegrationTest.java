package com.casahost.backend;

import com.casahost.backend.auth.dto.*;
import com.casahost.backend.auth.entity.EntitlementStatus;
import com.casahost.backend.auth.service.AuthService;
import com.casahost.backend.users.entity.Role;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class BackendR1AuthIntegrationTest extends BaseIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private AuthService authService;

    @Autowired
    private UserRepository userRepository;

    private User testUser;

    @BeforeEach
    void setUp() {
        userRepository.deleteAll();
        testUser = userRepository.save(User.builder()
                .firstName("VIP")
                .lastName("Owner")
                .email("vip.owner@casahost.com")
                .password("encoded_password")
                .role(Role.VIP_OWNER)
                .build());
    }

    @Test
    @DisplayName("DELTA-1: Public self-registration is strictly prohibited and returns 403 FORBIDDEN")
    void testPublicRegistrationProhibited() throws Exception {
        RegisterRequest request = RegisterRequest.builder()
                .firstName("Unauthorized")
                .lastName("User")
                .email("unauthorized.owner@casahost.com")
                .password("Password123!")
                .role(Role.USER)
                .build();

        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code", is("PUBLIC_REGISTRATION_PROHIBITED")))
                .andExpect(jsonPath("$.message", containsString("Public self-registration is strictly prohibited")));
    }

    @Test
    @DisplayName("DELTA-2: Unapproved random visitor fails Portal Gate verification")
    void testUnapprovedPortalGateVerification() throws Exception {
        mockMvc.perform(get("/api/auth/owner/portal-gate/verify")
                        .param("token", "invalid_random_gate_token"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.valid", is(false)))
                .andExpect(jsonPath("$.status", is("NOT_PROVISIONED")));
    }

    @Test
    @DisplayName("DELTA-3: Admin provisions Owner Entitlement and approves secret-free Portal Gate")
    void testAdminProvisionEntitlementAndPortalGate() throws Exception {
        EntitlementProvisionRequest provisionRequest = EntitlementProvisionRequest.builder()
                .userId(testUser.getId())
                .tenantId(null)
                .status(EntitlementStatus.ACTIVE)
                .build();

        EntitlementResponse provisionResponse = authService.provisionOwnerEntitlement(provisionRequest, "test-corr-1");
        String inviteRef = provisionResponse.getInvitationReference();
        assertThat(inviteRef).startsWith("invite_");

        // 1. Consume invitation reference -> Sets HttpOnly casahost_portal_gate cookie & redirects to clean /login
        String responseContent = mockMvc.perform(post("/api/auth/owner/portal-gate/invite/consume")
                        .param("invitationReference", inviteRef))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status", is("GATE_ESTABLISHED")))
                .andExpect(jsonPath("$.redirectUrl", is("/login")))
                .andExpect(header().exists(HttpHeaders.SET_COOKIE))
                .andExpect(header().string(HttpHeaders.SET_COOKIE, containsString("casahost_portal_gate=")))
                .andReturn().getResponse().getContentAsString();

        // 2. Replay attempt on consumed invitation reference must be DENIED (Single-use policy)
        mockMvc.perform(post("/api/auth/owner/portal-gate/invite/consume")
                        .param("invitationReference", inviteRef))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code", is("INVITATION_REPLAY_DENIED")));
    }

    @Test
    @DisplayName("DELTA-4: Owner Web Login PIN Lifecycle (Generate -> Verify -> Session Creation)")
    void testOwnerWebLoginPinLifecycle() throws Exception {
        authService.provisionOwnerEntitlement(EntitlementProvisionRequest.builder()
                .userId(testUser.getId())
                .status(EntitlementStatus.ACTIVE)
                .build(), "test-corr-2");

        WebLoginPinGenerateRequest genRequest = WebLoginPinGenerateRequest.builder()
                .userId(testUser.getId())
                .build();

        WebLoginPinResponse genResponse = authService.generateOwnerWebLoginPin(genRequest, "test-corr-3");
        String pin = genResponse.getPin();

        WebLoginPinVerifyRequest verifyRequest = WebLoginPinVerifyRequest.builder()
                .userId(testUser.getId())
                .pin(pin)
                .build();

        mockMvc.perform(post("/api/auth/owner/web-login-pin/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(verifyRequest)))
                .andExpect(status().isOk())
                .andExpect(header().exists("Set-Cookie"))
                .andExpect(jsonPath("$.status", is("AUTHENTICATED")))
                .andExpect(jsonPath("$.user.id", is(testUser.getId().intValue())));

        // Replay attempt must fail (Single-use PIN)
        mockMvc.perform(post("/api/auth/owner/web-login-pin/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(verifyRequest)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code", is("PIN_ALREADY_USED")));
    }

    @Test
    @DisplayName("DELTA-5: Credential Domain Separation (Activation PIN cannot authenticate Owner Web)")
    void testCredentialDomainSeparation() throws Exception {
        authService.provisionOwnerEntitlement(EntitlementProvisionRequest.builder()
                .userId(testUser.getId())
                .status(EntitlementStatus.ACTIVE)
                .build(), "test-corr-4-ent");

        // Provision Activation PIN
        ActivationPinResponse actResponse = authService.provisionActivationPin(testUser.getId(), "test-corr-4");
        String actPin = actResponse.getPin();

        WebLoginPinVerifyRequest verifyWithActPin = WebLoginPinVerifyRequest.builder()
                .userId(testUser.getId())
                .pin(actPin)
                .build();

        // 1. Activation PIN alone does NOT create WebLoginPin record -> Returns 404 PIN_NOT_FOUND
        mockMvc.perform(post("/api/auth/owner/web-login-pin/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(verifyWithActPin)))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code", is("PIN_NOT_FOUND")));

        // 2. Generate actual Web Login PIN
        WebLoginPinResponse webPinResp = authService.generateOwnerWebLoginPin(WebLoginPinGenerateRequest.builder()
                .userId(testUser.getId())
                .build(), "test-corr-4-gen");

        // 3. Attempting to verify using Activation PIN against active WebLoginPin -> Returns 401 INVALID_PIN
        if (!actPin.equals(webPinResp.getPin())) {
            mockMvc.perform(post("/api/auth/owner/web-login-pin/verify")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(verifyWithActPin)))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code", is("INVALID_PIN")));
        }
    }

    @Test
    @DisplayName("DELTA-6: Suspended Entitlement blocks authentication")
    void testSuspendedEntitlementBlocksAuth() throws Exception {
        authService.provisionOwnerEntitlement(EntitlementProvisionRequest.builder()
                .userId(testUser.getId())
                .status(EntitlementStatus.SUSPENDED)
                .build(), "test-corr-5");

        WebLoginPinGenerateRequest genRequest = WebLoginPinGenerateRequest.builder()
                .userId(testUser.getId())
                .build();

        mockMvc.perform(post("/api/auth/owner/web-login-pin/generate")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(genRequest)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code", is("ENTITLEMENT_SUSPENDED")));
    }
}
