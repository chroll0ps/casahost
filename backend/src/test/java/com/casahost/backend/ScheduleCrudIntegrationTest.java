package com.casahost.backend;

import com.casahost.backend.auth.entity.EntitlementStatus;
import com.casahost.backend.auth.entity.OwnerPortalEntitlement;
import com.casahost.backend.auth.repository.OwnerPortalEntitlementRepository;
import com.casahost.backend.devices.service.MqttService;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.entity.PropertyMembership;
import com.casahost.backend.properties.entity.PropertyRole;
import com.casahost.backend.properties.entity.PropertyStatus;
import com.casahost.backend.properties.entity.PropertyType;
import com.casahost.backend.properties.repository.PropertyMembershipRepository;
import com.casahost.backend.properties.repository.PropertyRepository;
import com.casahost.backend.scenes.entity.Scene;
import com.casahost.backend.scenes.repository.SceneRepository;
import com.casahost.backend.schedules.entity.Schedule;
import com.casahost.backend.schedules.entity.ScheduleRecurrenceType;
import com.casahost.backend.schedules.repository.ScheduleRepository;
import com.casahost.backend.tenants.entity.MembershipStatus;
import com.casahost.backend.tenants.entity.Tenant;
import com.casahost.backend.tenants.entity.TenantMembership;
import com.casahost.backend.tenants.entity.TenantRole;
import com.casahost.backend.tenants.entity.TenantStatus;
import com.casahost.backend.tenants.entity.TenantTier;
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
import org.springframework.boot.test.mock.mockito.SpyBean;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.Map;
import java.util.LinkedHashMap;

import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.notNullValue;
import static org.hamcrest.Matchers.nullValue;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@Transactional
class ScheduleCrudIntegrationTest extends BaseIntegrationTest {

    @Autowired MockMvc mockMvc;
    @Autowired ObjectMapper objectMapper;
    @Autowired UserRepository userRepository;
    @Autowired TenantRepository tenantRepository;
    @Autowired TenantMembershipRepository tenantMembershipRepository;
    @Autowired OwnerPortalEntitlementRepository entitlementRepository;
    @Autowired PropertyRepository propertyRepository;
    @Autowired PropertyMembershipRepository propertyMembershipRepository;
    @Autowired SceneRepository sceneRepository;
    @Autowired ScheduleRepository scheduleRepository;
    @Autowired JdbcTemplate jdbcTemplate;
    @SpyBean MqttService mqttService;

    private User owner;
    private User family;
    private User delegatedOwner;
    private Property property;
    private Scene scene;

