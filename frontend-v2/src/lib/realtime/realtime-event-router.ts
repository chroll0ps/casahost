import { QueryClient } from "@tanstack/react-query";
import { OwnerRealtimeEvent } from "./realtime-events";
import { OwnerAuthorizationContext, ResourceScope } from "@/types/permissions";
import { clearRealtimeCacheUpdaterState, updateCacheForEvent } from "./realtime-cache-updaters";

const MAX_DEDUPLICATION_CACHE = 500;
const processedEventIds = new Set<string>();

// Store latest metrics to reject stale events
// Keyed by resourceId (e.g. deviceId, propertyId)
const resourceVersions = new Map<string, number>();
const resourceSequences = new Map<string, number>();
const resourceTimestamps = new Map<string, number>();

export interface RouterContext {
  event: OwnerRealtimeEvent;
  queryClient: QueryClient;
  authorizationContext: OwnerAuthorizationContext;
  // Passing evaluator function to avoid cyclic dependencies or hooking inside router
  authorizationEvaluator: (
    context: OwnerAuthorizationContext, 
    capability: string, 
    scope: ResourceScope, 
    resourceId?: string
  ) => boolean;
}

export function routeRealtimeEvent({
  event,
  queryClient,
  authorizationContext,
  authorizationEvaluator
}: RouterContext) {
  // 1. Deduplication
  if (processedEventIds.has(event.eventId)) {
    return; // Duplicate ignored
  }
  
  if (processedEventIds.size >= MAX_DEDUPLICATION_CACHE) {
    // Basic bounded set behavior: remove first (oldest) element
    const firstId = processedEventIds.keys().next().value;
    if (firstId) processedEventIds.delete(firstId);
  }
  processedEventIds.add(event.eventId);

  // 2. Tenant Isolation Check
  if (authorizationContext.tenantId && event.tenantId !== authorizationContext.tenantId) {
    console.warn(`[Realtime Router] Rejected cross-tenant event ${event.eventId}`);
    return;
  }

  // 3. Stale Event Rejection
  const payload = typeof event.payload === 'object' && event.payload !== null
    ? event.payload as Record<string, unknown>
    : undefined;
  const ruleResourceKey = event.type === 'RULE_EXECUTION_CHANGED'
    ? (payload?.ruleExecutionId == null ? undefined : `rule-execution:${String(payload.ruleExecutionId)}`)
    : event.type === 'RULE_CHANGED'
      ? (payload?.ruleId == null ? undefined : `rule:${String(payload.ruleId)}`)
      : undefined;
  const sceneExecutionResourceKey = event.type === 'SCENE_EXECUTION_CHANGED' && payload?.executionId != null
    ? `scene-execution:${String(payload.executionId)}`
    : undefined;
  const resourceKey = ruleResourceKey || sceneExecutionResourceKey || event.deviceId || event.roomId || event.propertyId
    || (payload?.scheduleRunId == null ? undefined : `schedule-run:${String(payload.scheduleRunId)}`)
    || (payload?.scheduleId == null ? undefined : `schedule:${String(payload.scheduleId)}`)
    || "global";
  
  if (event.resourceVersion !== undefined) {
    const lastVersion = resourceVersions.get(resourceKey);
    if (lastVersion !== undefined && event.resourceVersion < lastVersion) {
      return; // Stale resource version
    }
    // If version is strictly newer, we can clear lower-priority metrics to reset them
    if (lastVersion === undefined || event.resourceVersion > lastVersion) {
      resourceSequences.delete(resourceKey);
      resourceTimestamps.delete(resourceKey);
    }
    resourceVersions.set(resourceKey, event.resourceVersion);
  } else if (event.sequence !== undefined) {
    const lastSequence = resourceSequences.get(resourceKey);
    if (lastSequence !== undefined && event.sequence < lastSequence) {
      return; // Stale sequence
    }
    if (lastSequence === undefined || event.sequence > lastSequence) {
      resourceTimestamps.delete(resourceKey);
    }
    resourceSequences.set(resourceKey, event.sequence);
  } else if (event.occurredAt !== undefined) {
    const eventTime = new Date(event.occurredAt).getTime();
    const lastTime = resourceTimestamps.get(resourceKey);
    if (lastTime !== undefined && eventTime < lastTime) {
      return; // Stale timestamp
    }
    resourceTimestamps.set(resourceKey, eventTime);
  }

  // The backend authorizes the stream. Keep the evaluator hook for explicit
  // callers/tests, while the production provider supplies a server-authorized
  // pass-through evaluator and never fabricates client permissions.
  if (event.propertyId && !authorizationEvaluator(authorizationContext, 'canViewProperty', 'PROPERTY', event.propertyId)) return;
  if (event.deviceId && !authorizationEvaluator(authorizationContext, 'canViewDevice', 'DEVICE', event.deviceId)) return;

  updateCacheForEvent(event, queryClient, authorizationContext);
}

// Exposed for testing
export function clearRouterState() {
  processedEventIds.clear();
  resourceVersions.clear();
  resourceSequences.clear();
  resourceTimestamps.clear();
  clearRealtimeCacheUpdaterState();
}
