-- READ-ONLY legacy provenance review for pre-V29 DeviceCommand rows.
-- This query intentionally does not classify or update any operational row.
SELECT c.controllable_device_id AS device_id,
       c.controller_node_id,
       d.property_id,
       cn.controller_type,
       cn.physical_source,
       MIN(c.requested_at) AS earliest_requested_at,
       MAX(c.requested_at) AS latest_requested_at,
       COUNT(*) AS command_count,
       COUNT(*) FILTER (WHERE c.status = 'SUCCESS') AS successful_count,
       COUNT(*) FILTER (WHERE c.scene_execution_id IS NULL
                              AND c.requested_by_user_id IS NOT NULL) AS direct_lineage_candidates,
       COUNT(*) FILTER (WHERE c.data_environment = 'UNKNOWN') AS unknown_environment_count,
       COUNT(*) FILTER (WHERE c.physical_source = 'UNKNOWN') AS unknown_source_count
FROM device_commands c
JOIN controllable_devices d ON d.id = c.controllable_device_id
LEFT JOIN controller_nodes cn ON cn.id = c.controller_node_id
GROUP BY c.controllable_device_id, c.controller_node_id, d.property_id,
         cn.controller_type, cn.physical_source
ORDER BY d.property_id, c.controllable_device_id, c.controller_node_id;
