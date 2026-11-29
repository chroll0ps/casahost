'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { services } from '@/lib/services';
import { CreateRuleRequest, Rule, RuleFilters, UpdateRuleRequest } from '@/types/rule';
import { ruleKeys } from '@/lib/realtime/realtime-cache-updaters';
import { notifyOwner } from '@/components/owner/OwnerNotifications';

export function useRules(params: RuleFilters = {}) {
  return useQuery<Rule[]>({ queryKey: ruleKeys.list(params), queryFn: () => services.ruleRepository.list(params) });
}

export function useRule(id: string) {
  return useQuery<Rule>({ queryKey: ruleKeys.detail(id), queryFn: () => services.ruleRepository.get(id), enabled: Boolean(id), retry: false, refetchOnWindowFocus: true });
}

export function useCreateRule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: CreateRuleRequest) => services.ruleRepository.create(request),
    onSuccess: (rule) => {
      queryClient.setQueryData(ruleKeys.detail(rule.id), rule);
      queryClient.invalidateQueries({ queryKey: ruleKeys.all });
      notifyOwner({ tone: 'success', title: 'Automation created', message: 'Your automation is ready to respond to your home.' });
    },
  });
}

export function useUpdateRule(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: UpdateRuleRequest) => services.ruleRepository.update(id, request),
    onSuccess: (rule) => {
      queryClient.setQueryData(ruleKeys.detail(rule.id), rule);
      queryClient.invalidateQueries({ queryKey: ruleKeys.all });
      notifyOwner({ tone: 'success', title: 'Automation updated', message: 'Your automation changes were saved.' });
    },
  });
}

export function useArchiveRule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => services.ruleRepository.archive(id),
    onSuccess: (_data, id) => {
      queryClient.removeQueries({ queryKey: ruleKeys.detail(id) });
      queryClient.invalidateQueries({ queryKey: ruleKeys.all });
      notifyOwner({ tone: 'success', title: 'Automation archived', message: 'The automation has been removed from your library.' });
    },
  });
}
