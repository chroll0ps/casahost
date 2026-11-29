'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { services } from '@/lib/services';
import { CreateSceneRequest, SceneDetail, SceneSummary, UpdateSceneRequest } from '@/types/scene';
import { cacheSubmittedSceneExecution, sceneExecutionKeys } from '@/lib/realtime/realtime-cache-updaters';
import { notifyOwner } from '@/components/owner/OwnerNotifications';

export const sceneKeys = {
  all: ['scenes'] as const,
  list: (params: { propertyId?: string; q?: string; active?: boolean } = {}) => [...sceneKeys.all, 'list', params] as const,
  detail: (id: string) => [...sceneKeys.all, 'detail', id] as const,
};

export function useScenes(params: { propertyId?: string; q?: string; active?: boolean } = {}, options?: { enabled?: boolean }) {
  return useQuery<SceneSummary[]>({ queryKey: sceneKeys.list(params), queryFn: () => services.sceneRepository.list(params), enabled: options?.enabled });
}

export function useScene(id: string) {
  return useQuery<SceneDetail>({ queryKey: sceneKeys.detail(id), queryFn: () => services.sceneRepository.get(id), enabled: Boolean(id), retry: false });
}

export function useCreateScene() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: CreateSceneRequest) => services.sceneRepository.create(request),
    onSuccess: (scene) => {
      queryClient.setQueryData(sceneKeys.detail(scene.id), scene);
      queryClient.invalidateQueries({ queryKey: sceneKeys.all });
      notifyOwner({ tone: 'success', title: 'Scene created', message: 'Your new scene is ready to use.' });
    },
  });
}

export function useUpdateScene(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: UpdateSceneRequest) => services.sceneRepository.update(id, request),
    onSuccess: (scene) => {
      queryClient.setQueryData(sceneKeys.detail(scene.id), scene);
      queryClient.invalidateQueries({ queryKey: sceneKeys.all });
      notifyOwner({ tone: 'success', title: 'Scene updated', message: 'Your scene changes were saved.' });
    },
  });
}

export function useArchiveScene() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => services.sceneRepository.archive(id),
    onSuccess: (_data, id) => {
      queryClient.removeQueries({ queryKey: sceneKeys.detail(id) });
      queryClient.invalidateQueries({ queryKey: sceneKeys.all });
      queryClient.invalidateQueries({ queryKey: sceneExecutionKeys.historyRoot });
      notifyOwner({ tone: 'success', title: 'Scene archived', message: 'The scene is no longer available in your library.' });
    },
  });
}

export function useExecuteScene() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, idempotencyKey }: { id: string; idempotencyKey: string }) => services.sceneRepository.execute(id, idempotencyKey),
    onSuccess: (execution) => {
      cacheSubmittedSceneExecution(queryClient, execution);
      notifyOwner({ tone: 'success', title: 'Scene started', message: 'Your scene is being applied now.' });
    },
  });
}
