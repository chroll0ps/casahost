import { RealtimeClient } from "./RealtimeClient";
import { MockRealtimeClient } from "./MockRealtimeClient";
import { SseRealtimeClient } from "./SseRealtimeClient";

export function createRealtimeClient(tenantId = ''): RealtimeClient {
  const useMock = process.env.NEXT_PUBLIC_ENABLE_MOCK_REALTIME === "true";
  
  if (useMock) {
    return new MockRealtimeClient();
  } else {
    return new SseRealtimeClient(undefined, tenantId);
  }
}