    @BeforeEach
    void setUp() {
        owner = userRepository.save(User.builder().email("schedule-owner@test").firstName("Schedule")
                .lastName("Owner").password("encoded").role(Role.OWNER).build());
        family = userRepository.save(User.builder().email("schedule-family@test").firstName("Schedule")
                .lastName("Family").password("encoded").role(Role.OWNER).build());
        delegatedOwner = userRepository.save(User.builder().email("schedule-owner-role@test").firstName("Schedule")
                .lastName("Owner Role").password("encoded").role(Role.OWNER).build());
        Tenant tenant = tenantRepository.save(Tenant.builder().id("schedule-tenant").name("Schedule Tenant")
                .code("SCHEDULE").status(TenantStatus.ACTIVE).tier(TenantTier.ENTERPRISE).build());
        tenantMembershipRepository.save(TenantMembership.builder().userId(owner.getId()).tenantId(tenant.getId())
                .role(TenantRole.MEMBER).status(MembershipStatus.ACTIVE).build());
        tenantMembershipRepository.save(TenantMembership.builder().userId(family.getId()).tenantId(tenant.getId())
                .role(TenantRole.MEMBER).status(MembershipStatus.ACTIVE).build());
        tenantMembershipRepository.save(TenantMembership.builder().userId(delegatedOwner.getId()).tenantId(tenant.getId())
                .role(TenantRole.MEMBER).status(MembershipStatus.ACTIVE).build());
        entitlementRepository.save(OwnerPortalEntitlement.builder().userId(owner.getId()).tenantId(tenant.getId())
                .status(EntitlementStatus.ACTIVE).invitationStatus("CONSUMED").build());
        entitlementRepository.save(OwnerPortalEntitlement.builder().userId(family.getId()).tenantId(tenant.getId())
                .status(EntitlementStatus.ACTIVE).invitationStatus("CONSUMED").build());
        entitlementRepository.save(OwnerPortalEntitlement.builder().userId(delegatedOwner.getId()).tenantId(tenant.getId())
                .status(EntitlementStatus.ACTIVE).invitationStatus("CONSUMED").build());
        property = propertyRepository.save(Property.builder().tenantId(tenant.getId()).name("Schedule Villa")
                .address("1 Main Street").city("Casablanca").country("Morocco").ownerId(owner.getId())
                .status(PropertyStatus.ACTIVE).type(PropertyType.VILLA).build());
        propertyMembershipRepository.save(PropertyMembership.builder().userId(owner.getId())
                .propertyId(String.valueOf(property.getId())).role(PropertyRole.OWNER_PRIMARY)
                .status(MembershipStatus.ACTIVE).build());
        propertyMembershipRepository.save(PropertyMembership.builder().userId(family.getId())
                .propertyId(String.valueOf(property.getId())).role(PropertyRole.OWNER_FAMILY)
                .status(MembershipStatus.ACTIVE).build());
        propertyMembershipRepository.save(PropertyMembership.builder().userId(delegatedOwner.getId())
                .propertyId(String.valueOf(property.getId())).role(PropertyRole.OWNER)
                .status(MembershipStatus.ACTIVE).build());
        scene = sceneRepository.saveAndFlush(Scene.builder().property(property).name("Good Morning")
                .iconKey("sun").createdBy(owner.getId()).active(true).build());
        clearInvocations(mqttService);
    }

