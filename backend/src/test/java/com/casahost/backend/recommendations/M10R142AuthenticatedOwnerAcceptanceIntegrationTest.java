package com.casahost.backend.recommendations;

import com.casahost.backend.BaseIntegrationTest;
import com.casahost.backend.auth.dto.AuthResponse;
import com.casahost.backend.auth.dto.LoginRequest;
import com.casahost.backend.auth.entity.DeviceEnrollmentStatus;
import com.casahost.backend.auth.entity.DeviceType;
import com.casahost.backend.auth.entity.EntitlementStatus;
import com.casahost.backend.auth.entity.TrustedDevice;
import com.casahost.backend.auth.repository.OwnerPortalEntitlementRepository;
import com.casahost.backend.auth.repository.TrustedDeviceRepository;
import com.casahost.backend.auth.service.AuthService;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.entity.PropertyMembership;
import com.casahost.backend.properties.entity.PropertyRole;
import com.casahost.backend.properties.entity.PropertyStatus;
import com.casahost.backend.properties.entity.PropertyType;
import com.casahost.backend.properties.repository.PropertyMembershipRepository;
import com.casahost.backend.properties.repository.PropertyRepository;
import com.casahost.backend.recommendations.dto.AcceptRecommendationRequest;
import com.casahost.backend.recommendations.entity.Recommendation;
import com.casahost.backend.recommendations.entity.RecommendationFeedbackEventType;
import com.casahost.backend.recommendations.entity.RecommendationStatus;
import com.casahost.backend.recommendations.entity.RecommendationType;
import com.casahost.backend.recommendations.repository.RecommendationFeedbackEventRepository;
import com.casahost.backend.recommendations.repository.RecommendationRepository;
import com.casahost.backend.scenes.entity.Scene;
import com.casahost.backend.scenes.repository.SceneRepository;
import com.casahost.backend.schedules.entity.Schedule;
import com.casahost.backend.schedules.entity.ScheduleRecurrenceType;
import com.casahost.backend.schedules.repository.ScheduleRepository;
import com.casahost.backend.tenants.entity.MembershipStatus;
import com.casahost.backend.tenants.entity.Tenant;
import com.casahost.backend.tenants.entity.TenantMembership;
import com.casahost.backend.tenants.entity.TenantRole;
import com.casahost.backend.tenants.repository.TenantMembershipRepository;
import com.casahost.backend.tenants.repository.TenantRepository;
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
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import jakarta.servlet.http.Cookie;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * R14.2 server-side acceptance harness.
 *
 * This test deliberately uses the real challenge-bound Owner Web session and
 * the real property-scoped recommendation endpoints. It runs only against the
 * test profile database configured by BaseIntegrationTest; fixture records are
 * tagged by a unique tenant code and never target live data.
 */
class M10R142AuthenticatedOwnerAcceptanceIntegrationTest extends BaseIntegrationTest {
    private static final String TIMEZONE = "Europe/Paris";

    @Autowired MockMvc mockMvc;
    @Autowired ObjectMapper objectMapper;
    @Autowired PasswordEncoder passwordEncoder;
    @Autowired AuthService authService;
    @Autowired UserRepository userRepository;
    @Autowired TenantRepository tenantRepository;
    @Autowired TenantMembershipRepository tenantMembershipRepository;
    @Autowired PropertyRepository propertyRepository;
    @Autowired PropertyMembershipRepository propertyMembershipRepository;
    @Autowired OwnerPortalEntitlementRepository entitlementRepository;
    @Autowired TrustedDeviceRepository trustedDeviceRepository;
    @Autowired SceneRepository sceneRepository;
    @Autowired ScheduleRepository scheduleRepository;
    @Autowired RecommendationRepository recommendationRepository;
    @Autowired RecommendationFeedbackEventRepository feedbackRepository;

    private User owner;
    private Property propertyA;
    private Property propertyB;
    private Scene sceneA;
    private String bearer;
    private Cookie ownerSession;
    private Cookie csrfCookie;
    private Recommendation presentedRecommendation;
    private Recommendation acceptedRecommendation;
    private Recommendation dismissedRecommendation;
    private Recommendation expiredRecommendation;
    private Recommendation existingScheduleRecommendation;
    private Recommendation foreignRecommendation;

