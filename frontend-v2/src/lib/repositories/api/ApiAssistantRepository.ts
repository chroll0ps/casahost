import { apiFetch, extractApiData } from '@/lib/api/client';
import {
  AssistantConversationState,
  AssistantCreateConversationResponse,
  AssistantMutationResult,
  AssistantPresentation,
  AssistantScheduleEvidence,
  AssistantTurnRequest,
  AssistantTurnResponse,
} from '@/types/assistant';
import { IAssistantRepository } from '../interfaces';

const base = (propertyId: string) => `/api/owner/properties/${encodeURIComponent(propertyId)}/assistant`;

/** Keep Assistant content as plain text. This bounded entity mapping repairs
 * common escaped spacing/punctuation without parsing or injecting HTML. */
export function normalizeAssistantPlainText(value: string, ownerText?: string): string {
  const entities: Record<string, string> = {
    '&#x20;': ' ',
    '&#32;': ' ',
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
  };
  const preserved = new Map<string, number>();
  for (const entity of ownerText?.match(/&#x20;|&#32;|&amp;|&lt;|&gt;/gi) ?? []) {
    const key = entity.toLowerCase();
    preserved.set(key, (preserved.get(key) ?? 0) + 1);
  }
  return value.replace(/&#x20;|&#32;|&amp;|&lt;|&gt;/gi, (entity) => {
    const key = entity.toLowerCase();
    const remaining = preserved.get(key) ?? 0;
    if (remaining > 0) {
      preserved.set(key, remaining - 1);
      return entity;
    }
    return entities[key] ?? entity;
  }).trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function normalizeWorkflow(value: unknown): AssistantPresentation['workflow'] | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  const steps = Array.isArray(raw.steps) ? raw.steps.map((step, index) => {
    const item = (step && typeof step === 'object' ? step : {}) as Record<string, unknown>;
    const action = typeof item.action === 'string' ? item.action.replaceAll('_', ' ') : '';
    const device = typeof item.deviceName === 'string' ? item.deviceName : '';
    const kind = item.stepType === 'SCHEDULE_MUTATION_STEP' ? 'Schedule' : item.stepType === 'DEVICE_ACTION_STEP' ? 'Device' : '';
    const localTime = typeof item.localTime === 'string' ? item.localTime : '';
    const fallbackLabel = [kind ? `${kind}:` : '', action, device, localTime ? `· ${localTime}` : ''].filter(Boolean).join(' ').trim();
    return {
      stepId: typeof item.stepId === 'string' ? item.stepId : `step-${index + 1}`,
      label: normalizeAssistantPlainText(typeof item.label === 'string' ? item.label : fallbackLabel || `Step ${index + 1}`),
      status: typeof item.status === 'string' ? item.status as NonNullable<AssistantPresentation['workflow']>['steps'][number]['status'] : 'PENDING',
      detail: typeof item.detail === 'string' ? item.detail : undefined,
    };
  }) : [];
  return {
    workflowId: typeof raw.workflowId === 'string' ? raw.workflowId : '',
    proposalId: typeof raw.proposalId === 'string' ? raw.proposalId : undefined,
    title: typeof raw.title === 'string' ? raw.title : 'CASAHOST workflow',
    status: typeof raw.status === 'string' ? raw.status : undefined,
    confirmationState: raw.confirmationState as NonNullable<AssistantPresentation['workflow']>['confirmationState'],
    steps,
  };
}

