/**
 * CASAHOST Owner Mobile — Realtime SSE Types
 * 
 * Formal abstraction for server-sent event streams.
 */

export type RealtimeStatus =
  | 'DISCONNECTED'
  | 'CONNECTING'
  | 'CONNECTED'
  | 'RECONNECTING'
  | 'ERROR'
  | 'BLOCKED_BY_POLICY';

export type AllowedDeviceEvent =
  | 'DEVICE_COMMAND_PENDING'
  | 'DEVICE_COMMAND_SENT'
  | 'DEVICE_COMMAND_ACK'
  | 'DEVICE_COMMAND_SUCCESS'
  | 'DEVICE_COMMAND_REJECTED'
  | 'DEVICE_COMMAND_FAILED'
  | 'DEVICE_COMMAND_TIMEOUT'
  | 'DEVICE_STATE_CHANGED'
  | 'TELEMETRY_UPDATED'
  | 'CONNECTED'
  | 'DEVICE_CONNECTIVITY_CHANGED';

export type AllowedSceneEvent =
  | 'SCENE_EXECUTION_CHANGED'
  | 'SCENE_EXECUTION_TRIGGERED'
  | 'SCENE_EXECUTION_PROGRESS'
  | 'SCENE_EXECUTION_COMPLETED'
  | 'SCENE_EXECUTION_FAILED';

export type AllowedAutomationEvent =
  | 'RULE_CHANGED'
  | 'RULE_EXECUTION_CHANGED';

export type AllowedScheduleEvent =
  | 'SCHEDULE_CHANGED'
  | 'SCHEDULE_RUN_CHANGED';

export type AllowedRecommendationEvent =
  | 'RECOMMENDATION_CREATED'
  | 'RECOMMENDATION_UPDATED';

// Recommendation events are property-scoped and only invalidate Owner data.
export type RealtimeEventName =
  | AllowedDeviceEvent
  | AllowedSceneEvent
  | AllowedAutomationEvent
  | AllowedScheduleEvent
  | AllowedRecommendationEvent;

export interface RealtimeMessage<T = unknown> {
  event: RealtimeEventName;
  data: T;
  timestamp: string;
}

export interface IRealtimeClient {
  readonly status: RealtimeStatus;
  connect(): Promise<void>;
  disconnect(): void;
  subscribe<T>(event: RealtimeEventName, callback: (msg: RealtimeMessage<T>) => void): () => void;
}