    @BeforeEach
    void provisionIsolatedFixture() throws Exception {
        String password = testPassword();
        String suffix = UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        String tenantId = "r142-tenant-" + suffix;
        String email = "r142-owner-" + suffix + "@casahost.test";

        owner = userRepository.save(User.builder()
                .firstName("R14")
                .lastName("Test Owner")
                .email(email)
                .password(passwordEncoder.encode(password))
                .role(Role.OWNER)
                .build());
        Tenant tenant = tenantRepository.save(Tenant.builder()
                .id(tenantId)
                .name("R14 Isolated Tenant " + suffix)
                .code("R142" + suffix)
                .build());
        tenantMembershipRepository.save(TenantMembership.builder()
                .userId(owner.getId())
                .tenantId(tenant.getId())
                .role(TenantRole.MEMBER)
                .status(MembershipStatus.ACTIVE)
                .build());
        entitlementRepository.save(com.casahost.backend.auth.entity.OwnerPortalEntitlement.builder()
                .userId(owner.getId())
                .tenantId(tenant.getId())
                .status(EntitlementStatus.ACTIVE)
                .invitationStatus("CONSUMED")
                .build());

        propertyA = propertyRepository.save(testProperty(tenant.getId(), "A", owner.getId(), TIMEZONE));
        propertyB = propertyRepository.save(testProperty(tenant.getId(), "B", owner.getId(), TIMEZONE));
        propertyMembershipRepository.save(PropertyMembership.builder()
                .userId(owner.getId())
                .propertyId(String.valueOf(propertyA.getId()))
                .role(PropertyRole.OWNER)
                .status(MembershipStatus.ACTIVE)
                .build());

        TrustedDevice device = trustedDeviceRepository.save(TrustedDevice.builder()
                .userId(owner.getId())
                .deviceName("R14 test browser approval device")
                .deviceType(DeviceType.PHONE)
                .credentialFingerprint("r142-" + suffix)
                .status(DeviceEnrollmentStatus.ACTIVE)
                .build());

        sceneA = sceneRepository.save(Scene.builder()
                .property(propertyA)
                .name("R14 Test Scene")
                .description("TEST_ONLY scene for schedule handoff")
                .active(true)
                .createdBy(owner.getId())
                .build());

        presentedRecommendation = recommendationRepository.save(testRecommendation(propertyA, "presented", RecommendationStatus.GENERATED, Instant.now().plusSeconds(3600)));
        acceptedRecommendation = recommendationRepository.save(testRecommendation(propertyA, "accepted", RecommendationStatus.GENERATED, Instant.now().plusSeconds(3600)));
        dismissedRecommendation = recommendationRepository.save(testRecommendation(propertyA, "dismissed", RecommendationStatus.GENERATED, Instant.now().plusSeconds(3600)));
        expiredRecommendation = recommendationRepository.save(testRecommendation(propertyA, "expired", RecommendationStatus.GENERATED, Instant.now().minusSeconds(60)));
        existingScheduleRecommendation = recommendationRepository.save(testRecommendation(propertyA, "existing-schedule", RecommendationStatus.GENERATED, Instant.now().plusSeconds(3600)));
        foreignRecommendation = recommendationRepository.save(testRecommendation(propertyB, "foreign", RecommendationStatus.GENERATED, Instant.now().plusSeconds(3600)));

        scheduleRepository.save(Schedule.builder()
                .property(propertyA)
                .scene(sceneA)
                .name("Existing R14 schedule")
                .enabled(true)
                .timezone(TIMEZONE)
                .recurrenceType(ScheduleRecurrenceType.DAILY)
                .localTime(LocalTime.of(19, 0))
                .startDate(LocalDate.now())
                .nextRunAt(Instant.now().plusSeconds(3600))
                .createdByUser(owner)
                .build());

        LoginRequest login = new LoginRequest();
        login.setEmail(owner.getEmail());
        login.setPassword(password);
        AuthResponse auth = authService.login(login);
        bearer = "Bearer " + auth.getToken();

        JsonNode challenge = objectMapper.readTree(mockMvc.perform(post("/api/auth/owner/challenges")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"mode\":\"TEMPORARY_CODE\"}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        String challengeId = challenge.get("challengeId").asText();
        String browserToken = challenge.get("browserToken").asText();
        String deviceId = String.valueOf(device.getId());

        mockMvc.perform(post("/api/auth/owner/challenges/" + challengeId + "/temporary-code/bind")
                        .header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"trustedDeviceId\":" + deviceId + "}"))
                .andExpect(status().isOk());
        JsonNode codeResponse = objectMapper.readTree(mockMvc.perform(post("/api/auth/owner/challenges/" + challengeId + "/temporary-code")
                        .header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"validitySeconds\":300}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        MvcResult verification = mockMvc.perform(post("/api/auth/owner/challenges/" + challengeId + "/temporary-code/verify")
                        .header("X-Casahost-Browser-Token", browserToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"code\":\"" + codeResponse.get("code").asText() + "\"}"))
                .andExpect(status().isOk()).andReturn();
        ownerSession = verification.getResponse().getCookie("casahost_owner_session");
        assertThat(ownerSession).isNotNull();
        assertThat(ownerSession.isHttpOnly()).isTrue();

        MvcResult csrf = mockMvc.perform(get("/api/auth/csrf").cookie(ownerSession))
                .andExpect(status().isNoContent()).andReturn();
        csrfCookie = csrf.getResponse().getCookie("XSRF-TOKEN");
        assertThat(csrfCookie).isNotNull();
    }

    @Test
    void authenticatedOwnerAcceptanceCoversSessionScopeFeedbackAndScheduleHandoff() throws Exception {
        mockMvc.perform(get("/api/auth/me").cookie(ownerSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.email").value(owner.getEmail()));
        mockMvc.perform(get("/api/owner/properties/" + propertyA.getId() + "/recommendations").cookie(ownerSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].sourceModelVersion").doesNotExist())
                .andExpect(jsonPath("$[0].titleKey").exists());
        mockMvc.perform(get("/api/owner/properties/" + propertyA.getId() + "/recommendations/"
                        + presentedRecommendation.getId()).cookie(ownerSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.sourceModelVersion").doesNotExist())
                .andExpect(jsonPath("$.recommendationType").value("SCHEDULE_OPPORTUNITY"));
        mockMvc.perform(get("/api/owner/properties/" + propertyB.getId() + "/recommendations").cookie(ownerSession))
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/api/owner/properties/" + propertyB.getId() + "/recommendations/"
                        + foreignRecommendation.getId()).cookie(ownerSession))
                .andExpect(status().isNotFound());
        String foreignBase = "/api/owner/properties/" + propertyB.getId() + "/recommendations/"
                + foreignRecommendation.getId();
        String foreignAcceptBody = objectMapper.writeValueAsString(new AcceptRecommendationRequest(
                sceneA.getId(), "Foreign property attempt", TIMEZONE, ScheduleRecurrenceType.DAILY,
                LocalTime.of(10, 15), LocalDate.now(), null, null));
        mockMvc.perform(post(foreignBase + "/accept").cookie(ownerSession, csrfCookie)
                        .header("X-XSRF-TOKEN", csrfCookie.getValue())
                        .contentType(MediaType.APPLICATION_JSON).content(foreignAcceptBody))
                .andExpect(status().isNotFound());
        mockMvc.perform(post(foreignBase + "/dismiss").cookie(ownerSession, csrfCookie)
                        .header("X-XSRF-TOKEN", csrfCookie.getValue())
                        .contentType(MediaType.APPLICATION_JSON))
                .andExpect(status().isNotFound());

        String presentedPath = "/api/owner/properties/" + propertyA.getId() + "/recommendations/" + presentedRecommendation.getId() + "/presented";
        mockMvc.perform(post(presentedPath).cookie(ownerSession, csrfCookie).header("X-XSRF-TOKEN", csrfCookie.getValue())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"presentationContextVersion\":\"r14.2-test\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.eventType").value("PRESENTED"));
        mockMvc.perform(post(presentedPath).cookie(ownerSession, csrfCookie).header("X-XSRF-TOKEN", csrfCookie.getValue())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"presentationContextVersion\":\"r14.2-test\"}"))
                .andExpect(status().isOk());
        assertThat(feedbackRepository.countByPropertyIdAndEventType(propertyA.getId(), RecommendationFeedbackEventType.PRESENTED)).isEqualTo(1);

        String acceptPath = "/api/owner/properties/" + propertyA.getId() + "/recommendations/" + acceptedRecommendation.getId() + "/accept";
        String acceptBody = objectMapper.writeValueAsString(new AcceptRecommendationRequest(
                sceneA.getId(), "R14 accepted schedule", TIMEZONE, ScheduleRecurrenceType.DAILY,
                LocalTime.of(10, 15), LocalDate.now(), null, null));
        MvcResult accepted = mockMvc.perform(post(acceptPath).cookie(ownerSession, csrfCookie).header("X-XSRF-TOKEN", csrfCookie.getValue())
                        .contentType(MediaType.APPLICATION_JSON).content(acceptBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ACCEPTED"))
                .andReturn();
        long scheduleId = objectMapper.readTree(accepted.getResponse().getContentAsString()).get("scheduleId").asLong();
        mockMvc.perform(post(acceptPath).cookie(ownerSession, csrfCookie).header("X-XSRF-TOKEN", csrfCookie.getValue())
                        .contentType(MediaType.APPLICATION_JSON).content(acceptBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.scheduleId").value(scheduleId));
        assertThat(scheduleRepository.findById(scheduleId)).isPresent();
        assertThat(feedbackRepository.countByPropertyIdAndEventType(propertyA.getId(), RecommendationFeedbackEventType.ACCEPTED)).isEqualTo(1);

        String dismissPath = "/api/owner/properties/" + propertyA.getId() + "/recommendations/" + dismissedRecommendation.getId() + "/dismiss";
        mockMvc.perform(post(dismissPath).cookie(ownerSession, csrfCookie).header("X-XSRF-TOKEN", csrfCookie.getValue())
                        .contentType(MediaType.APPLICATION_JSON))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("DISMISSED"));
        assertThat(feedbackRepository.countByPropertyIdAndEventType(propertyA.getId(), RecommendationFeedbackEventType.DISMISSED)).isEqualTo(1);
        assertThat(feedbackRepository.countByPropertyIdAndEventType(propertyA.getId(), RecommendationFeedbackEventType.IGNORED)).isZero();

        String expiredPath = "/api/owner/properties/" + propertyA.getId() + "/recommendations/" + expiredRecommendation.getId() + "/accept";
        mockMvc.perform(post(expiredPath).cookie(ownerSession, csrfCookie).header("X-XSRF-TOKEN", csrfCookie.getValue())
                        .contentType(MediaType.APPLICATION_JSON).content(acceptBody))
                .andExpect(status().isConflict());
        assertThat(feedbackRepository.countByPropertyIdAndEventType(propertyA.getId(), RecommendationFeedbackEventType.EXPIRED)).isEqualTo(1);
        assertThat(feedbackRepository.countByPropertyIdAndEventType(propertyA.getId(), RecommendationFeedbackEventType.DISMISSED)).isEqualTo(1);
    }

    @Test
    void csrfAndExistingScheduleSuppressionFailClosed() throws Exception {
        String acceptPath = "/api/owner/properties/" + propertyA.getId() + "/recommendations/" + existingScheduleRecommendation.getId() + "/accept";
        String body = objectMapper.writeValueAsString(new AcceptRecommendationRequest(
                sceneA.getId(), "Duplicate schedule", TIMEZONE, ScheduleRecurrenceType.DAILY,
                LocalTime.of(19, 0), LocalDate.now(), null, null));

        mockMvc.perform(post(acceptPath).cookie(ownerSession)
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isForbidden());
        mockMvc.perform(post(acceptPath).cookie(ownerSession, csrfCookie).header("X-XSRF-TOKEN", csrfCookie.getValue())
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isConflict());
        assertThat(recommendationRepository.findById(existingScheduleRecommendation.getId()).orElseThrow().getStatus())
                .isEqualTo(RecommendationStatus.GENERATED);
        assertThat(feedbackRepository.findByRecommendationIdAndEventType(existingScheduleRecommendation.getId(), RecommendationFeedbackEventType.ACCEPTED))
                .isEmpty();
    }

    @Test
    void ownerRealtimeStreamRequiresTheAuthenticatedOwnerSession() throws Exception {
        mockMvc.perform(get("/api/owner/realtime/stream").cookie(ownerSession))
                .andExpect(status().isOk())
                .andExpect(request().asyncStarted());
        mockMvc.perform(get("/api/owner/realtime/stream"))
                .andExpect(status().isUnauthorized());
    }

    private Property testProperty(String tenantId, String label, Long ownerId, String timezone) {
        return Property.builder()
                .tenantId(tenantId)
                .name("R14 TEST Property " + label)
                .type(PropertyType.VILLA)
                .address("TEST_ONLY")
                .city("Casablanca")
                .country("MA")
                .status(PropertyStatus.ACTIVE)
                .ownerId(ownerId)
                .timezone(timezone)
                .build();
    }

    private String testPassword() {
        String password = System.getenv("CASAHOST_R142_TEST_PASSWORD");
        if (password == null || password.isBlank()) {
            throw new IllegalStateException("CASAHOST_R142_TEST_PASSWORD must be provided by the isolated test environment");
        }
        return password;
    }

    private Recommendation testRecommendation(Property property, String key, RecommendationStatus status, Instant expiresAt) {
        return Recommendation.builder()
                .property(property)
                .recommendationKey("r142-" + key + "-" + UUID.randomUUID())
                .recommendationType(RecommendationType.SCHEDULE_OPPORTUNITY)
                .sourceType("TEST_ONLY")
                .sourceModelFamily("TEST_ONLY")
                .sourceModelVersion("TEST_ONLY")
                .sourceFeatureVersion("TEST_ONLY")
                .sourceDecisionPolicyVersion("TEST_ONLY")
                .capability("POWER")
                .normalizedAction("ON")
                .normalizedValue("ON")
                .suggestedLocalTime(key.equals("existing-schedule") ? "19:00" : "10:15")
                .titleKey("recommendation.schedule_opportunity")
                .structuredExplanation("{\"observed_on_n_days\":\"3\",\"usually_around_local_time\":\"10:15\"}")
                .status(status)
                .generatedAt(Instant.now())
                .expiresAt(expiresAt)
                .build();
    }
}
