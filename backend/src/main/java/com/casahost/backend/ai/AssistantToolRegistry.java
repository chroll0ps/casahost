package com.casahost.backend.ai;

import org.springframework.stereotype.Component;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

/** Explicit allowlist.  There is intentionally no generic URL/SQL/command tool. */
@Component
public class AssistantToolRegistry {
    public static final String API_VERSION = "r15.8";
    public static final String AUTHORIZATION_POLICY_VERSION = "assistant_authorization_policy_v1";
    private static final Set<AssistantPrincipalType> OWNER_LIKE = Set.of(AssistantPrincipalType.OWNER, AssistantPrincipalType.VIP_OWNER);
    private static final Map<String, AssistantToolMetadata> METADATA;
    static {
        Map<String, AssistantToolMetadata> values = new LinkedHashMap<>();
        read(values, "get_property_summary", AssistantCapability.READ_PROPERTY, "PROPERTY");
        read(values, "list_rooms", AssistantCapability.READ_ROOM_DEVICE, "ROOM");
        read(values, "list_devices", AssistantCapability.READ_ROOM_DEVICE, "DEVICE");
        read(values, "get_device_state", AssistantCapability.READ_DEVICE_STATE, "DEVICE");
        read(values, "list_schedules", AssistantCapability.READ_SCHEDULE, "SCHEDULE");
        read(values, "get_next_schedule", AssistantCapability.READ_NEXT_SCHEDULE, "SCHEDULE");
        read(values, "list_scenes", AssistantCapability.READ_SCENE, "SCENE");
        read(values, "get_scene_detail", AssistantCapability.READ_SCENE_DETAIL, "SCENE");
        read(values, "list_automations", AssistantCapability.READ_AUTOMATION, "AUTOMATION");
        read(values, "get_automation_detail", AssistantCapability.READ_AUTOMATION, "AUTOMATION");
        read(values, "list_recommendations", AssistantCapability.READ_RECOMMENDATION, "RECOMMENDATION");
        read(values, "get_recommendation_explanation", AssistantCapability.READ_RECOMMENDATION_EXPLANATION, "RECOMMENDATION");
        write(values, "execute_device_action", AssistantCapability.DEVICE_ACTION, "DEVICE", "DEVICE_ACTION");
        write(values, "create_schedule_from_proposal", AssistantCapability.CREATE_SCHEDULE, "SCHEDULE", "RESOURCE_CREATION");
        write(values, "update_schedule_from_proposal", AssistantCapability.UPDATE_SCHEDULE, "SCHEDULE", "PERSISTENT_MUTATION");
        write(values, "create_scene_from_proposal", AssistantCapability.CREATE_SCENE, "SCENE", "RESOURCE_CREATION");
        write(values, "run_existing_scene", AssistantCapability.RUN_SCENE, "SCENE", "SCENE_EXECUTION");
        write(values, "create_automation_from_proposal", AssistantCapability.CREATE_AUTOMATION, "AUTOMATION", "PERSISTENT_MUTATION");
        write(values, "update_automation_from_proposal", AssistantCapability.UPDATE_AUTOMATION, "AUTOMATION", "PERSISTENT_MUTATION");
        write(values, "enable_automation_from_proposal", AssistantCapability.ENABLE_AUTOMATION, "AUTOMATION", "PERSISTENT_MUTATION");
        write(values, "disable_automation_from_proposal", AssistantCapability.DISABLE_AUTOMATION, "AUTOMATION", "PERSISTENT_MUTATION");
        write(values, "delete_automation_from_proposal", AssistantCapability.DELETE_AUTOMATION, "AUTOMATION", "PERSISTENT_MUTATION");
        METADATA = Map.copyOf(values);
    }

    private static void read(Map<String, AssistantToolMetadata> target, String name, AssistantCapability capability, String resourceType) {
        target.put(name, new AssistantToolMetadata(name, true, capability, "READ_ONLY", false, OWNER_LIKE, resourceType));
    }

    private static void write(Map<String, AssistantToolMetadata> target, String name, AssistantCapability capability, String resourceType, String risk) {
        target.put(name, new AssistantToolMetadata(name, false, capability, risk, true, OWNER_LIKE, resourceType));
    }

    public boolean contains(String name) { return name != null && METADATA.containsKey(name); }
    public Set<String> names() { return METADATA.keySet(); }
    public AssistantToolMetadata metadata(String name) { return METADATA.get(name); }
    public Map<String, AssistantToolMetadata> metadataView() { return METADATA; }
    public void require(String name) {
        if (!contains(name)) throw new com.casahost.backend.common.exception.CustomException(
                "Unknown assistant tool", org.springframework.http.HttpStatus.BAD_REQUEST, "UNKNOWN_ASSISTANT_TOOL");
    }
}
