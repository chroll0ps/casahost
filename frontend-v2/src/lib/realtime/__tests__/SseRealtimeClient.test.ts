import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { SseRealtimeClient } from "../SseRealtimeClient";
import { deviceKeys, sceneExecutionKeys, updateCacheForEvent } from "../realtime-cache-updaters";
import { clearRouterState, routeRealtimeEvent } from "../realtime-event-router";
import type { Device } from "@/types/domain";
import type { OwnerAuthorizationContext } from "@/types/permissions";
import type { SceneExecution, SceneExecutionHistoryPage } from "@/types/scene-execution";

type EventListenerCallback = (event: MessageEvent) => void;

class FakeEventSource {
  static instance: FakeEventSource | undefined;

  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: EventListenerCallback | null = null;

  private readonly listeners = new Map<string, EventListenerCallback>();

  constructor(_url: string | URL, _options?: EventSourceInit) {
    FakeEventSource.instance = this;
  }

  addEventListener(type: string, listener: EventListenerOrEventListenerObject) {
    this.listeners.set(type, listener as EventListenerCallback);
  }

  close() {}

  emit(type: string, data: string) {
    this.listeners.get(type)?.({ data } as MessageEvent);
  }
}

describe("Realtime event normalization and cache updates", () => {
  beforeEach(() => {
    FakeEventSource.instance = undefined;
    vi.stubGlobal("EventSource", FakeEventSource);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    clearRouterState();
  });

  it("unwraps the confirmed Kitchen state and preserves its device key", () => {
    const client = new SseRealtimeClient("/api/owner/realtime/stream", "tenant-1");
    const listener = vi.fn();
    client.subscribe(listener);
    client.connect();

    const deviceKey = "dev_e6fb4437c5544430bee3fec69607164e";
    const stateEnvelope = JSON.stringify({
      deviceKey,
      state: { power: "ON", brightness: 75 },
      protocolVersion: "1",
    });

    FakeEventSource.instance?.emit("DEVICE_STATE_CHANGED", JSON.stringify({
      deviceId: 13,
      deviceKey,
      state: stateEnvelope,
    }));

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({
      type: "DEVICE_STATE_CHANGED",
      deviceId: "13",
      deviceKey,
      payload: { power: "ON", brightness: 75 },
    }));

    client.disconnect();
  });

  it("uses backend stateRevision to reject an older frame delivered after a newer one", () => {
    const queryClient = new QueryClient();
    const device: Device = {
      id: "13",
      name: "Kitchen Light",
      type: "lighting",
      roomId: "kitchen",
      propertyId: "1",
      status: "online",
      properties: { power: "OFF" },
    };
    queryClient.setQueryData(deviceKeys.detail("13"), device);
    const authorizationContext = {
      tenantId: "tenant-1",
      userId: "owner-1",
      memberships: [],
      permissions: [],
    } satisfies OwnerAuthorizationContext;
    const client = new SseRealtimeClient("/api/owner/realtime/stream", "tenant-1");
    const receivedVersions: Array<number | undefined> = [];
    client.subscribe((event) => {
      receivedVersions.push(event.resourceVersion);
      routeRealtimeEvent({
        event,
        queryClient,
        authorizationContext,
        authorizationEvaluator: () => true,
      });
    });
    client.connect();

    const emitState = (stateRevision: number, power: "ON" | "OFF") => {
      FakeEventSource.instance?.emit("DEVICE_STATE_CHANGED", JSON.stringify({
        deviceId: 13,
        deviceKey: "dev_e6fb4437c5544430bee3fec69607164e",
        stateRevision,
        state: JSON.stringify({
          deviceKey: "dev_e6fb4437c5544430bee3fec69607164e",
          state: { power },
          protocolVersion: "1",
        }),
      }));
    };

    emitState(12, "ON");
    emitState(11, "OFF");

    expect(receivedVersions).toEqual([12, 11]);
    expect(queryClient.getQueryData<Device>(deviceKeys.detail("13"))?.properties.power).toBe("ON");
    client.disconnect();
  });

  it("uses backend telemetry ingestion time to reject a delayed older sensor frame", () => {
    const queryClient = new QueryClient();
    const device: Device = {
      id: "11",
      name: "Temperature Sensor",
      type: "sensor",
      roomId: "kitchen",
      propertyId: "1",
      status: "online",
      properties: { temperature: 22 },
    };
    queryClient.setQueryData(deviceKeys.detail("11"), device);
    const authorizationContext = {
      tenantId: "tenant-1",
      userId: "owner-1",
      memberships: [],
      permissions: [],
    } satisfies OwnerAuthorizationContext;
    const client = new SseRealtimeClient("/api/owner/realtime/stream", "tenant-1");
    const receivedTimes: string[] = [];
    client.subscribe((event) => {
      receivedTimes.push(event.occurredAt);
      routeRealtimeEvent({
        event,
        queryClient,
        authorizationContext,
        authorizationEvaluator: () => true,
      });
    });
    client.connect();

    const emitTelemetry = (ingestedAt: string, temperature: number) => {
      FakeEventSource.instance?.emit("TELEMETRY_UPDATED", JSON.stringify({
        deviceId: 11,
        deviceKey: "dev_67f85774c1694dfd91751829bf202f2a",
        ingestedAt,
        telemetry: JSON.stringify({
          deviceKey: "dev_67f85774c1694dfd91751829bf202f2a",
          telemetry: { temperature },
          protocolVersion: "1",
        }),
      }));
    };

    emitTelemetry("2026-09-20T10:00:02.000Z", 23.5);
    emitTelemetry("2026-09-20T10:00:01.000Z", 23.1);

    expect(receivedTimes).toEqual([
      "2026-09-20T10:00:02.000Z",
      "2026-09-20T10:00:01.000Z",
    ]);
    expect(queryClient.getQueryData<Device>(deviceKeys.detail("11"))?.properties.temperature).toBe(23.5);
    client.disconnect();
  });

  it("writes the normalized confirmed state into the Kitchen device detail cache", () => {
    const queryClient = new QueryClient();
    const device: Device = {
      id: "13",
      name: "Kitchen Light",
      type: "lighting",
      roomId: "kitchen",
      propertyId: "1",
      status: "online",
      properties: { power: "OFF", brightness: 10 },
    };
    const authorizationContext = {
      tenantId: "tenant-1",
      userId: "owner-1",
      memberships: [],
      permissions: [],
    } satisfies OwnerAuthorizationContext;

    queryClient.setQueryData(deviceKeys.detail("13"), device);
    updateCacheForEvent({
      eventId: "device-state-13",
      type: "DEVICE_STATE_CHANGED",
      tenantId: "tenant-1",
      occurredAt: new Date().toISOString(),
      deviceId: "13",
      deviceKey: "dev_e6fb4437c5544430bee3fec69607164e",
      payload: { power: "ON", brightness: 75 },
    }, queryClient, authorizationContext);

    expect(queryClient.getQueryData<Device>(deviceKeys.detail("13"))?.properties).toEqual({
      power: "ON",
      brightness: 75,
    });
  });

  it("writes telemetry measurements into the device detail cache", () => {
    const queryClient = new QueryClient();
    const device: Device = {
      id: "11",
      name: "Temperature Sensor",
      type: "sensor",
      roomId: "kitchen",
      propertyId: "1",
      status: "online",
      properties: {},
    };
    const authorizationContext = {
      tenantId: "tenant-1",
      userId: "owner-1",
      memberships: [],
      permissions: [],
    } satisfies OwnerAuthorizationContext;

    queryClient.setQueryData(deviceKeys.detail("11"), device);
    updateCacheForEvent({
      eventId: "telemetry-11",
      type: "DEVICE_TELEMETRY_UPDATED",
      tenantId: "tenant-1",
      occurredAt: new Date().toISOString(),
      deviceId: "11",
      deviceKey: "dev_67f85774c1694dfd91751829bf202f2a",
      payload: { temperature: 23.93, humidity: 45.0 },
    }, queryClient, authorizationContext);

    expect(queryClient.getQueryData<Device>(deviceKeys.detail("11"))?.properties).toEqual({
      temperature: 23.93,
      humidity: 45.0,
    });
  });
});

