import { RealtimeClient, RealtimeConnectionStatus } from "./RealtimeClient";
import { OwnerRealtimeEvent, OwnerRealtimeEventSchema } from "./realtime-events";
import { API_BASE_URL } from "@/lib/api/client";

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseJsonValue(value: unknown): unknown {
  let current = value;

  // Spring can serialize the telemetry JSON once for the event envelope and
  // once again for the telemetry field. Peel only a few JSON string layers so
  // malformed or non-JSON payloads remain untouched and never break SSE.
  for (let depth = 0; depth < 3; depth += 1) {
    if (typeof current !== "string") return current;

    const trimmed = current.trim();
    if (!trimmed) return current;

    try {
      current = JSON.parse(trimmed) as unknown;
    } catch {
      return current;
    }
  }

  return current;
}

function normalizePayload(eventName: string, rawData: UnknownRecord) {
  const candidate = rawData.payload ?? rawData.state ?? rawData.telemetry ?? rawData;
  const parsedCandidate = parseJsonValue(candidate);
  let deviceKey = typeof rawData.deviceKey === "string" ? rawData.deviceKey : undefined;

  if ((eventName === "DEVICE_STATE_CHANGED" || eventName === "TELEMETRY_UPDATED") && isRecord(parsedCandidate)) {
    if (!deviceKey && typeof parsedCandidate.deviceKey === "string") {
      deviceKey = parsedCandidate.deviceKey;
    }

    const nestedPayload = parseJsonValue(
      eventName === "DEVICE_STATE_CHANGED" ? parsedCandidate.state : parsedCandidate.telemetry,
    );
    if (isRecord(nestedPayload)) {
      return { payload: nestedPayload, deviceKey };
    }
  }

  return { payload: parsedCandidate, deviceKey };
}

/**
 * Authenticated Owner Web SSE client. The server remains the authority for
 * tenant access, device state, command results, and controller readiness.
 */
export class SseRealtimeClient implements RealtimeClient {
  private status: RealtimeConnectionStatus = "DISCONNECTED";
  private eventSource: EventSource | null = null;
  private listeners: Set<(event: OwnerRealtimeEvent) => void> = new Set();
  private statusListeners: Set<(status: RealtimeConnectionStatus) => void> = new Set();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private generatedEventSequence = 0;

  private endpointUrl: string;
  private tenantId: string;
  private generatedTelemetryEventSequence = 0;

  constructor(endpointUrl?: string, tenantId = '') {
    const baseUrl = API_BASE_URL;
    this.endpointUrl = endpointUrl || `${baseUrl}/api/owner/realtime/stream`;
    this.tenantId = tenantId;
  }

  private setStatus(newStatus: RealtimeConnectionStatus) {
    this.status = newStatus;
    this.statusListeners.forEach(listener => listener(this.status));
  }

  connect(): void {
    if (this.status === "CONNECTED" || this.status === "CONNECTING") return;

    this.setStatus("CONNECTING");

    if (typeof window === 'undefined') {
      this.setStatus("ERROR");
      return;
    }

    try {
      this.eventSource = new EventSource(this.endpointUrl, { withCredentials: true });

      this.eventSource.onopen = () => {
        this.reconnectAttempt = 0;
        this.setStatus("CONNECTED");
      };

      this.eventSource.onerror = () => {
        this.eventSource?.close();
        this.eventSource = null;
        this.setStatus("RECONNECTING");
        const delay = Math.min(30_000, 1_000 * (2 ** this.reconnectAttempt));
        this.reconnectAttempt += 1;
        if (!this.reconnectTimer) {
          this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            this.connect();
          }, delay);
        }
      };

