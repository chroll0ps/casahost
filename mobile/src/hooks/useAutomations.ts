/** TanStack Query hooks for the property-scoped Owner Automation directory. */
import { useMutation, useQuery, useQueryClient, UseQueryResult } from '@tanstack/react-query';
import { useCallback } from 'react';
import { ensureOnlineForMutation } from '../network/connectivity';
import { OfflineCommandRejectedError } from '../api/critical-mutation';
import { automationService } from '../services/automation-service';
import { automationKeys } from '../state/automation-keys';
import {
  AutomationDetailDto,
  AutomationExecutionPage,
  AutomationSummaryDto,
  CreateAutomationRequest,
  UpdateAutomationRequest,
} from '../types/automation';

export { automationKeys } from '../state/automation-keys';

export function useOwnerAutomations(propertyId: number | null): UseQueryResult<AutomationSummaryDto[], Error> {
  return useQuery({
    queryKey: automationKeys.byProperty(propertyId ?? 0),
    queryFn: () => automationService.getAutomationsForProperty(propertyId!),
    enabled: propertyId != null && propertyId > 0,
    staleTime: 60_000,
  });
}

export function useOwnerAutomation(propertyId: number | null, automationId: number | null): UseQueryResult<AutomationDetailDto, Error> {
  return useQuery({
    queryKey: automationKeys.detail(propertyId ?? 0, automationId ?? 0),
    queryFn: () => automationService.getAutomationForProperty(propertyId!, automationId!),
    enabled: propertyId != null && propertyId > 0 && automationId != null && automationId > 0,
    staleTime: 60_000,
  });
}

export function useOwnerAutomationExecutions(
  propertyId: number | null,
  automationId?: number | null,
): UseQueryResult<AutomationExecutionPage, Error> {
  return useQuery({
    queryKey: [...automationKeys.executions(propertyId ?? 0, automationId ?? undefined), { page: 0, limit: 5 }],
    queryFn: () => automationService.getExecutionsForProperty(propertyId!, {
      automationId: automationId ?? undefined,
      page: 0,
      limit: 5,
    }),
    enabled: propertyId != null && propertyId > 0,
  });
}

/** Lifecycle mutation uses the existing versioned PUT contract with no retry/replay. */
export function useUpdateAutomation(propertyId: number | null) {
  const queryClient = useQueryClient();
  const mutation = useMutation<AutomationDetailDto, Error, { automationId: number; enabled: boolean }>({
    mutationFn: async ({ automationId, enabled }) => {
      const connectivityCheck = ensureOnlineForMutation(new OfflineCommandRejectedError(
        'You are offline. This automation was not changed.',
        'You are offline. This automation was not changed.'
      ));
      if (connectivityCheck) await connectivityCheck;
      // Reuse the property-scoped detail already rendered by the directory or
      // detail screen. The versioned PUT remains authoritative and a 409
      // response still gives the caller the safe stale-data recovery path.
      const cached = queryClient.getQueryData<AutomationDetailDto>(
        automationKeys.detail(propertyId!, automationId)
      );
      const hasToggleFields = (value: AutomationDetailDto | undefined): value is AutomationDetailDto => Boolean(
        value &&
        value.version != null &&
        value.sceneId != null &&
        value.sourceDeviceId != null &&
        value.triggerType &&
        value.sourceField &&
        value.comparisonOperator
      );
      const cachedSummary = queryClient
        .getQueriesData<AutomationSummaryDto[]>({ queryKey: automationKeys.byProperty(propertyId!) })
        // The property key is a prefix of both directory and detail queries.
        // Only directory-shaped cache entries can be searched as arrays;
        // detail entries are objects and must never make a toggle throw before
        // the PUT is dispatched.
        .map(([, data]) => (Array.isArray(data)
          ? data.find((automation) => automation.id === automationId)
          : undefined))
        .find((automation): automation is AutomationSummaryDto => Boolean(automation));
      // A list row is reusable for a versioned write only when it includes
      // the authoritative freshness marker. Partial/legacy cached rows fall
      // back to the detail query to avoid stale updates.
      const reusableSummary = cachedSummary?.updatedAt ? cachedSummary : undefined;
      const current = hasToggleFields(cached)
        ? cached
        : hasToggleFields(reusableSummary)
          ? reusableSummary
          : await automationService.getAutomationForProperty(propertyId!, automationId);
      if (current.version == null || current.sceneId == null || current.sourceDeviceId == null || !current.triggerType || !current.sourceField || !current.comparisonOperator) {
        throw new Error('This automation cannot be updated right now.');
      }
      return automationService.updateAutomation(automationId, {
        propertyId: current.propertyId,
        sceneId: current.sceneId,
        sourceDeviceId: current.sourceDeviceId,
        name: current.name,
        description: current.description ?? null,
        iconKey: current.iconKey ?? null,
        enabled,
        triggerType: current.triggerType,
        sourceField: current.sourceField,
        comparisonOperator: current.comparisonOperator,
        comparisonValue: current.comparisonValue,
        resetValue: current.resetValue,
        conditionTree: current.conditionTree,
        cooldownSeconds: current.cooldownSeconds ?? 0,
        version: current.version,
      });
    },
    networkMode: 'always',
    retry: 0,
    gcTime: 0,
    onSuccess: (updated) => {
      if (propertyId == null) return;
      queryClient.setQueryData(automationKeys.detail(propertyId, updated.id), updated);
      // The PUT response is authoritative. Patch the visible directory from
      // that response immediately, then keep the background refetch as the
      // normal reconciliation path for any server-side changes.
      queryClient.setQueryData<AutomationSummaryDto[]>(automationKeys.byProperty(propertyId), (current) =>
        current?.map((automation) => automation.id === updated.id
          ? { ...automation, ...updated }
          : automation)
      );
      queryClient.invalidateQueries({ queryKey: automationKeys.byProperty(propertyId) });
    },
  });

  const mutateToggle = useCallback(
    (automationId: number, enabled: boolean, options?: Parameters<typeof mutation.mutate>[1]) => {
      if (propertyId == null || propertyId <= 0) return;
      mutation.mutate({ automationId, enabled }, options);
    },
    [mutation, propertyId]
  );

  return { ...mutation, mutateToggle };
}

