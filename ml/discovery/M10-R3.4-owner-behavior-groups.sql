-- M10-R3.4 human provenance review groups (READ ONLY)
--
-- This query produces the bounded four-group review view.  It never changes
-- DeviceCommand provenance and it intentionally omits Owner identity fields.
-- The ML-side manifest is the only place an attestation may be recorded.
WITH rows AS (
    SELECT c.id AS command_id,
           c.controllable_device_id AS device_id,
           c.controller_node_id,
           d.property_id,
           d.room_id,
           d.display_name AS device_name,
           d.device_type,
           c.capability_code,
           c.requested_at,
           c.status,
           c.requested_by_user_id,
           c.scene_execution_id,
           c.request_id,
           c.data_environment,
           c.physical_source,
           h.timezone AS property_timezone,
           cn.controller_type,
           cn.physical_source AS controller_physical_source,
           se.origin_schedule_run_id,
           se.origin_rule_execution_id,
           se.origin_type,
           LAG(c.requested_at) OVER (
               PARTITION BY d.property_id, c.controllable_device_id,
                            c.controller_node_id, c.capability_code
               ORDER BY c.requested_at, c.id
           ) AS previous_requested_at
    FROM device_commands c
    JOIN controllable_devices d ON d.id = c.controllable_device_id
    JOIN housings h ON h.id = d.property_id
    LEFT JOIN controller_nodes cn ON cn.id = c.controller_node_id
    LEFT JOIN scene_executions se ON se.id = c.scene_execution_id
)
SELECT property_id,
       room_id,
       device_id,
       controller_node_id,
       device_name,
       device_type,
       capability_code,
       controller_type,
       controller_physical_source,
       property_timezone,
       MIN(requested_at) AS first_requested_at_utc,
       MAX(requested_at) AS last_requested_at_utc,
       COUNT(*) AS total_commands,
       COUNT(*) FILTER (WHERE scene_execution_id IS NULL
                          AND requested_by_user_id IS NOT NULL
                          AND status = 'SUCCESS') AS successful_direct_manual_commands,
       COUNT(*) FILTER (WHERE scene_execution_id IS NULL
                          AND requested_by_user_id IS NOT NULL
                          AND status <> 'SUCCESS') AS failed_direct_manual_commands,
       COUNT(*) FILTER (WHERE scene_execution_id IS NOT NULL) AS scene_generated_count,
       COUNT(*) FILTER (WHERE origin_schedule_run_id IS NOT NULL) AS schedule_generated_count,
       COUNT(*) FILTER (WHERE origin_rule_execution_id IS NOT NULL
                          OR origin_type = 'RULE') AS automation_generated_count,
       COUNT(*) FILTER (WHERE previous_requested_at IS NOT NULL
                          AND requested_at - previous_requested_at <= INTERVAL '1 second')
           AS burst_rows,
       COUNT(DISTINCT (requested_at AT TIME ZONE property_timezone)::date)
           FILTER (WHERE property_timezone IS NOT NULL AND btrim(property_timezone) <> '')
           AS distinct_local_dates,
       ARRAY_AGG(DISTINCT EXTRACT(HOUR FROM requested_at AT TIME ZONE property_timezone)::integer)
           FILTER (WHERE property_timezone IS NOT NULL AND btrim(property_timezone) <> ''
                     AND scene_execution_id IS NULL AND requested_by_user_id IS NOT NULL
                     AND status = 'SUCCESS') AS manual_local_hours
FROM rows
GROUP BY property_id, room_id, device_id, controller_node_id, device_name,
         device_type, capability_code, controller_type, controller_physical_source,
         property_timezone
ORDER BY successful_direct_manual_commands DESC, property_id, device_id,
         controller_node_id, capability_code
LIMIT 4;
