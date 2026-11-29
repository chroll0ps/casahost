package com.casahost.backend;

import com.casahost.backend.auth.dto.AdminLoginRequest;
import com.casahost.backend.users.entity.Role;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

public class AdminAuthIntegrationTest extends BaseIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private ObjectMapper objectMapper;

    @BeforeEach
    void setUp() {
        userRepository.deleteAll();

        // Create Admin user
        userRepository.save(User.builder()
                .firstName("Super")
                .lastName("Admin")
                .email("admin@casahost.com")
                .password(passwordEncoder.encode("AdminSecret123!"))
                .role(Role.SUPER_ADMIN)
                .build());

        // Create non-admin VIP owner
        userRepository.save(User.builder()
                .firstName("Youssef")
                .lastName("Benkirane")
                .email("owner@casahost.com")
                .password(passwordEncoder.encode("OwnerSecret123!"))
                .role(Role.VIP_OWNER)
                .build());
    }

    @Test
    @DisplayName("Admin with valid credentials and administrative role logs in successfully")
    void testValidAdminLogin() throws Exception {
        AdminLoginRequest request = AdminLoginRequest.builder()
                .email("admin@casahost.com")
                .password("AdminSecret123!")
                .build();

        mockMvc.perform(post("/api/auth/admin/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.token").isString())
                .andExpect(jsonPath("$.refreshToken").isString())
                .andExpect(jsonPath("$.user.email").value("admin@casahost.com"))
                .andExpect(jsonPath("$.user.role").value("SUPER_ADMIN"))
                .andExpect(header().exists("X-Correlation-Id"));
    }

    @Test
    @DisplayName("Admin login with invalid password returns 401 UNAUTHORIZED")
    void testInvalidPassword() throws Exception {
        AdminLoginRequest request = AdminLoginRequest.builder()
                .email("admin@casahost.com")
                .password("WrongPassword")
                .build();

        mockMvc.perform(post("/api/auth/admin/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("INVALID_CREDENTIALS"))
                .andExpect(jsonPath("$.correlationId").isString());
    }

    @Test
    @DisplayName("Non-administrative VIP owner attempting Admin login is rejected with 403 FORBIDDEN_ROLE")
    void testNonAdminRoleDenied() throws Exception {
        AdminLoginRequest request = AdminLoginRequest.builder()
                .email("owner@casahost.com")
                .password("OwnerSecret123!")
                .build();

        mockMvc.perform(post("/api/auth/admin/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN_ROLE"));
    }

    @Test
    @DisplayName("Authenticated principal details can be retrieved via /api/auth/me")
    void testGetAuthenticatedPrincipal() throws Exception {
        AdminLoginRequest request = AdminLoginRequest.builder()
                .email("admin@casahost.com")
                .password("AdminSecret123!")
                .build();

        String responseJson = mockMvc.perform(post("/api/auth/admin/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andReturn().getResponse().getContentAsString();

        String token = objectMapper.readTree(responseJson).get("token").asText();

        mockMvc.perform(get("/api/auth/me")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.email").value("admin@casahost.com"))
                .andExpect(jsonPath("$.role").value("SUPER_ADMIN"));
    }
}
