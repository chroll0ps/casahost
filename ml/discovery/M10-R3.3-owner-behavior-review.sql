-- M10-R3.3 owner-behavior evidence review (READ ONLY)
-- This query produces review groups; it does not approve or rewrite rows.
WITH command_evidence AS (
    SELECT c.id,
           c.controllable_device_id AS device_id,
           d.controller_node_id,
           d.property_id,
           d.device_type,
           c.capability_code,
           c.requested_by_user_id,
           u.role AS requester_role,
           c.requested_at,
           c.status,
           c.scene_execution_id,
           c.request_id,
           c.data_environment,
           c.physical_source,
           LAG(c.requested_at) OVER (
               PARTITION BY d.property_id, c.controllable_device_id, c.requested_by_user_id
               ORDER BY c.requested_at, c.id
           ) AS previous_requested_at
    FROM device_commands c
    JOIN controllable_devices d ON d.id = c.controllable_device_id
    LEFT JOIN users u ON u.id = c.requested_by_user_id
)
SELECT property_id,
       device_id,
       controller_node_id,
       device_type,
       capability_code,
       requester_role,
       data_environment,
       physical_source,
       COUNT(*) AS command_count,
       COUNT(*) FILTER (WHERE status = 'SUCCESS') AS successful_count,
       COUNT(*) FILTER (WHERE scene_execution_id IS NULL AND requested_by_user_id IS NOT NULL)
           AS direct_lineage_candidates,
       COUNT(DISTINCT (requested_at AT TIME ZONE 'UTC')::date) AS distinct_utc_dates,
       MIN(requested_at) AS earliest_requested_at,
       MAX(requested_at) AS latest_requested_at,
       COUNT(*) FILTER (
           WHERE previous_requested_at IS NOT NULL
             AND requested_at - previous_requested_at <= INTERVAL '1 second'
       ) AS subsecond_burst_rows,
       COUNT(*) FILTER (WHERE request_id LIKE 'cmd_%') AS normal_command_id_shape
FROM command_evidence
GROUP BY property_id, device_id, controller_node_id, device_type, capability_code,
         requester_role, data_environment, physical_source
ORDER BY property_id, device_id, capability_code, earliest_requested_at;
