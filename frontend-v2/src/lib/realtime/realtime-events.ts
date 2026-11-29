import { z } from "zod";

export const OwnerRealtimeEventTypeSchema = z.enum([
  "DEVICE_ONLINE",
  "DEVICE_OFFLINE",
  "DEVICE_STATE_CHANGED",
  "DEVICE_TELEMETRY_UPDATED",
  "CONTROLLER_ONLINE",
  "CONTROLLER_OFFLINE",
  "COMMAND_STATUS_CHANGED",
  "ALERT_CREATED",
  "ALERT_UPDATED",
  "ALERT_RESOLVED",
  "ENERGY_UPDATED",
  "SECURITY_STATUS_CHANGED",
  "ROOM_ENVIRONMENT_UPDATED",
  "AUTHORIZATION_CHANGED",
  "ACCESS_PASS_STATUS_CHANGED",
  "SCENE_EXECUTION_CHANGED",
  "SCHEDULE_CHANGED",
  "SCHEDULE_RUN_CHANGED",
  "RULE_CHANGED",
  "RULE_EXECUTION_CHANGED",
  "AUTOMATION_EXECUTION_CHANGED",
  "RECOMMENDATION_CREATED",
  "RECOMMENDATION_UPDATED",
  "ASSISTANT_TURN_COMPLETED",
  "ASSISTANT_PROPOSAL_UPDATED",
  "ASSISTANT_PROPOSAL_EXPIRED",
  "ASSISTANT_WORKFLOW_PROGRESS",
  "ASSISTANT_WORKFLOW_COMPLETED",
  "INTELLIGENCE_UPDATED",
]);

export type OwnerRealtimeEventType = z.infer<typeof OwnerRealtimeEventTypeSchema>;

export const OwnerRealtimeEventSchema = z.object({
  eventId: z.string().min(1),
  type: OwnerRealtimeEventTypeSchema,
  tenantId: z.string().min(1),
  propertyId: z.string().optional(),
  roomId: z.string().optional(),
  deviceId: z.string().optional(),
  deviceKey: z.string().optional(),
  occurredAt: z.string().datetime(),
  sequence: z.number().int().nonnegative().optional(),
  resourceVersion: z.number().int().nonnegative().optional(),
  payload: z.any().optional(), // Flexible payload depending on event type
});

export type OwnerRealtimeEvent = z.infer<typeof OwnerRealtimeEventSchema>;
