'use client';

import React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { services } from '@/lib/services';
import { AssistantConversationState, AssistantTurnResponse } from '@/types/assistant';

export const assistantKeys = {
  all: ['assistant'] as const,
  state: (propertyId: string, conversationId: string) => [...assistantKeys.all, 'state', propertyId, conversationId] as const,
};

export function useAssistantConversation(propertyId?: string) {
  const queryClient = useQueryClient();
  const activePropertyRef = React.useRef(propertyId);
  React.useEffect(() => {
    activePropertyRef.current = propertyId;
  }, [propertyId]);
  const conversation = useMutation({
    mutationFn: () => {
      if (!propertyId) throw new Error('An authorized property is required before starting an Assistant conversation.');
      return services.assistantRepository.createConversation(propertyId);
    },
    onSuccess: (created) => {
      if (activePropertyRef.current !== propertyId) return;
      queryClient.setQueryData<AssistantConversationState>(assistantKeys.state(propertyId!, created.conversationId), {
        conversationId: created.conversationId,
        propertyId: created.propertyId,
        propertyName: created.propertyName,
        languageProfile: created.languageProfile,
        presentations: created.presentations ?? [],
        status: 'READY',
      });
    },
  });
  const [conversationId, setConversationId] = usePersistedConversation(propertyId);
  const state = useQuery({
    queryKey: assistantKeys.state(propertyId ?? '', conversationId ?? ''),
    queryFn: () => services.assistantRepository.getState(propertyId!, conversationId!),
    enabled: Boolean(propertyId && conversationId),
    staleTime: 10_000,
    retry: false,
  });
  const sendTurn = useMutation<AssistantTurnResponse, Error, string>({
    mutationFn: async (text) => {
      if (!propertyId) throw new Error('An authorized property is required before sending an Assistant request.');
      let activeId = conversationId;
      if (!activeId) {
        const created = await services.assistantRepository.createConversation(propertyId);
        activeId = created.conversationId;
        setConversationId(activeId);
      }
      return services.assistantRepository.sendTurn(propertyId, activeId, { text, conversationId: activeId });
    },
    onSuccess: (next) => {
      // A property switch can happen while the request is in flight. Never
      // let a late response repopulate the newly selected property's UI.
      if (activePropertyRef.current !== propertyId || next.propertyId !== propertyId) return;
      setConversationId(next.conversationId);
      queryClient.setQueryData(assistantKeys.state(propertyId!, next.conversationId), next);
    },
  });
  const confirm = useMutation({
    mutationFn: ({ proposalId }: { proposalId: string }) => services.assistantRepository.confirmProposal(propertyId!, conversationId!, proposalId),
    onSuccess: (result) => {
      if (activePropertyRef.current !== propertyId) return;
      if (result.state) queryClient.setQueryData(assistantKeys.state(propertyId!, conversationId!), result.state);
    },
  });
  const cancel = useMutation({
    mutationFn: ({ proposalId }: { proposalId: string }) => services.assistantRepository.cancelProposal(propertyId!, conversationId!, proposalId),
    onSuccess: (result) => {
      if (activePropertyRef.current !== propertyId) return;
      if (result.state) queryClient.setQueryData(assistantKeys.state(propertyId!, conversationId!), result.state);
    },
  });
  return { conversationId, setConversationId, state, createConversation: conversation, sendTurn, confirm, cancel };
}

function usePersistedConversation(propertyId?: string): [string | undefined, (value: string) => void] {
  const [value, setValue] = React.useState<string>();
  const previousProperty = React.useRef<string | undefined>(undefined);
  React.useEffect(() => {
    if (!propertyId || typeof window === 'undefined') return;
    if (previousProperty.current && previousProperty.current !== propertyId) {
      // A property switch must not carry a pending assistant context or
      // proposal across scopes. The server remains the authority; this only
      // removes the browser's resumable conversation hint.
      window.sessionStorage.removeItem(`casahost-assistant-conversation:${previousProperty.current}`);
      setValue(undefined);
    }
    previousProperty.current = propertyId;
    setValue(window.sessionStorage.getItem(`casahost-assistant-conversation:${propertyId}`) ?? undefined);
  }, [propertyId]);
  const set = (next: string) => {
    setValue(next);
    if (typeof window !== 'undefined' && propertyId) window.sessionStorage.setItem(`casahost-assistant-conversation:${propertyId}`, next);
  };
  return [value, set];
}