function normalizePresentation(value: unknown, index: number, ownerText?: string): AssistantPresentation | null {
  if (!isRecord(value)) return null;
  const raw = value as Record<string, unknown>;
  const type = typeof raw.type === 'string' ? raw.type : typeof raw.responseType === 'string' ? raw.responseType : 'TEXT';
  const metadata = isRecord(raw.metadata) ? raw.metadata : {};
  const optionsValue = raw.options ?? metadata.options;
  const chipsValue = raw.chips ?? metadata.chips;
  const scheduleEvidence = normalizeScheduleEvidence(metadata);
  return {
    ...(raw as unknown as AssistantPresentation),
    id: typeof raw.id === 'string' ? raw.id : `presentation-${index}`,
    type: type as AssistantPresentation['type'],
    message: typeof raw.message === 'string' ? normalizeAssistantPlainText(raw.message, ownerText) : typeof raw.text === 'string' ? normalizeAssistantPlainText(raw.text, ownerText) : undefined,
    languageProfile: typeof raw.languageProfile === 'string' ? raw.languageProfile as AssistantPresentation['languageProfile'] : typeof metadata.languageProfile === 'string' ? metadata.languageProfile as AssistantPresentation['languageProfile'] : undefined,
    intent: typeof raw.intent === 'string' ? raw.intent : typeof metadata.intent === 'string' ? metadata.intent : undefined,
    evidenceCount: typeof raw.evidenceCount === 'number' ? raw.evidenceCount : typeof metadata.evidenceCount === 'number' ? metadata.evidenceCount : undefined,
    chips: Array.isArray(chipsValue) ? chipsValue.filter(isRecord).filter((chip) => typeof chip.label === 'string' && typeof chip.kind === 'string').map((chip) => ({ label: normalizeAssistantPlainText(chip.label as string, ownerText), kind: chip.kind as NonNullable<AssistantPresentation['chips']>[number]['kind'] })) : undefined,
    options: Array.isArray(optionsValue) ? optionsValue.filter(isRecord).filter((option) => typeof option.id === 'string' && typeof option.label === 'string').map((option) => ({ id: option.id as string, label: normalizeAssistantPlainText(option.label as string, ownerText), detail: typeof option.detail === 'string' ? normalizeAssistantPlainText(option.detail, ownerText) : undefined })) : undefined,
    // Spring's owner boundary keeps rich fields inside its safe metadata
    // envelope. Normalize them once here so components remain presentation-
    // contract driven and never infer UI from prose.
    ...(metadata.deviceProposal ? { deviceProposal: metadata.deviceProposal as AssistantPresentation['deviceProposal'] } : {}),
    ...(metadata.deviceResult ? { deviceResult: metadata.deviceResult as AssistantPresentation['deviceResult'] } : {}),
    ...(metadata.scheduleProposal ? { scheduleProposal: metadata.scheduleProposal as AssistantPresentation['scheduleProposal'] } : {}),
    ...(metadata.scheduleCreated ? { scheduleCreated: metadata.scheduleCreated as AssistantPresentation['scheduleCreated'] } : {}),
    ...(metadata.scheduleUpdate ? { scheduleUpdate: metadata.scheduleUpdate as AssistantPresentation['scheduleUpdate'] } : {}),
    ...(metadata.scheduleUpdateResult ? { scheduleUpdateResult: metadata.scheduleUpdateResult as AssistantPresentation['scheduleUpdateResult'] } : {}),
    ...(metadata.sceneProposal ? { sceneProposal: metadata.sceneProposal as AssistantPresentation['sceneProposal'] } : {}),
    ...(metadata.sceneCreated ? { sceneCreated: metadata.sceneCreated as AssistantPresentation['sceneCreated'] } : {}),
    ...(metadata.sceneRun ? { sceneRun: metadata.sceneRun as AssistantPresentation['sceneRun'] } : {}),
    ...(metadata.sceneRunResult ? { sceneRunResult: metadata.sceneRunResult as AssistantPresentation['sceneRunResult'] } : {}),
    ...(metadata.automationProposal ? { automationProposal: metadata.automationProposal as AssistantPresentation['automationProposal'] } : {}),
    ...(metadata.automationResult ? { automationResult: metadata.automationResult as AssistantPresentation['automationResult'] } : {}),
    ...(metadata.workflow ? { workflow: normalizeWorkflow(metadata.workflow) } : {}),
    ...(metadata.recommendation ? { recommendation: metadata.recommendation as AssistantPresentation['recommendation'] } : {}),
    ...(metadata.recommendations ? { recommendations: metadata.recommendations as AssistantPresentation['recommendations'] } : {}),
    ...(scheduleEvidence ? { scheduleEvidence } : {}),
  };
}

function normalizeScheduleEvidence(metadata: Record<string, unknown>): AssistantScheduleEvidence[] | undefined {
  if (metadata.tool !== 'list_schedules' || !Array.isArray(metadata.data)) return undefined;
  const values = metadata.data.flatMap((item): AssistantScheduleEvidence[] => {
    if (!item || typeof item !== 'object') return [];
    const raw = item as Record<string, unknown>;
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    if (!name) return [];
    return [{
      name,
      sceneName: typeof raw.scene === 'string' && raw.scene ? raw.scene : undefined,
      action: typeof raw.actionSummary === 'string' && raw.actionSummary ? raw.actionSummary : undefined,
      localTime: typeof raw.localTime === 'string' && raw.localTime ? raw.localTime : undefined,
      timezone: typeof raw.timezone === 'string' && raw.timezone ? raw.timezone : undefined,
      recurrenceType: typeof raw.recurrence === 'string' && raw.recurrence ? raw.recurrence : undefined,
      daysOfWeek: Array.isArray(raw.daysOfWeek) ? raw.daysOfWeek.filter((day): day is string => typeof day === 'string') : undefined,
      enabled: typeof raw.enabled === 'boolean' ? raw.enabled : undefined,
    }];
  });
  return values;
}

