package com.casahost.backend;

import com.casahost.backend.auth.entity.SessionStatus;
import com.casahost.backend.auth.entity.WebSession;
import com.casahost.backend.auth.repository.WebSessionRepository;
import com.casahost.backend.users.entity.Role;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.web.servlet.MockMvc;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.LocalDateTime;
import java.util.Base64;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

public class WebSessionIntegrationTest extends BaseIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private WebSessionRepository webSessionRepository;

    private User owner;
    private String rawSessionToken;
    private WebSession activeSession;

    @BeforeEach
    void setUp() throws Exception {
        webSessionRepository.deleteAll();
        userRepository.deleteAll();

        owner = userRepository.save(User.builder()
                .firstName("Youssef")
                .lastName("Benkirane")
                .email("youssef@casahost.com")
                .password("encoded_pass")
                .role(Role.VIP_OWNER)
                .build());

        rawSessionToken = "sess_raw_test_token_8899aabbcc";
        String tokenHash = hashString(rawSessionToken);

        activeSession = webSessionRepository.save(WebSession.builder()
                .sessionTokenHash(tokenHash)
                .userId(owner.getId())
                .tokenFamily("fam_test_01")
                .clientIp("127.0.0.1")
                .userAgent("Mozilla/5.0")
                .status(SessionStatus.ACTIVE)
                .expiresAt(LocalDateTime.now().plusDays(7))
                .build());
    }

    @Test
    @DisplayName("Active web session authenticates via HttpOnly cookie")
    void testSessionCookieAuthentication() throws Exception {
        Cookie sessionCookie = new Cookie("casahost_owner_session", rawSessionToken);

        mockMvc.perform(get("/api/auth/me")
                        .cookie(sessionCookie))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.email").value("youssef@casahost.com"));
    }

    @Test
    @DisplayName("Revoking session invalidates cookie authentication immediately")
    void testSessionRevocation() throws Exception {
        // Revoke session
        mockMvc.perform(delete("/api/auth/owner/sessions/" + activeSession.getId() + "?userId=" + owner.getId()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.message").value("Web session revoked successfully"));

        WebSession updated = webSessionRepository.findById(activeSession.getId()).orElseThrow();
        assertThat(updated.getStatus()).isEqualTo(SessionStatus.REVOKED);

        // Attempting to authenticate with revoked session cookie fails
        Cookie sessionCookie = new Cookie("casahost_owner_session", rawSessionToken);
        mockMvc.perform(get("/api/auth/me")
                        .cookie(sessionCookie))
                .andExpect(status().isUnauthorized());
    }

    private String hashString(String input) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] hash = digest.digest(input.getBytes(StandardCharsets.UTF_8));
        return Base64.getEncoder().encodeToString(hash);
    }
}