    @Test
    @WithMockUser(username = "schedule-owner@test", roles = "OWNER")
    void ownerPrimaryCanCrudWithoutExecutionOrMqttSideEffects() throws Exception {
        long executionsBefore = jdbcTemplate.queryForObject("select count(*) from scene_executions", Long.class);
        long commandsBefore = jdbcTemplate.queryForObject("select count(*) from device_commands", Long.class);
        long runsBefore = jdbcTemplate.queryForObject("select count(*) from schedule_runs", Long.class);

        String createdBody = mockMvc.perform(post("/api/owner/schedules").contentType(MediaType.APPLICATION_JSON)
                        .content(createPayload("Daily welcome", true, "UTC", "DAILY", "07:00:00", "2026-09-01", null, "[]")))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.propertyId", is(property.getId().intValue())))
                .andExpect(jsonPath("$.sceneId", is(scene.getId().intValue())))
                .andExpect(jsonPath("$.nextRunAt", notNullValue()))
                .andReturn().getResponse().getContentAsString();
        JsonNode created = objectMapper.readTree(createdBody);
        long scheduleId = created.get("id").asLong();
        long version = created.get("version").asLong();

        mockMvc.perform(get("/api/owner/schedules"))
                .andExpect(status().isOk()).andExpect(jsonPath("$", hasSize(1)));
        mockMvc.perform(get("/api/owner/schedules").param("propertyId", property.getId().toString())
                        .param("enabled", "true"))
                .andExpect(status().isOk()).andExpect(jsonPath("$", hasSize(1)));
        mockMvc.perform(get("/api/owner/schedules/" + scheduleId))
                .andExpect(status().isOk()).andExpect(jsonPath("$.name", is("Daily welcome")));

        String updatePayload = createPayload("Daily welcome updated", true, "Africa/Casablanca", "WEEKDAYS",
                "08:30:00", "2026-09-01", null, "[]").replace("\"enabled\":true", "\"enabled\":true,\"version\":" + version);
        String updatedBody = mockMvc.perform(put("/api/owner/schedules/" + scheduleId)
                        .contentType(MediaType.APPLICATION_JSON).content(updatePayload))
                .andExpect(status().isOk()).andExpect(jsonPath("$.name", is("Daily welcome updated")))
                .andReturn().getResponse().getContentAsString();
        long updatedVersion = objectMapper.readTree(updatedBody).get("version").asLong();

        String disabledBody = createPayload("Daily welcome updated", false, "Africa/Casablanca", "WEEKDAYS",
                "08:30:00", "2026-09-01", null, "[]").replace("\"enabled\":false", "\"enabled\":false,\"version\":" + updatedVersion);
        String afterDisable = mockMvc.perform(put("/api/owner/schedules/" + scheduleId)
                        .contentType(MediaType.APPLICATION_JSON).content(disabledBody))
                .andExpect(status().isOk()).andExpect(jsonPath("$.enabled", is(false)))
                .andExpect(jsonPath("$.nextRunAt", nullValue()))
                .andReturn().getResponse().getContentAsString();
        long disabledVersion = objectMapper.readTree(afterDisable).get("version").asLong();

        String reenablePayload = createPayload("Daily welcome updated", true, "Africa/Casablanca", "WEEKDAYS",
                "08:30:00", "2026-09-01", null, "[]").replace("\"enabled\":true", "\"enabled\":true,\"version\":" + disabledVersion);
        mockMvc.perform(put("/api/owner/schedules/" + scheduleId).contentType(MediaType.APPLICATION_JSON)
                        .content(reenablePayload))
                .andExpect(status().isOk()).andExpect(jsonPath("$.enabled", is(true)))
                .andExpect(jsonPath("$.nextRunAt", notNullValue()));

        mockMvc.perform(delete("/api/owner/schedules/" + scheduleId)).andExpect(status().isNoContent());
        mockMvc.perform(get("/api/owner/schedules/" + scheduleId)).andExpect(status().isNotFound());

        assertCount("scene_executions", executionsBefore);
        assertCount("device_commands", commandsBefore);
        assertCount("schedule_runs", runsBefore);
        verify(mqttService, never()).publishMessage(anyString(), anyString());
        verify(mqttService, never()).publishRetainedMessage(anyString(), anyString());
    }

    @Test
    @WithMockUser(username = "schedule-family@test", roles = "OWNER")
    void familyCanViewButCannotManageSchedules() throws Exception {
        Schedule schedule = saveSchedule(property, scene, owner);
        mockMvc.perform(get("/api/owner/schedules")).andExpect(status().isOk()).andExpect(jsonPath("$", hasSize(1)));
        mockMvc.perform(get("/api/owner/schedules/" + schedule.getId())).andExpect(status().isOk());

        mockMvc.perform(post("/api/owner/schedules").contentType(MediaType.APPLICATION_JSON)
                        .content(createPayload("Forbidden", true, "UTC", "DAILY", "07:00:00", "2026-09-01", null, "[]")))
                .andExpect(status().isForbidden()).andExpect(jsonPath("$.code", is("SCHEDULE_MANAGEMENT_FORBIDDEN")));
        String update = createPayload("Forbidden", true, "UTC", "DAILY", "07:00:00", "2026-09-01", null, "[]")
                .replace("\"enabled\":true", "\"enabled\":true,\"version\":" + schedule.getVersion());
        mockMvc.perform(put("/api/owner/schedules/" + schedule.getId()).contentType(MediaType.APPLICATION_JSON).content(update))
                .andExpect(status().isForbidden());
        mockMvc.perform(delete("/api/owner/schedules/" + schedule.getId())).andExpect(status().isForbidden());
    }