function normalizeState(value: unknown, propertyId: string, ownerText?: string): AssistantConversationState {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const presentations = Array.isArray(raw.presentations)
    ? raw.presentations.map((item, index) => normalizePresentation(item, index, ownerText)).filter((item): item is AssistantPresentation => Boolean(item))
    : [];
  return {
    ...(raw as unknown as AssistantConversationState),
    conversationId: typeof raw.conversationId === 'string' ? raw.conversationId : '',
    propertyId: typeof raw.propertyId === 'string' ? raw.propertyId : propertyId,
    presentations,
    pendingProposal: raw.pendingProposal ? normalizePresentation(raw.pendingProposal, presentations.length + 1, ownerText) ?? undefined : undefined,
  };
}

export class ApiAssistantRepository implements IAssistantRepository {
  async createConversation(propertyId: string): Promise<AssistantCreateConversationResponse> {
    const body = await apiFetch<unknown>(`${base(propertyId)}/conversations`, { method: 'POST', body: JSON.stringify({}) });
    const data = extractApiData<Record<string, unknown>>(body) ?? {};
    return {
      conversationId: typeof data.conversationId === 'string' ? data.conversationId : '',
      propertyId: typeof data.propertyId === 'string' ? data.propertyId : propertyId,
      propertyName: typeof data.propertyName === 'string' ? data.propertyName : undefined,
      languageProfile: typeof data.languageProfile === 'string' ? data.languageProfile as AssistantCreateConversationResponse['languageProfile'] : undefined,
      presentations: Array.isArray(data.presentations) ? data.presentations.map((item, index) => normalizePresentation(item, index)).filter((item): item is AssistantPresentation => Boolean(item)) : [],
    };
  }

  async getState(propertyId: string, conversationId: string): Promise<AssistantConversationState> {
    const body = await apiFetch<unknown>(`${base(propertyId)}/conversations/${encodeURIComponent(conversationId)}`);
    return normalizeState(extractApiData(body), propertyId);
  }

  async sendTurn(propertyId: string, conversationId: string, request: AssistantTurnRequest): Promise<AssistantTurnResponse> {
    const body = await apiFetch<unknown>(`${base(propertyId)}/conversations/${encodeURIComponent(conversationId)}/turns`, {
      method: 'POST',
      body: JSON.stringify({ text: request.text }),
    });
    const data = extractApiData<Record<string, unknown>>(body) ?? {};
    const state = normalizeState(data.state ?? data, propertyId, request.text);
    const response = normalizePresentation(data.response, state.presentations.length, request.text);
    return { ...state, response: response ?? undefined };
  }

  async confirmProposal(propertyId: string, conversationId: string, proposalId: string): Promise<AssistantMutationResult> {
    const body = await apiFetch<unknown>(`${base(propertyId)}/proposals/${encodeURIComponent(proposalId)}/confirm`, {
      method: 'POST',
      body: JSON.stringify({ conversationId }),
    });
    const data = (extractApiData(body) ?? {}) as Record<string, unknown>;
    return {
      status: typeof data.status === 'string' ? data.status : 'UNKNOWN',
      presentation: normalizePresentation(data.presentation, 0) ?? undefined,
      state: data.state ? normalizeState(data.state, propertyId) : undefined,
    };
  }

  async cancelProposal(propertyId: string, conversationId: string, proposalId: string): Promise<AssistantMutationResult> {
    const body = await apiFetch<unknown>(`${base(propertyId)}/proposals/${encodeURIComponent(proposalId)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ conversationId }),
    });
    const data = (extractApiData(body) ?? {}) as Record<string, unknown>;
    return {
      status: typeof data.status === 'string' ? data.status : 'UNKNOWN',
      presentation: normalizePresentation(data.presentation, 0) ?? undefined,
      state: data.state ? normalizeState(data.state, propertyId) : undefined,
    };
  }
}