describe("SseRealtimeClient TELEMETRY_UPDATED normalization", () => {
  beforeEach(() => {
    FakeEventSource.instance = undefined;
    vi.stubGlobal("EventSource", FakeEventSource);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    clearRouterState();
  });

  it("unwraps a double-serialized telemetry envelope into measurements", () => {
    const client = new SseRealtimeClient("/api/owner/realtime/stream", "tenant-1");
    const listener = vi.fn();
    client.subscribe(listener);
    client.connect();

    const deviceKey = "dev_67f85774c1694dfd91751829bf202f2a";
    const telemetryEnvelope = JSON.stringify({
      deviceKey,
      telemetry: { temperature: 23.93, humidity: 45.0 },
      protocolVersion: "1",
    });

    FakeEventSource.instance?.emit("TELEMETRY_UPDATED", JSON.stringify({
      deviceId: 11,
      deviceKey,
      telemetry: JSON.stringify(telemetryEnvelope),
    }));

    expect(listener).toHaveBeenCalledWith(expect.objectContaining({
      type: "DEVICE_TELEMETRY_UPDATED",
      deviceId: "11",
      deviceKey,
      payload: { temperature: 23.93, humidity: 45.0 },
    }));

    client.disconnect();
  });

  it("unwraps the backend telemetry string envelope into measurements", () => {
    const client = new SseRealtimeClient("/api/owner/realtime/stream", "tenant-1");
    const listener = vi.fn();
    client.subscribe(listener);
    client.connect();

    const deviceKey = "dev_67f85774c1694dfd91751829bf202f2a";
    const telemetryEnvelope = JSON.stringify({
      deviceKey,
      telemetry: { temperature: 23.93, humidity: 45.0 },
      protocolVersion: "1",
    });

    FakeEventSource.instance?.emit("TELEMETRY_UPDATED", JSON.stringify({
      deviceId: 11,
      deviceKey,
      telemetry: telemetryEnvelope,
    }));

    expect(listener).toHaveBeenCalledWith(expect.objectContaining({
      type: "DEVICE_TELEMETRY_UPDATED",
      deviceId: "11",
      deviceKey,
      payload: { temperature: 23.93, humidity: 45.0 },
    }));

    client.disconnect();
  });

  it("does not deduplicate later telemetry readings when the first arrives before cache hydration", () => {
    const client = new SseRealtimeClient("/api/owner/realtime/stream", "tenant-1");
    const queryClient = new QueryClient();
    const authorizationContext = {
      tenantId: "tenant-1",
      userId: "owner-1",
      memberships: [],
      permissions: [],
    } satisfies OwnerAuthorizationContext;
    const deviceKey = "dev_67f85774c1694dfd91751829bf202f2a";

    client.subscribe((event) => routeRealtimeEvent({
      event,
      queryClient,
      authorizationContext,
      authorizationEvaluator: () => true,
    }));
    client.connect();

    const emitTelemetry = (temperature: number) => FakeEventSource.instance?.emit(
      "TELEMETRY_UPDATED",
      JSON.stringify({
        deviceId: 11,
        deviceKey,
        telemetry: JSON.stringify({ deviceKey, telemetry: { temperature, humidity: 45.0 } }),
      }),
    );

    // The first event is received before the detail request has hydrated.
    emitTelemetry(22.5);
    queryClient.setQueryData(deviceKeys.detail("11"), {
      id: "11",
      name: "Temperature Sensor",
      type: "sensor",
      roomId: "kitchen",
      propertyId: "1",
      status: "online",
      properties: {},
    } satisfies Device);

    emitTelemetry(23.93);

    expect(queryClient.getQueryData<Device>(deviceKeys.detail("11"))?.properties).toEqual({
      temperature: 23.93,
      humidity: 45.0,
    });

    client.disconnect();
  });
});