      const handleEvent = (eventName: string) => (messageEvent: MessageEvent) => {
        try {
          const parsedMessage = parseJsonValue(messageEvent.data);
          const rawData: UnknownRecord = isRecord(parsedMessage)
            ? parsedMessage
            : { payload: messageEvent.data };

          const normalizedType = eventName === 'TELEMETRY_UPDATED'
            ? 'DEVICE_TELEMETRY_UPDATED'
            : eventName.startsWith('DEVICE_COMMAND_')
            ? 'COMMAND_STATUS_CHANGED'
            : eventName;

          const { payload: payloadData, deviceKey } = normalizePayload(eventName, rawData);

          let occurredAtStr = new Date().toISOString();
          const rawOccurredAt = rawData.occurredAt
            || rawData.observedAt
            || (eventName === 'TELEMETRY_UPDATED' ? rawData.ingestedAt : undefined);
          if (rawOccurredAt) {
            try {
              const d = new Date(String(rawOccurredAt));
              if (!isNaN(d.getTime())) occurredAtStr = d.toISOString();
            } catch {}
          }

          const fallbackEventId = eventName === 'TELEMETRY_UPDATED'
            ? `${eventName}-${rawData.deviceId ?? rawData.deviceKey ?? 'unknown'}-${Date.now()}-${++this.generatedTelemetryEventSequence}`
            : `${eventName}-${rawData.executionId ?? rawData.requestId ?? rawData.deviceId ?? Date.now()}-${++this.generatedEventSequence}`;
          const rawResourceVersion = rawData.resourceVersion
            ?? (eventName === 'DEVICE_STATE_CHANGED' ? rawData.stateRevision : undefined);
          const resourceVersion = typeof rawResourceVersion === 'number'
            && Number.isSafeInteger(rawResourceVersion)
            && rawResourceVersion >= 0
            ? rawResourceVersion
            : undefined;

          const normalized = {
            ...rawData,
            eventId: String(rawData.eventId ?? fallbackEventId),
            type: normalizedType,
            tenantId: String(rawData.tenantId || this.tenantId || 'tenant-casahost-global-01'),
            occurredAt: occurredAtStr,
            propertyId: rawData.propertyId == null ? undefined : String(rawData.propertyId),
            roomId: rawData.roomId == null ? undefined : String(rawData.roomId),
            deviceId: rawData.deviceId == null ? undefined : String(rawData.deviceId),
            deviceKey,
            ...(resourceVersion !== undefined ? { resourceVersion } : {}),
            payload: payloadData,
          };
          const parsedEvent = OwnerRealtimeEventSchema.parse(normalized);
          this.listeners.forEach(listener => listener(parsedEvent));
        } catch (err) {
          console.warn("Failed to parse SSE event", err);
        }
      };

      this.eventSource.onmessage = handleEvent('message');
      for (const eventName of ['DEVICE_STATE_CHANGED', 'DEVICE_COMMAND_PENDING', 'DEVICE_COMMAND_SENT', 'DEVICE_COMMAND_SUCCESS', 'DEVICE_COMMAND_REJECTED', 'DEVICE_COMMAND_FAILED', 'DEVICE_COMMAND_TIMEOUT', 'CONTROLLER_ONLINE', 'CONTROLLER_OFFLINE', 'TELEMETRY_UPDATED', 'SCENE_EXECUTION_CHANGED', 'SCHEDULE_CHANGED', 'SCHEDULE_RUN_CHANGED', 'RULE_CHANGED', 'RULE_EXECUTION_CHANGED', 'RECOMMENDATION_CREATED', 'RECOMMENDATION_UPDATED', 'ASSISTANT_TURN_COMPLETED', 'ASSISTANT_PROPOSAL_UPDATED', 'ASSISTANT_PROPOSAL_EXPIRED', 'ASSISTANT_WORKFLOW_PROGRESS', 'ASSISTANT_WORKFLOW_COMPLETED', 'INTELLIGENCE_UPDATED']) {
        this.eventSource.addEventListener(eventName, handleEvent(eventName) as EventListener);
      }
    } catch (e) {
      console.warn("Failed to initialize SSE connection", e);
      this.setStatus("ERROR");
    }
  }

  disconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
    this.setStatus("DISCONNECTED");
  }

  subscribe(listener: (event: OwnerRealtimeEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getStatus(): RealtimeConnectionStatus {
    return this.status;
  }

  onStatusChange(listener: (status: RealtimeConnectionStatus) => void): () => void {
    this.statusListeners.add(listener);
    listener(this.status); // fire immediately with current status
    return () => {
      this.statusListeners.delete(listener);
    };
  }
}
