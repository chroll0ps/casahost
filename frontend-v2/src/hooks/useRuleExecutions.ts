'use client';

import { useQuery } from '@tanstack/react-query';
import { services } from '@/lib/services';
import { RuleExecution, RuleExecutionHistoryPage, RuleExecutionHistoryParams } from '@/types/rule';
import { ruleExecutionKeys } from '@/lib/realtime/realtime-cache-updaters';

export function useRuleExecutionHistory(params: RuleExecutionHistoryParams = {}) {
  return useQuery<RuleExecutionHistoryPage>({ queryKey: ruleExecutionKeys.history(params), queryFn: () => services.ruleExecutionRepository.list(params) });
}

export function useRuleExecution(id: string) {
  return useQuery<RuleExecution>({ queryKey: ruleExecutionKeys.detail(id), queryFn: () => services.ruleExecutionRepository.get(id), enabled: Boolean(id), retry: false, refetchOnWindowFocus: true });
}
