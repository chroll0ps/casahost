'use client';

import React, { useEffect, useState, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { RealtimeContext } from "@/hooks/useRealtime";
import { RealtimeClient, RealtimeConnectionStatus } from "@/lib/realtime/RealtimeClient";
import { createRealtimeClient } from "@/lib/realtime/realtime-config";
import { routeRealtimeEvent } from "@/lib/realtime/realtime-event-router";
import { usePermissions } from "@/hooks/usePermissions";
import { sceneExecutionKeys } from "@/lib/realtime/realtime-cache-updaters";

export function RealtimeProvider({ children }: { children: React.ReactNode }) {
  const [client, setClient] = useState<RealtimeClient | null>(null);
  const [status, setStatus] = useState<RealtimeConnectionStatus>("DISCONNECTED");
  const queryClient = useQueryClient();
  const { context: authContext } = usePermissions();
  const wasConnected = useRef(false);

  useEffect(() => {
    // Only connect if we have a valid authenticated context
    if (!authContext || !authContext.tenantId) return;

    const newClient = createRealtimeClient(authContext.tenantId);
    setClient(newClient);

    const unsubStatus = newClient.onStatusChange((newStatus) => {
      setStatus(newStatus);
      
      if (newStatus === "CONNECTED") {
        if (wasConnected.current) {
          // This is a reconnection! Missed events may exist, invalidate critical queries.
          queryClient.invalidateQueries({ queryKey: ['houses'] });
          queryClient.invalidateQueries({ queryKey: ['devices'] });
          queryClient.invalidateQueries({ queryKey: ['schedules'] });
          queryClient.invalidateQueries({ queryKey: ['schedule-runs'] });
          queryClient.invalidateQueries({ queryKey: ['rules'] });
          queryClient.invalidateQueries({ queryKey: ['rule-executions'] });
          queryClient.invalidateQueries({ queryKey: ['assistant'] });
          // A single active-only snapshot recovery covers scene transitions
          // that may have been missed while the stream was disconnected.
          queryClient.invalidateQueries({ queryKey: sceneExecutionKeys.all, refetchType: 'active' });
        }
        wasConnected.current = true;
      }
    });

    const unsubEvents = newClient.subscribe((event) => {
      // Route events centrally without using hooks directly in the router
      routeRealtimeEvent({
        event,
        queryClient,
        authorizationContext: authContext,
        // OwnerDeviceSseController already authorizes this stream. Do not
        // recreate or broaden backend permissions in the browser.
        authorizationEvaluator: () => true
      });
    });

    newClient.connect();

    // On unmount or auth context change, disconnect safely
    return () => {
      unsubStatus();
      unsubEvents();
      newClient.disconnect();
      setClient(null);
    };
  }, [authContext, queryClient]); // Re-bind if user context completely swaps

  return (
    <RealtimeContext.Provider value={{ client, status }}>
      {children}
    </RealtimeContext.Provider>
  );
}