/** Create and full-form update mutations. These are online-only, single-shot writes. */
export function useCreateAutomation(propertyId: number | null) {
  const queryClient = useQueryClient();
  return useMutation<AutomationDetailDto, Error, CreateAutomationRequest>({
    mutationFn: async (request) => {
      if (propertyId == null || request.propertyId !== propertyId) throw new Error('Choose the selected property before saving.');
      const connectivityCheck = ensureOnlineForMutation(new OfflineCommandRejectedError(
        'You are offline. This automation was not saved.',
        'You are offline. This automation was not saved.'
      ));
      if (connectivityCheck) await connectivityCheck;
      return automationService.createAutomation(request);
    },
    networkMode: 'always',
    retry: 0,
    gcTime: 0,
    onSuccess: (created) => {
      if (propertyId == null) return;
      queryClient.invalidateQueries({ queryKey: automationKeys.byProperty(propertyId) });
      queryClient.setQueryData(automationKeys.detail(propertyId, created.id), created);
    },
  });
}

export function useSaveAutomation(propertyId: number | null, automationId: number | null) {
  const queryClient = useQueryClient();
  return useMutation<AutomationDetailDto, Error, UpdateAutomationRequest>({
    mutationFn: async (request) => {
      if (propertyId == null || automationId == null || request.propertyId !== propertyId) throw new Error('Choose the selected property before saving.');
      const connectivityCheck = ensureOnlineForMutation(new OfflineCommandRejectedError(
        'You are offline. This automation was not saved.',
        'You are offline. This automation was not saved.'
      ));
      if (connectivityCheck) await connectivityCheck;
      return automationService.updateAutomation(automationId, request);
    },
    networkMode: 'always',
    retry: 0,
    gcTime: 0,
    onSuccess: (updated) => {
      if (propertyId == null) return;
      queryClient.setQueryData(automationKeys.detail(propertyId, updated.id), updated);
      queryClient.invalidateQueries({ queryKey: automationKeys.byProperty(propertyId) });
    },
  });
}

export function useDeleteAutomation(propertyId: number | null) {
  const queryClient = useQueryClient();
  return useMutation<void, Error, number>({
    mutationFn: async (automationId: number) => {
      const connectivityCheck = ensureOnlineForMutation(new OfflineCommandRejectedError(
        'You are offline. This automation was not deleted.',
        'You are offline. This automation was not deleted.'
      ));
      if (connectivityCheck) await connectivityCheck;
      return automationService.deleteAutomation(automationId);
    },
    networkMode: 'always',
    retry: 0,
    gcTime: 0,
    onSuccess: (_, automationId) => {
      if (propertyId == null) return;
      queryClient.setQueryData<AutomationSummaryDto[]>(
        automationKeys.byProperty(propertyId),
        (current) => current?.filter((automation) => automation.id !== automationId)
      );
      queryClient.removeQueries({ queryKey: automationKeys.detail(propertyId, automationId) });
      queryClient.invalidateQueries({ queryKey: automationKeys.byProperty(propertyId) });
    },
  });
}
