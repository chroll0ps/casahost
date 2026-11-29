'use client';

import { useEffect, useRef } from 'react';
import { useParams } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useRealtimeStatus } from '@/hooks/useRealtime';
import { useSceneExecution } from '@/hooks/useSceneExecutions';
import { sceneExecutionKeys } from '@/lib/realtime/realtime-cache-updaters';
import { OwnerState } from '@/components/owner/OwnerUI';
import { SceneExecutionProgress } from '@/components/scenes/SceneExecutionProgress';

export default function SceneExecutionPage() {
  const { executionId } = useParams<{ executionId: string }>();
  const id = String(executionId ?? '');
  const query = useSceneExecution(id);
  const queryClient = useQueryClient();
  const realtimeStatus = useRealtimeStatus();
  const connectedOnce = useRef(false);
  useEffect(() => {
    if (realtimeStatus === 'CONNECTED') {
      if (connectedOnce.current) queryClient.invalidateQueries({ queryKey: sceneExecutionKeys.detail(id) });
      connectedOnce.current = true;
    }
  }, [id, queryClient, realtimeStatus]);
  if (query.isLoading) return <OwnerState type="loading" title="Loading your scene" message="We’re bringing your latest progress into view." />;
  if (query.error || !query.data) return <OwnerState type="error" title="Scene unavailable" message="We couldn’t find this scene just now. Please try again." onRetry={() => query.refetch()} />;
  return <SceneExecutionProgress execution={query.data} realtimeStatus={realtimeStatus} />;
}
