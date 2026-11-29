-- M10-R3.4A: SELECT-only bounded Owner-behavior session review.
-- This query intentionally does not update provenance or admit any row.
-- Session boundaries are calculated by the ML module after UTC timestamps
-- are converted with the property's configured IANA timezone.
SELECT c.id AS command_id,
       d.property_id,
       d.room_id,
       d.id AS device_id,
       d.controller_node_id,
       d.display_name AS device_name,
       d.device_type,
       c.capability_code,
       c.requested_at,
       c.status,
       c.scene_execution_id,
       c.data_environment,
       c.physical_source,
       h.timezone AS property_timezone,
       cn.controller_type,
       cn.physical_source AS controller_physical_source
FROM device_commands c
JOIN controllable_devices d ON d.id = c.controllable_device_id
JOIN housings h ON h.id = d.property_id
LEFT JOIN controller_nodes cn ON cn.id = d.controller_node_id
WHERE c.scene_execution_id IS NULL
  AND c.requested_by_user_id IS NOT NULL
ORDER BY d.property_id, d.id, d.controller_node_id,
         c.capability_code, c.requested_at, c.id;
