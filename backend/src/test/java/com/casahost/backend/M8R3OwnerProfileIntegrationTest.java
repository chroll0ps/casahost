package com.casahost.backend;

import com.casahost.backend.auth.entity.SessionStatus;
import com.casahost.backend.auth.entity.WebSession;
import com.casahost.backend.auth.repository.WebSessionRepository;
import com.casahost.backend.common.security.JwtUtils;
import com.casahost.backend.users.entity.Role;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.LocalDateTime;
import java.util.Base64;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Principal-scoped Owner Profile contract and security regression coverage. */
class M8R3OwnerProfileIntegrationTest extends BaseIntegrationTest {

    @Autowired MockMvc mockMvc;
    @Autowired UserRepository userRepository;
    @Autowired WebSessionRepository webSessionRepository;
    @Autowired JwtUtils jwtUtils;
    @Autowired ObjectMapper objectMapper;

    private User owner;
    private User otherOwner;
    private WebSession ownerSession;
    private String ownerToken;
    private String ownerSessionToken;

    @BeforeEach
    void setUp() {
        webSessionRepository.deleteAll();
        userRepository.deleteAll();

        owner = userRepository.save(User.builder()
                .firstName("Profile")
                .lastName("Owner")
                .email("m8-r3-owner@casahost.test")
                .password("encoded")
                .role(Role.OWNER)
                .phone("+212 500 000 001")
                .language("fr")
                .build());
        otherOwner = userRepository.save(User.builder()
                .firstName("Other")
                .lastName("Owner")
                .email("m8-r3-other@casahost.test")
                .password("encoded")
                .role(Role.OWNER)
                .build());

        ownerSessionToken = "m8-r3-session-token";
        ownerSession = webSessionRepository.save(WebSession.builder()
                .sessionTokenHash(hash(ownerSessionToken))
                .userId(owner.getId())
                .tokenFamily("m8-r3-family")
                .status(SessionStatus.ACTIVE)
                .expiresAt(LocalDateTime.now().plusHours(1))
                .build());
        ownerToken = "Bearer " + jwtUtils.generateToken(
                owner.getEmail(), owner.getRole().name(), null, ownerSession.getId());
    }

    @Test
    void authenticatedOwnerReadsOwnCanonicalProfileWithoutSecrets() throws Exception {
        mockMvc.perform(get("/api/owner/profile")
                        .header(HttpHeaders.AUTHORIZATION, ownerToken)
                        .param("userId", String.valueOf(otherOwner.getId())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(owner.getId()))
                .andExpect(jsonPath("$.displayName").value("Profile Owner"))
                .andExpect(jsonPath("$.email").value(owner.getEmail()))
                .andExpect(jsonPath("$.role").value("OWNER"))
                .andExpect(jsonPath("$.password").doesNotExist())
                .andExpect(jsonPath("$.passwordHash").doesNotExist())
                .andExpect(jsonPath("$.sessionToken").doesNotExist())
                .andExpect(jsonPath("$.refreshToken").doesNotExist());
    }

    @Test
    void unauthenticatedProfileReadIsRejected() throws Exception {
        mockMvc.perform(get("/api/owner/profile"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void legacyUserIdRouteStillDoesNotExposeAnotherOwner() throws Exception {
        mockMvc.perform(get("/api/users/" + otherOwner.getId())
                        .header(HttpHeaders.AUTHORIZATION, ownerToken))
                .andExpect(status().isNotFound());
    }

    @Test
    void safePatchPersistsAndDoesNotCreateOrRevokeSession() throws Exception {
        long sessionsBefore = webSessionRepository.findByUserId(owner.getId()).size();
        mockMvc.perform(patch("/api/owner/profile")
                        .header(HttpHeaders.AUTHORIZATION, ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "firstName", "Updated",
                                "lastName", "Owner",
                                "phone", "+212 500 000 002",
                                "language", "en"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.displayName").value("Updated Owner"))
                .andExpect(jsonPath("$.phone").value("+212 500 000 002"))
                .andExpect(jsonPath("$.language").value("en"));

        User persisted = userRepository.findById(owner.getId()).orElseThrow();
        assertThat(persisted.getFirstName()).isEqualTo("Updated");
        assertThat(persisted.getPhone()).isEqualTo("+212 500 000 002");
        assertThat(webSessionRepository.findByUserId(owner.getId())).hasSize((int) sessionsBefore);
        assertThat(webSessionRepository.findById(ownerSession.getId()).orElseThrow().getStatus())
                .isEqualTo(SessionStatus.ACTIVE);

        mockMvc.perform(get("/api/auth/me").header(HttpHeaders.AUTHORIZATION, ownerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(owner.getId()));
    }

    @Test
    void invalidAndForbiddenFieldsAreRejectedWithoutMutation() throws Exception {
        mockMvc.perform(patch("/api/owner/profile")
                        .header(HttpHeaders.AUTHORIZATION, ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("firstName", "   "))))
                .andExpect(status().isUnprocessableEntity());

        mockMvc.perform(patch("/api/owner/profile")
                        .header(HttpHeaders.AUTHORIZATION, ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "role", "ADMIN",
                                "accountStatus", "SUSPENDED",
                                "password", "new-secret"))))
                .andExpect(status().isBadRequest());

        User unchanged = userRepository.findById(owner.getId()).orElseThrow();
        assertThat(unchanged.getRole()).isEqualTo(Role.OWNER);
        assertThat(unchanged.getEmail()).isEqualTo("m8-r3-owner@casahost.test");
    }

    @Test
    void cookieMutationRequiresCsrfButBearerMobileMutationDoesNot() throws Exception {
        Cookie cookie = new Cookie("casahost_owner_session", ownerSessionToken);
        mockMvc.perform(patch("/api/owner/profile")
                        .cookie(cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("firstName", "Cookie"))))
                .andExpect(status().isForbidden());

        mockMvc.perform(patch("/api/owner/profile")
                        .cookie(cookie)
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("firstName", "Cookie"))))
                .andExpect(status().isOk());
    }

    private static String hash(String value) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                    .digest(value.getBytes(StandardCharsets.UTF_8));
            return Base64.getEncoder().encodeToString(digest);
        } catch (Exception ex) {
            throw new IllegalStateException(ex);
        }
    }
}