    @Test
    @WithMockUser(username = "schedule-owner-role@test", roles = "OWNER")
    void ownerRoleCanViewButCannotManageSchedules() throws Exception {
        Schedule schedule = saveSchedule(property, scene, owner);
        mockMvc.perform(get("/api/owner/schedules")).andExpect(status().isOk()).andExpect(jsonPath("$", hasSize(1)));

        mockMvc.perform(post("/api/owner/schedules").contentType(MediaType.APPLICATION_JSON)
                        .content(createPayload("Forbidden", true, "UTC", "DAILY", "07:00:00", "2026-09-01", null, "[]")))
                .andExpect(status().isForbidden()).andExpect(jsonPath("$.code", is("SCHEDULE_MANAGEMENT_FORBIDDEN")));
        String update = createPayload("Forbidden", true, "UTC", "DAILY", "07:00:00", "2026-09-01", null, "[]")
                .replace("\"enabled\":true", "\"enabled\":true,\"version\":" + schedule.getVersion());
        mockMvc.perform(put("/api/owner/schedules/" + schedule.getId()).contentType(MediaType.APPLICATION_JSON).content(update))
                .andExpect(status().isForbidden());
        mockMvc.perform(delete("/api/owner/schedules/" + schedule.getId())).andExpect(status().isForbidden());
    }

    @Test
    @WithMockUser(username = "schedule-owner@test", roles = "OWNER")
    void crossPropertyScheduleAndSceneAreHidden() throws Exception {
        Tenant foreignTenant = tenantRepository.save(Tenant.builder().id("schedule-foreign-tenant")
                .name("Foreign").code("FOREIGN").status(TenantStatus.ACTIVE).tier(TenantTier.ENTERPRISE).build());
        Property foreignProperty = propertyRepository.save(Property.builder().tenantId(foreignTenant.getId())
                .name("Foreign Villa").address("2 Main Street").city("Rabat").country("Morocco")
                .ownerId(owner.getId()).status(PropertyStatus.ACTIVE).type(PropertyType.VILLA).build());
        Scene foreignScene = sceneRepository.saveAndFlush(Scene.builder().property(foreignProperty).name("Hidden")
                .createdBy(owner.getId()).active(true).build());
        Schedule foreignSchedule = saveSchedule(foreignProperty, foreignScene, owner);

        mockMvc.perform(get("/api/owner/schedules")).andExpect(status().isOk()).andExpect(jsonPath("$", hasSize(0)));
        mockMvc.perform(get("/api/owner/schedules/" + foreignSchedule.getId())).andExpect(status().isNotFound());
        mockMvc.perform(post("/api/owner/schedules").contentType(MediaType.APPLICATION_JSON)
                        .content(createPayload("Cross property", true, "UTC", "DAILY", "07:00:00", "2026-09-01", null,
                                "[]").replace("\"sceneId\":" + scene.getId(), "\"sceneId\":" + foreignScene.getId())))
                .andExpect(status().isNotFound()).andExpect(jsonPath("$.code", is("SCENE_NOT_FOUND")));
    }

    @Test
    @WithMockUser(username = "schedule-owner@test", roles = "OWNER")
    void inactiveArchivedAndMissingScenesAreRejected() throws Exception {
        Scene inactive = sceneRepository.saveAndFlush(Scene.builder().property(property).name("Inactive")
                .createdBy(owner.getId()).active(false).build());
        Scene archived = sceneRepository.saveAndFlush(Scene.builder().property(property).name("Archived")
                .createdBy(owner.getId()).active(true).deletedAt(Instant.now()).build());

        assertSceneRejected(inactive.getId());
        assertSceneRejected(archived.getId());
        assertSceneRejected(999_999L);
    }

    private void assertSceneRejected(long sceneId) throws Exception {
        String payload = createPayload("Invalid scene", true, "UTC", "DAILY", "07:00:00", "2026-09-01", null, "[]")
                .replace("\"sceneId\":" + scene.getId(), "\"sceneId\":" + sceneId);
        mockMvc.perform(post("/api/owner/schedules").contentType(MediaType.APPLICATION_JSON).content(payload))
                .andExpect(status().isNotFound()).andExpect(jsonPath("$.code", is("SCENE_NOT_FOUND")));
    }

