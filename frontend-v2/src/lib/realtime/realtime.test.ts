import { describe, it, expect, beforeEach, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { routeRealtimeEvent, clearRouterState } from "./realtime-event-router";
import { OwnerRealtimeEvent, OwnerRealtimeEventSchema } from "./realtime-events";
import { MockRealtimeClient } from "./MockRealtimeClient";
import { OwnerAuthorizationContext } from "@/types/permissions";
import { updateCacheForEvent } from "./realtime-cache-updaters";

// Mock the cache updater so we don't need to test TanStack internal logic here, just the routing
vi.mock("./realtime-cache-updaters", () => ({
  updateCacheForEvent: vi.fn(),
}));

describe("Realtime Event Router", () => {
  let queryClient: QueryClient;
  let authContext: OwnerAuthorizationContext;
  let authEvaluator: any;

  beforeEach(() => {
    queryClient = new QueryClient();
    authContext = {
      tenantId: "tenant-A",
      userId: "user-1",
      memberships: [{ tenantId: "tenant-A", membershipType: "TENANT_OWNER", propertyIds: ["prop-1"] }],
      permissions: []
    };
    authEvaluator = vi.fn().mockReturnValue(true); // By default, allow everything
    clearRouterState();
    vi.clearAllMocks();
  });

  const createEvent = (overrides: Partial<OwnerRealtimeEvent>): OwnerRealtimeEvent => {
    return {
      eventId: `evt-${Date.now()}-${Math.random()}`,
      type: "DEVICE_ONLINE",
      tenantId: "tenant-A",
      occurredAt: new Date().toISOString(),
      ...overrides
    };
  };

  it("safely rejects malformed events during schema validation", () => {
    const rawEvent = { type: "INVALID_TYPE", tenantId: 123 }; // missing eventId, wrong type, wrong tenantId type
    const result = OwnerRealtimeEventSchema.safeParse(rawEvent);
    expect(result.success).toBe(false);
  });

  it("routes a valid event and updates the cache", () => {
    const event = createEvent({ deviceId: "dev-1" });
    routeRealtimeEvent({ event, queryClient, authorizationContext: authContext, authorizationEvaluator: authEvaluator });

    expect(updateCacheForEvent).toHaveBeenCalledWith(event, queryClient, authContext);
  });

  it("rejects duplicate events based on eventId", () => {
    const event = createEvent({ eventId: "duplicate-id" });
    
    // First call should succeed
    routeRealtimeEvent({ event, queryClient, authorizationContext: authContext, authorizationEvaluator: authEvaluator });
    expect(updateCacheForEvent).toHaveBeenCalledTimes(1);

    // Second call with same ID should be ignored
    routeRealtimeEvent({ event, queryClient, authorizationContext: authContext, authorizationEvaluator: authEvaluator });
    expect(updateCacheForEvent).toHaveBeenCalledTimes(1);
  });

  it("rejects cross-tenant events", () => {
    const event = createEvent({ tenantId: "tenant-B" });
    
    routeRealtimeEvent({ event, queryClient, authorizationContext: authContext, authorizationEvaluator: authEvaluator });
    
    expect(updateCacheForEvent).not.toHaveBeenCalled();
  });

  it("rejects stale events based on resourceVersion", () => {
    const eventV2 = createEvent({ deviceId: "dev-1", resourceVersion: 2 });
    const eventV1 = createEvent({ deviceId: "dev-1", resourceVersion: 1, eventId: "evt-v1" });
    
    // Process newer event first
    routeRealtimeEvent({ event: eventV2, queryClient, authorizationContext: authContext, authorizationEvaluator: authEvaluator });
    expect(updateCacheForEvent).toHaveBeenCalledTimes(1);

    // Process older event
    routeRealtimeEvent({ event: eventV1, queryClient, authorizationContext: authContext, authorizationEvaluator: authEvaluator });
    expect(updateCacheForEvent).toHaveBeenCalledTimes(1); // Should still be 1, because v1 is rejected
  });

  it("rejects unauthorized events via Evaluator", () => {
    authEvaluator.mockReturnValue(false); // Disallow all
    const event = createEvent({ deviceId: "dev-1" });
    
    routeRealtimeEvent({ event, queryClient, authorizationContext: authContext, authorizationEvaluator: authEvaluator });
    
    expect(updateCacheForEvent).not.toHaveBeenCalled();
  });
});

describe("MockRealtimeClient", () => {
  it("connects and sets status correctly", async () => {
    const client = new MockRealtimeClient();
    expect(client.getStatus()).toBe("DISCONNECTED");
    
    // Track status changes
    const statuses: string[] = [];
    client.onStatusChange((status) => statuses.push(status));
    
    client.connect();
    expect(client.getStatus()).toBe("CONNECTING");
    
    // Wait for mock connect delay
    await new Promise(r => setTimeout(r, 600));
    expect(client.getStatus()).toBe("CONNECTED");
    
    expect(statuses).toEqual(["DISCONNECTED", "CONNECTING", "CONNECTED"]);
  });

  it("allows event subscription and simulation", async () => {
    const client = new MockRealtimeClient();
    client.connect();
    await new Promise(r => setTimeout(r, 600)); // wait for connect

    const listener = vi.fn();
    client.subscribe(listener);

    client.simulateEvent({
      eventId: "test-1",
      type: "DEVICE_ONLINE",
      tenantId: "tenant-A",
      occurredAt: new Date().toISOString()
    });

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0][0].eventId).toBe("test-1");
  });
});
