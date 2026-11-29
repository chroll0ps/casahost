/** CASAHOST Owner Mobile — Scene queries and guarded execution mutation. */

import * as Crypto from 'expo-crypto';
import { useMutation, useQuery, useQueryClient, UseQueryResult } from '@tanstack/react-query';
import { useCallback } from 'react';
import { sceneService, SceneExecutionListParams } from '../services/scene-service';
import { ensureOnlineForMutation } from '../network/connectivity';
import { OfflineCommandRejectedError } from '../api/critical-mutation';
import { sceneKeys } from '../state/scene-keys';
import { cacheSubmittedSceneExecution } from '../state/scene-execution-cache';
import {
  PageResponse,
  SceneDetailDto,
  SceneExecutionDto,
  SceneExecutionStatus,
  SceneExecutionSummaryDto,
  SceneSummaryDto,
  CreateSceneRequest,
  UpdateSceneRequest,
} from '../types/scene';

export { sceneKeys } from '../state/scene-keys';

export function useOwnerScenes(propertyId: number | null): UseQueryResult<SceneSummaryDto[], Error> {
  return useQuery({
    queryKey: sceneKeys.byProperty(propertyId ?? 0),
    queryFn: () => sceneService.getScenesForProperty(propertyId!),
    enabled: propertyId != null && propertyId > 0,
    staleTime: 60_000,
  });
}

export function useOwnerScene(propertyId: number | null, sceneId: number | null): UseQueryResult<SceneDetailDto, Error> {
  return useQuery({
    queryKey: sceneKeys.detail(propertyId ?? 0, sceneId ?? 0),
    queryFn: () => sceneService.getSceneForProperty(propertyId!, sceneId!),
    enabled: propertyId != null && propertyId > 0 && sceneId != null && sceneId > 0,
    staleTime: 60_000,
  });
}

export function useOwnerSceneExecutions(
  propertyId: number | null,
  params: SceneExecutionListParams = {}
): UseQueryResult<PageResponse<SceneExecutionSummaryDto>, Error> {
  return useQuery({
    queryKey: [
      ...sceneKeys.executions(propertyId ?? 0, params.sceneId),
      {
        page: params.page ?? 0,
        limit: params.limit ?? 20,
        status: params.status ?? null,
      },
    ],
    queryFn: () => sceneService.getSceneExecutionsForProperty(propertyId!, params),
    enabled: propertyId != null && propertyId > 0,
  });
}

export function useOwnerSceneExecution(
  propertyId: number | null,
  executionId: number | null
): UseQueryResult<SceneExecutionDto, Error> {
  return useQuery({
    queryKey: sceneKeys.execution(propertyId ?? 0, executionId ?? 0),
    queryFn: () => sceneService.getSceneExecutionForProperty(propertyId!, executionId!),
    enabled: propertyId != null && propertyId > 0 && executionId != null && executionId > 0,
  });
}

export function useSceneExecutionStatus(
  propertyId: number | null,
  sceneId: number | null,
  loadLatest = false
): UseQueryResult<SceneExecutionDto | undefined, Error> {
  return useQuery({
    queryKey: sceneKeys.executionStatus(propertyId ?? 0, sceneId ?? 0),
    queryFn: async () => {
      const page = await sceneService.getSceneExecutionsForProperty(propertyId!, {
        sceneId: sceneId!,
        page: 0,
        limit: 1,
      });
      const latest = page.content?.[0];
      return latest ? { ...latest, actions: [] } as SceneExecutionDto : undefined;
    },
    enabled: loadLatest && propertyId != null && propertyId > 0 && sceneId != null && sceneId > 0,
    staleTime: 5_000,
  });
}

export type SceneExecutionInput = number | { sceneId: number; propertyId?: number | null };

// Shared only for UI single-flight protection. Durable idempotency remains
// owned by the backend; this set is never used as authorization state.
const sceneExecutionFlights = new Set<number>();

export function clearSceneExecutionFlight(sceneId: number): void {
  sceneExecutionFlights.delete(sceneId);
}

function normalizeSceneInput(input: SceneExecutionInput, defaultPropertyId: number | null) {
  return {
    sceneId: typeof input === 'number' ? input : input.sceneId,
    propertyId: typeof input === 'number' ? defaultPropertyId : input.propertyId ?? defaultPropertyId,
  };
}

function isActiveExecution(status: SceneExecutionStatus | undefined): boolean {
  return status === 'PENDING' || status === 'RUNNING';
}