    @Test
    @WithMockUser(username = "schedule-owner@test", roles = "OWNER")
    void invalidTimezoneAndStaleVersionAreControlled() throws Exception {
        mockMvc.perform(post("/api/owner/schedules").contentType(MediaType.APPLICATION_JSON)
                        .content(createPayload("Bad timezone", true, "Mars/OlympusMons", "DAILY", "07:00:00", "2026-09-01", null, "[]")))
                .andExpect(status().isUnprocessableEntity()).andExpect(jsonPath("$.code", is("INVALID_SCHEDULE_TIMEZONE")));

        String createdBody = mockMvc.perform(post("/api/owner/schedules").contentType(MediaType.APPLICATION_JSON)
                        .content(createPayload("Versioned", true, "UTC", "DAILY", "07:00:00", "2026-09-01", null, "[]")))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        long id = objectMapper.readTree(createdBody).get("id").asLong();
        String stale = createPayload("Stale", true, "UTC", "DAILY", "08:00:00", "2026-09-01", null, "[]")
                .replace("\"enabled\":true", "\"enabled\":true,\"version\":999");
        mockMvc.perform(put("/api/owner/schedules/" + id).contentType(MediaType.APPLICATION_JSON).content(stale))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code", is("SCHEDULE_VERSION_CONFLICT")));
    }

    @Test
    @WithMockUser(username = "schedule-owner@test", roles = "OWNER")
    void ownerCanDisableAnAlreadyPassedOneTimeSchedule() throws Exception {
        LocalDate yesterday = LocalDate.now().minusDays(1);
        Schedule past = scheduleRepository.saveAndFlush(Schedule.builder()
                .property(property)
                .scene(scene)
                .name("Past one-time schedule")
                .enabled(true)
                .timezone("UTC")
                .recurrenceType(ScheduleRecurrenceType.ONCE)
                .localTime(LocalTime.NOON)
                .startDate(yesterday)
                .nextRunAt(Instant.now().minusSeconds(3600))
                .createdByUser(owner)
                .build());

        String payload = createPayload("Past one-time schedule", false, "UTC", "ONCE",
                "12:00:00", yesterday.toString(), null, "[]")
                .replace("\"enabled\":false", "\"enabled\":false,\"version\":" + past.getVersion());

        mockMvc.perform(put("/api/owner/schedules/" + past.getId())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(payload))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.enabled", is(false)))
                .andExpect(jsonPath("$.nextRunAt", nullValue()));
    }

