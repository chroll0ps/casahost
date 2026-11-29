import { createContext, useContext } from "react";
import { RealtimeClient, RealtimeConnectionStatus } from "@/lib/realtime/RealtimeClient";

export interface RealtimeContextValue {
  client: RealtimeClient | null;
  status: RealtimeConnectionStatus;
}

export const RealtimeContext = createContext<RealtimeContextValue>({
  client: null,
  status: "DISCONNECTED",
});

export function useRealtimeClient() {
  const context = useContext(RealtimeContext);
  return context.client;
}

export function useRealtimeStatus() {
  const context = useContext(RealtimeContext);
  return context.status;
}