/** Executes one explicit scene intent without retries, queues, or replay. */
export function useExecuteScene(defaultPropertyId: number | null = null) {
  const queryClient = useQueryClient();

  const mutation = useMutation<SceneExecutionDto, Error, SceneExecutionInput>({
    mutationFn: async (input) => {
      const normalized = normalizeSceneInput(input, defaultPropertyId);
      const connectivityCheck = ensureOnlineForMutation(new OfflineCommandRejectedError(
        'Device is offline. Scene execution cancelled for physical safety.',
        'Device is offline. Scene execution cancelled for physical safety.'
      ));
      if (connectivityCheck) await connectivityCheck;
      // A new key is generated once, inside this mutation, for each
      // deliberate intent. Retries are disabled below.
      return sceneService.executeScene(normalized.sceneId, Crypto.randomUUID());
    },
    networkMode: 'always',
    retry: 0,
    gcTime: 0,
    onSuccess: (data, input) => {
      const normalized = normalizeSceneInput(input, defaultPropertyId);
      if (normalized.propertyId != null && normalized.propertyId > 0) {
        queryClient.setQueryData(sceneKeys.executionStatus(normalized.propertyId, normalized.sceneId), data);
        cacheSubmittedSceneExecution(queryClient, data);
        queryClient.invalidateQueries({ queryKey: sceneKeys.byProperty(normalized.propertyId), refetchType: 'all' });
        queryClient.invalidateQueries({ queryKey: ['owner', 'scenes'], refetchType: 'all' });
      }
      // Preserve M4's authoritative device refresh after an asynchronous
      // Scene execution is accepted by the backend.
      queryClient.invalidateQueries({ queryKey: ['owner', 'devices'], refetchType: 'all' });
      queryClient.invalidateQueries({
        predicate: (query) => Array.isArray(query.queryKey) && query.queryKey.includes('devices'),
      });
      clearSceneExecutionFlight(normalized.sceneId);
    },
    onError: (_error, input) => {
      const normalized = normalizeSceneInput(input, defaultPropertyId);
      clearSceneExecutionFlight(normalized.sceneId);
    },
    onSettled: (_data, _error, input) => {
      if (input) {
        const normalized = normalizeSceneInput(input, defaultPropertyId);
        clearSceneExecutionFlight(normalized.sceneId);
      }
    },
  });

  const isSceneBusy = useCallback(
    (input: SceneExecutionInput): boolean => {
      const normalized = normalizeSceneInput(input, defaultPropertyId);
      return sceneExecutionFlights.has(normalized.sceneId);
    },
    [defaultPropertyId]
  );

  const guardedMutate = useCallback<typeof mutation.mutate>(
    (input, options) => {
      const normalized = normalizeSceneInput(input, defaultPropertyId);
      if (isSceneBusy(input)) return;
      sceneExecutionFlights.add(normalized.sceneId);
      mutation.mutate(input, options);
    },
    [defaultPropertyId, isSceneBusy, mutation]
  );

  return { ...mutation, mutate: guardedMutate, isSceneBusy };
}

export function useCreateScene(propertyId: number | null) {
  const queryClient = useQueryClient();

  return useMutation<SceneDetailDto, Error, CreateSceneRequest>({
    mutationFn: (request: CreateSceneRequest) => sceneService.createScene(request),
    onSuccess: (created) => {
      if (propertyId != null && propertyId > 0) {
        queryClient.invalidateQueries({ queryKey: sceneKeys.byProperty(propertyId) });
        queryClient.setQueryData(sceneKeys.detail(propertyId, created.id), created);
      }
    },
  });
}

export function useUpdateScene(propertyId: number | null) {
  const queryClient = useQueryClient();

  return useMutation<SceneDetailDto, Error, { sceneId: number; request: UpdateSceneRequest }>({
    mutationFn: ({ sceneId, request }) => sceneService.updateScene(sceneId, request),
    onSuccess: (updated, { sceneId }) => {
      if (propertyId != null && propertyId > 0) {
        queryClient.invalidateQueries({ queryKey: sceneKeys.byProperty(propertyId) });
        queryClient.setQueryData(sceneKeys.detail(propertyId, sceneId), updated);
      }
    },
  });
}

export function useDeleteScene(propertyId: number | null) {
  const queryClient = useQueryClient();

  return useMutation<void, Error, number>({
    mutationFn: (sceneId: number) => sceneService.deleteScene(sceneId),
    onSuccess: (_, sceneId) => {
      if (propertyId != null && propertyId > 0) {
        queryClient.invalidateQueries({ queryKey: sceneKeys.byProperty(propertyId) });
        queryClient.removeQueries({ queryKey: sceneKeys.detail(propertyId, sceneId) });
      }
    },
  });
}