describe("SCENE_EXECUTION_CHANGED normalization and cache updates", () => {
  beforeEach(() => {
    FakeEventSource.instance = undefined;
    vi.stubGlobal("EventSource", FakeEventSource);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    clearRouterState();
  });

  it("accepts a scene execution event and keeps its orchestration payload intact", () => {
    const client = new SseRealtimeClient("/api/owner/realtime/stream", "tenant-1");
    const listener = vi.fn();
    client.subscribe(listener);
    client.connect();

    FakeEventSource.instance?.emit("SCENE_EXECUTION_CHANGED", JSON.stringify({
      executionId: 900,
      sceneId: 31,
      sceneName: "Good Night",
      propertyId: 77,
      status: "RUNNING",
      totalActions: 2,
      completedActions: 0,
      failedActions: 0,
      currentAction: {
        executionActionId: 101,
        deviceId: 41,
        deviceName: "Bedroom Light",
        capabilityCode: "TURN_ON",
        executionOrder: 1,
        status: "RUNNING",
        requestId: "cmd-1",
      },
    }));

    expect(listener).toHaveBeenCalledWith(expect.objectContaining({
      type: "SCENE_EXECUTION_CHANGED",
      propertyId: "77",
      payload: expect.objectContaining({ executionId: 900, status: "RUNNING" }),
    }));
    client.disconnect();
  });

  it("updates an existing execution detail and cached history row without invalidating the list", () => {
    const queryClient = new QueryClient();
    const execution: SceneExecution = {
      executionId: "900",
      sceneId: "31",
      sceneName: "Good Night",
      propertyId: "77",
      status: "PENDING",
      totalActions: 1,
      completedActions: 0,
      failedActions: 0,
      actions: [{
        executionActionId: "101",
        deviceId: "41",
        deviceKey: "dev-light",
        deviceDisplayName: "Bedroom Light",
        capabilityCode: "TURN_ON",
        parameters: {},
        executionOrder: 1,
        status: "PENDING",
        requestId: null,
      }],
    };
    queryClient.setQueryData(sceneExecutionKeys.detail("900"), execution);
    queryClient.setQueryData<SceneExecutionHistoryPage>(sceneExecutionKeys.history({ propertyId: "77" }), {
      content: [{
        executionId: "900", sceneId: "31", sceneName: "Good Night", propertyId: "77",
        status: "PENDING", totalActions: 1, completedActions: 0, failedActions: 0,
      }],
      totalElements: 1, totalPages: 1, size: 5, number: 0, first: true, last: true,
      numberOfElements: 1, empty: false,
    });
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");

    updateCacheForEvent({
      eventId: "scene-900-running",
      type: "SCENE_EXECUTION_CHANGED",
      tenantId: "tenant-1",
      propertyId: "77",
      occurredAt: new Date().toISOString(),
      payload: {
        executionId: 900,
        sceneId: 31,
        sceneName: "Good Night",
        propertyId: 77,
        status: "RUNNING",
        totalActions: 1,
        completedActions: 0,
        failedActions: 0,
        currentAction: {
          executionActionId: 101,
          status: "RUNNING",
          requestId: "cmd-1",
        },
      },
    }, queryClient, {
      tenantId: "tenant-1",
      userId: "owner-1",
      memberships: [],
      permissions: [],
    });

    expect(queryClient.getQueryData<SceneExecution>(sceneExecutionKeys.detail("900"))).toEqual(expect.objectContaining({
      status: "RUNNING",
      actions: [expect.objectContaining({ status: "RUNNING", requestId: "cmd-1" })],
    }));
    expect(queryClient.getQueryData<SceneExecutionHistoryPage>(sceneExecutionKeys.history({ propertyId: "77" }))?.content[0])
      .toEqual(expect.objectContaining({ status: "RUNNING", completedActions: 0 }));
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("applies RUNNING/CHANGED/SUCCESS to the active cached page with zero history REST refetches", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const params = { propertyId: "77", page: 0, limit: 5 };
    const queryKey = sceneExecutionKeys.history(params);
    const page: SceneExecutionHistoryPage = {
      content: [{
        executionId: "900", sceneId: "31", sceneName: "Good Night", propertyId: "77",
        status: "PENDING", totalActions: 2, completedActions: 0, failedActions: 0,
      }],
      totalElements: 1, totalPages: 1, size: 5, number: 0, first: true, last: true,
      numberOfElements: 1, empty: false,
    };
    const listRequest = vi.fn(async () => page);
    queryClient.setQueryData(queryKey, page);
    const observer = new QueryObserver(queryClient, {
      queryKey,
      queryFn: listRequest,
      staleTime: Infinity,
    });
    const unsubscribe = observer.subscribe(() => undefined);
    const context: OwnerAuthorizationContext = {
      tenantId: "tenant-1", userId: "owner-1", memberships: [], permissions: [],
    };
    const makeEvent = (eventId: string, status: "RUNNING" | "SUCCESS", occurredAt: string, completedActions: number) => ({
      eventId,
      type: "SCENE_EXECUTION_CHANGED" as const,
      tenantId: "tenant-1",
      propertyId: "77",
      occurredAt,
      payload: {
        executionId: 900, sceneId: 31, sceneName: "Good Night", propertyId: 77,
        status, totalActions: 2, completedActions, failedActions: 0,
        ...(status === "SUCCESS" ? { completedAt: occurredAt } : {}),
      },
    });
    const route = (event: ReturnType<typeof makeEvent>) => routeRealtimeEvent({
      event,
      queryClient,
      authorizationContext: context,
      authorizationEvaluator: () => true,
    });

    route(makeEvent("run-1", "RUNNING", "2026-01-01T10:00:00.000Z", 0));
    route(makeEvent("done-1", "SUCCESS", "2026-01-01T10:00:03.000Z", 2));
    route(makeEvent("done-1", "SUCCESS", "2026-01-01T10:00:03.000Z", 2));
    route(makeEvent("late-run-1", "RUNNING", "2026-01-01T10:00:01.000Z", 1));

    expect(queryClient.getQueryData<SceneExecutionHistoryPage>(queryKey)?.content[0]).toEqual(expect.objectContaining({
      status: "SUCCESS", completedActions: 2,
    }));
    expect(listRequest).not.toHaveBeenCalled();
    unsubscribe();
    queryClient.clear();
  });

  it("patches only the matching device cache for DEVICE_STATE_CHANGED without invalidation", () => {
    const queryClient = new QueryClient();
    const focused = {
      id: "11", name: "Light", type: "lighting", roomId: "1", propertyId: "77", status: "online", properties: { power: "ON" },
    } satisfies Device;
    const unrelated = {
      id: "12", name: "Curtain", type: "curtain", roomId: "1", propertyId: "77", status: "online", properties: { position: 0 },
    } satisfies Device;
    queryClient.setQueryData(deviceKeys.detail("11"), focused);
    queryClient.setQueryData(deviceKeys.byProperty("77"), [focused, unrelated]);
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");

    updateCacheForEvent({
      eventId: "device-11-state-1", type: "DEVICE_STATE_CHANGED", tenantId: "tenant-1",
      propertyId: "77", deviceId: "11", occurredAt: "2026-01-01T10:00:00.000Z",
      payload: { power: "OFF" },
    }, queryClient, { tenantId: "tenant-1", userId: "owner-1", memberships: [], permissions: [] });

    expect(queryClient.getQueryData<Device>(deviceKeys.detail("11"))?.properties.power).toBe("OFF");
    expect(queryClient.getQueryData<Device[]>(deviceKeys.byProperty("77"))?.[1]).toEqual(unrelated);
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("does not refetch device detail for a command event handled by the correlated command hook", () => {
    const queryClient = new QueryClient();
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    updateCacheForEvent({
      eventId: "cmd-11-success", type: "COMMAND_STATUS_CHANGED", tenantId: "tenant-1",
      propertyId: "77", deviceId: "11", occurredAt: "2026-01-01T10:00:00.000Z",
      payload: { requestId: "request-11", status: "SUCCESS" },
    }, queryClient, { tenantId: "tenant-1", userId: "owner-1", memberships: [], permissions: [] });

    expect(invalidate).not.toHaveBeenCalled();
  });
});
