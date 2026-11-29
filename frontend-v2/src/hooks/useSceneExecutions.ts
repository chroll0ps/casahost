'use client';

import { useQuery } from '@tanstack/react-query';
import { services } from '@/lib/services';
import { SceneExecution, SceneExecutionHistoryParams, SceneExecutionHistoryPage } from '@/types/scene-execution';
import { sceneExecutionKeys } from '@/lib/realtime/realtime-cache-updaters';

export function useSceneExecutionHistory(params: SceneExecutionHistoryParams = {}) {
  return useQuery<SceneExecutionHistoryPage>({ queryKey: sceneExecutionKeys.history(params), queryFn: () => services.sceneExecutionRepository.list(params) });
}

export function useSceneExecution(id: string) {
  return useQuery<SceneExecution>({ queryKey: sceneExecutionKeys.detail(id), queryFn: () => services.sceneExecutionRepository.get(id), enabled: Boolean(id), retry: false, refetchOnWindowFocus: true });
}