    @Test
    @WithMockUser(username = "schedule-owner@test", roles = "OWNER")
    void schedulePropertyIsImmutableForOwnerPrimaryWithAccessToTwoProperties() throws Exception {
        Property secondProperty = propertyRepository.save(Property.builder().tenantId(property.getTenantId())
                .name("Second Schedule Villa").address("2 Main Street").city("Casablanca").country("Morocco")
                .ownerId(owner.getId()).status(PropertyStatus.ACTIVE).type(PropertyType.VILLA).build());
        propertyMembershipRepository.save(PropertyMembership.builder().userId(owner.getId())
                .propertyId(String.valueOf(secondProperty.getId())).role(PropertyRole.OWNER_PRIMARY)
                .status(MembershipStatus.ACTIVE).build());
        Scene secondScene = sceneRepository.saveAndFlush(Scene.builder().property(secondProperty)
                .name("Second Property Scene").createdBy(owner.getId()).active(true).build());

        String createdBody = mockMvc.perform(post("/api/owner/schedules").contentType(MediaType.APPLICATION_JSON)
                        .content(createPayload("Immutable property schedule", true, "UTC", "DAILY", "07:00:00",
                                "2026-09-01", null, "[]")))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        JsonNode created = objectMapper.readTree(createdBody);
        long scheduleId = created.get("id").asLong();
        long version = created.get("version").asLong();

        Map<String, Object> crossPropertyUpdatePayload = new LinkedHashMap<>();
        crossPropertyUpdatePayload.put("propertyId", secondProperty.getId());
        crossPropertyUpdatePayload.put("sceneId", secondScene.getId());
        crossPropertyUpdatePayload.put("name", "Should not move");
        crossPropertyUpdatePayload.put("description", "");
        crossPropertyUpdatePayload.put("iconKey", "sun");
        crossPropertyUpdatePayload.put("enabled", true);
        crossPropertyUpdatePayload.put("timezone", "UTC");
        crossPropertyUpdatePayload.put("recurrenceType", "DAILY");
        crossPropertyUpdatePayload.put("localTime", "07:00:00");
        crossPropertyUpdatePayload.put("startDate", "2026-09-01");
        crossPropertyUpdatePayload.put("daysOfWeek", java.util.List.of());
        crossPropertyUpdatePayload.put("version", version);
        String crossPropertyUpdate = objectMapper.writeValueAsString(crossPropertyUpdatePayload);

        mockMvc.perform(put("/api/owner/schedules/" + scheduleId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(crossPropertyUpdate))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code", is("SCHEDULE_PROPERTY_IMMUTABLE")));

        mockMvc.perform(get("/api/owner/schedules/" + scheduleId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.propertyId", is(property.getId().intValue())))
                .andExpect(jsonPath("$.sceneId", is(scene.getId().intValue())))
                .andExpect(jsonPath("$.name", is("Immutable property schedule")));
    }

    @Test
    @WithMockUser(username = "schedule-owner@test", roles = {"OWNER"})
    void ownerCanSkipUpcomingOccurrence() throws Exception {
        Schedule schedule = saveSchedule(property, scene, owner);
        Instant originalNextRunAt = schedule.getNextRunAt();

        mockMvc.perform(post("/api/owner/schedules/{id}/skip", schedule.getId()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id", is(schedule.getId().intValue())))
                .andExpect(jsonPath("$.nextRunAt", notNullValue()));

        Schedule reloaded = scheduleRepository.findById(schedule.getId()).orElseThrow();
        org.junit.jupiter.api.Assertions.assertTrue(reloaded.getNextRunAt().isAfter(originalNextRunAt));
    }

    private String createPayload(String name, boolean enabled, String timezone, String recurrence,
                                 String localTime, String startDate, String endDate, String days) throws Exception {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("propertyId", property.getId());
        payload.put("sceneId", scene.getId());
        payload.put("name", name);
        payload.put("description", "A schedule");
        payload.put("iconKey", "sun");
        payload.put("enabled", enabled);
        payload.put("timezone", timezone);
        payload.put("recurrenceType", recurrence);
        payload.put("localTime", localTime);
        payload.put("startDate", startDate);
        payload.put("daysOfWeek", objectMapper.readTree(days));
        if (endDate != null) payload.put("endDate", endDate);
        return objectMapper.writeValueAsString(payload);
    }

    private Schedule saveSchedule(Property scheduleProperty, Scene scheduleScene, User actor) {
        return scheduleRepository.saveAndFlush(Schedule.builder().property(scheduleProperty).scene(scheduleScene)
                .name("Existing schedule").enabled(true).timezone(ZoneId.of("UTC").getId())
                .recurrenceType(ScheduleRecurrenceType.DAILY).localTime(LocalTime.NOON)
                .startDate(LocalDate.of(2026, 9, 1)).nextRunAt(Instant.parse("2026-09-01T12:00:00Z"))
                .createdByUser(actor).build());
    }

    private void assertCount(String table, long expected) {
        long actual = jdbcTemplate.queryForObject("select count(*) from " + table, Long.class);
        org.junit.jupiter.api.Assertions.assertEquals(expected, actual, table);
    }
}
