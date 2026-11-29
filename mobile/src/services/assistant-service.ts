/**
 * Owner Assistant product facade.
 *
 * Mobile talks to Spring's Owner Assistant endpoints only.  The service keeps
 * conversation creation and turn submission separate because the server owns
 * the conversation identifier, expiry, property binding, and confirmation
 * state.  No provider or infrastructure endpoint is reachable from here.
 */
import { apiClient } from '../api/client';

export type AssistantPresentationType =
  | 'TEXT'
  | 'CLARIFICATION'
  | 'DEVICE_ACTION_PROPOSAL'
  | 'DEVICE_ACTION_RESULT'
  | 'SCHEDULE_PROPOSAL'
  | 'SCHEDULE_CREATED'
  | 'SCHEDULE_UPDATE_PROPOSAL'
  | 'SCHEDULE_UPDATED'
  | 'SCENE_RUN_PROPOSAL'
  | 'SCENE_RUN_RESULT'
  | 'AUTOMATION_PROPOSAL'
  | 'AUTOMATION_RESULT'
  | 'SCENE_PROPOSAL'
  | 'SCENE_CREATED'
  | 'WORKFLOW_PREVIEW'
  | 'WORKFLOW_PROGRESS'
  | 'WORKFLOW_RESULT'
  | 'RECOMMENDATION'
  | 'RECOMMENDATION_EXPLANATION'
  | 'NOW_INSIGHT'
  | 'NOW_EXPLANATION'
  | 'SAFE_ERROR'
  | 'CONTEXT_EXPIRED';

export interface AssistantPresentation {
  id: string;
  /** Unknown future Spring response types are preserved and rendered as safe text. */
  type: AssistantPresentationType | (string & {});
  message?: string;
  languageProfile?: string;
  intent?: string;
  evidenceCount?: number;
  chips?: { label: string; kind: string }[];
  options?: { id: string; label: string; detail?: string }[];
  deviceProposal?: Record<string, unknown>;
  deviceResult?: Record<string, unknown>;
  scheduleProposal?: Record<string, unknown>;
  scheduleCreated?: Record<string, unknown>;
  scheduleUpdate?: Record<string, unknown>;
  scheduleUpdateResult?: Record<string, unknown>;
  sceneProposal?: Record<string, unknown>;
  sceneCreated?: Record<string, unknown>;
  sceneRun?: Record<string, unknown>;
  sceneRunResult?: Record<string, unknown>;
  automationProposal?: Record<string, unknown>;
  automationResult?: Record<string, unknown>;
  workflow?: Record<string, unknown>;
  recommendation?: Record<string, unknown>;
  recommendations?: Record<string, unknown>[];
  now?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
}

export interface AssistantConversationState {
  conversationId: string;
  propertyId: string;
  propertyName?: string;
  languageProfile?: string;
  presentations: AssistantPresentation[];
  pendingProposal?: AssistantPresentation;
  contextChips?: { label: string; kind: string }[];
  status?: string;
  version?: number;
}

export interface AssistantTurnResponse {
  state: AssistantConversationState;
  response?: AssistantPresentation;
}

export interface AssistantMutationResult {
  status: string;
  presentation?: AssistantPresentation;
  state?: AssistantConversationState;
}

function unwrap<T>(value: T): T {
  if (value && typeof value === 'object' && 'data' in (value as object)) {
    const nested = (value as T & { data?: unknown }).data;
    return (nested === undefined ? value : nested) as T;
  }
  return value;
}

/**
 * The Assistant boundary is plain text, never HTML. Normalize only the small
 * set of character references that have appeared in owner-facing responses;
 * do not invoke an HTML parser or turn this into markup.
 */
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

/** Typed plan-step summary for the Owner card; never reconstructed from Assistant prose. */
export function workflowStepLines(value: Record<string, unknown>): string[] {
  if (!Array.isArray(value.steps)) return [];
  return value.steps.flatMap((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return [];
    const step = entry as Record<string, unknown>;
    const kind = step.stepType === 'SCHEDULE_MUTATION_STEP' ? 'Schedule' : step.stepType === 'DEVICE_ACTION_STEP' ? 'Device' : '';
    const action = typeof step.action === 'string' ? step.action.replaceAll('_', ' ') : '';
    const device = typeof step.deviceName === 'string' ? step.deviceName : '';
    const time = typeof step.localTime === 'string' ? step.localTime : '';
    const status = typeof step.status === 'string' ? step.status.replaceAll('_', ' ') : '';
    const fields = [kind, action, device, time, status].filter(Boolean);
    return fields.length ? [`${index + 1}. ${normalizeAssistantPlainText(fields.join(' · '))}`] : [];
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function normalizePresentation(value: unknown, index: number, ownerText?: string): AssistantPresentation | null {
  if (!isRecord(value)) return null;
  const raw = value as Record<string, unknown>;
  const type = typeof raw.type === 'string' ? raw.type : 'TEXT';
  const metadata = isRecord(raw.metadata) ? raw.metadata : undefined;
  const optionsValue = raw.options ?? metadata?.options;
  const chipsValue = raw.chips ?? metadata?.chips;
  return {
    ...(raw as unknown as AssistantPresentation),
    id: typeof raw.id === 'string' ? raw.id : `assistant-presentation-${index}`,
    type: type as AssistantPresentationType,
    message: typeof raw.message === 'string'
      ? normalizeAssistantPlainText(raw.message, ownerText)
      : typeof raw.text === 'string' ? normalizeAssistantPlainText(raw.text, ownerText) : undefined,
    languageProfile: typeof raw.languageProfile === 'string' ? raw.languageProfile : typeof metadata?.languageProfile === 'string' ? metadata.languageProfile : undefined,
    intent: typeof raw.intent === 'string' ? raw.intent : typeof metadata?.intent === 'string' ? metadata.intent : undefined,
    evidenceCount: typeof raw.evidenceCount === 'number' ? raw.evidenceCount : typeof metadata?.evidenceCount === 'number' ? metadata.evidenceCount : undefined,
    chips: Array.isArray(chipsValue) ? chipsValue.filter(isRecord).filter((chip) => typeof chip.label === 'string' && typeof chip.kind === 'string').map((chip) => ({ label: normalizeAssistantPlainText(chip.label as string, ownerText), kind: chip.kind as string })) : undefined,
    options: Array.isArray(optionsValue) ? optionsValue.filter(isRecord).filter((option) => typeof option.id === 'string' && typeof option.label === 'string').map((option) => ({ id: option.id as string, label: normalizeAssistantPlainText(option.label as string, ownerText), detail: typeof option.detail === 'string' ? normalizeAssistantPlainText(option.detail, ownerText) : undefined })) : undefined,
    metadata,
    ...(metadata?.deviceProposal && typeof metadata.deviceProposal === 'object' ? { deviceProposal: metadata.deviceProposal as Record<string, unknown> } : {}),
    ...(metadata?.deviceResult && typeof metadata.deviceResult === 'object' ? { deviceResult: metadata.deviceResult as Record<string, unknown> } : {}),
    ...(metadata?.scheduleProposal && typeof metadata.scheduleProposal === 'object' ? { scheduleProposal: metadata.scheduleProposal as Record<string, unknown> } : {}),
    ...(metadata?.scheduleCreated && typeof metadata.scheduleCreated === 'object' ? { scheduleCreated: metadata.scheduleCreated as Record<string, unknown> } : {}),
    ...(metadata?.scheduleUpdate && typeof metadata.scheduleUpdate === 'object' ? { scheduleUpdate: metadata.scheduleUpdate as Record<string, unknown> } : {}),
    ...(metadata?.scheduleUpdateResult && typeof metadata.scheduleUpdateResult === 'object' ? { scheduleUpdateResult: metadata.scheduleUpdateResult as Record<string, unknown> } : {}),
    ...(metadata?.sceneProposal && typeof metadata.sceneProposal === 'object' ? { sceneProposal: metadata.sceneProposal as Record<string, unknown> } : {}),
    ...(metadata?.sceneCreated && typeof metadata.sceneCreated === 'object' ? { sceneCreated: metadata.sceneCreated as Record<string, unknown> } : {}),
    ...(metadata?.sceneRun && typeof metadata.sceneRun === 'object' ? { sceneRun: metadata.sceneRun as Record<string, unknown> } : {}),
    ...(metadata?.sceneRunResult && typeof metadata.sceneRunResult === 'object' ? { sceneRunResult: metadata.sceneRunResult as Record<string, unknown> } : {}),
    ...(metadata?.automationProposal && typeof metadata.automationProposal === 'object' ? { automationProposal: metadata.automationProposal as Record<string, unknown> } : {}),
    ...(metadata?.automationResult && typeof metadata.automationResult === 'object' ? { automationResult: metadata.automationResult as Record<string, unknown> } : {}),
    ...(metadata?.workflow && typeof metadata.workflow === 'object' ? { workflow: metadata.workflow as Record<string, unknown> } : {}),
    ...(metadata?.recommendation && typeof metadata.recommendation === 'object' ? { recommendation: metadata.recommendation as Record<string, unknown> } : {}),
    ...(Array.isArray(metadata?.recommendations) ? { recommendations: metadata.recommendations.filter(isRecord) } : {}),
    ...(metadata?.now && typeof metadata.now === 'object' ? { now: metadata.now as Record<string, unknown> } : {}),
  };
}

function normalizeState(value: unknown, propertyId: number, ownerText?: string): AssistantConversationState {
  const raw = isRecord(value) ? value : {};
  const presentations = Array.isArray(raw.presentations)
    ? raw.presentations.map((item, index) => normalizePresentation(item, index, ownerText)).filter((item): item is AssistantPresentation => Boolean(item))
    : [];
  return {
    conversationId: typeof raw.conversationId === 'string' ? raw.conversationId : '',
    propertyId: typeof raw.propertyId === 'string' ? raw.propertyId : String(propertyId),
    propertyName: typeof raw.propertyName === 'string' ? raw.propertyName : undefined,
    languageProfile: typeof raw.languageProfile === 'string' ? raw.languageProfile : undefined,
    presentations,
    pendingProposal: normalizePresentation(raw.pendingProposal, presentations.length + 1, ownerText) ?? undefined,
    contextChips: Array.isArray(raw.contextChips) ? raw.contextChips.filter(isRecord).filter((chip) => typeof chip.label === 'string' && typeof chip.kind === 'string').map((chip) => ({ label: normalizeAssistantPlainText(chip.label as string), kind: chip.kind as string })) : undefined,
    status: typeof raw.status === 'string' ? raw.status : undefined,
    version: typeof raw.version === 'number' ? raw.version : undefined,
  };
}

const assistantRoot = (propertyId: number) => `/api/owner/properties/${encodeURIComponent(String(propertyId))}/assistant`;
const rememberedConversations = new Map<number, string>();

/**
 * Route changes may remount the screen, but the server remains authoritative.
 * This small process-local hint lets the next screen instance reload the same
 * server conversation without persisting sensitive conversation text locally.
 */
export function getRememberedAssistantConversation(propertyId: number): string | undefined {
  return rememberedConversations.get(propertyId);
}

export class AssistantService {
  async createConversation(propertyId: number): Promise<AssistantConversationState> {
    const payload = unwrap(await apiClient.post<unknown>(`${assistantRoot(propertyId)}/conversations`, {}));
    const state = normalizeState(payload, propertyId);
    if (state.conversationId) rememberedConversations.set(propertyId, state.conversationId);
    return state;
  }

  async getState(propertyId: number, conversationId: string): Promise<AssistantConversationState> {
    const payload = unwrap(await apiClient.get<unknown>(`${assistantRoot(propertyId)}/conversations/${encodeURIComponent(conversationId)}`));
    const state = normalizeState(payload, propertyId);
    if (state.conversationId) rememberedConversations.set(propertyId, state.conversationId);
    return state;
  }

  async sendTurn(propertyId: number, conversationId: string, text: string): Promise<AssistantTurnResponse> {
    const payload = unwrap(await apiClient.post<unknown>(`${assistantRoot(propertyId)}/conversations/${encodeURIComponent(conversationId)}/turns`, { text }));
    const raw = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
    const state = normalizeState(raw.state ?? raw, propertyId, text);
    if (state.conversationId) rememberedConversations.set(propertyId, state.conversationId);
    return {
      state,
      response: normalizePresentation(raw.response, state.presentations.length + 1, text) ?? undefined,
    };
  }

  async confirmProposal(propertyId: number, conversationId: string, proposalId: string): Promise<AssistantMutationResult> {
    return this.mutateProposal(propertyId, conversationId, proposalId, 'confirm');
  }

  async cancelProposal(propertyId: number, conversationId: string, proposalId: string): Promise<AssistantMutationResult> {
    return this.mutateProposal(propertyId, conversationId, proposalId, 'cancel');
  }

  private async mutateProposal(propertyId: number, conversationId: string, proposalId: string, action: 'confirm' | 'cancel'): Promise<AssistantMutationResult> {
    const payload = unwrap(await apiClient.post<unknown>(`${assistantRoot(propertyId)}/proposals/${encodeURIComponent(proposalId)}/${action}`, { conversationId }));
    const raw = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
    return {
      status: typeof raw.status === 'string' ? raw.status : 'UNKNOWN',
      presentation: normalizePresentation(raw.presentation, 0) ?? undefined,
      state: raw.state ? normalizeState(raw.state, propertyId) : undefined,
    };
  }
}

export const assistantService = new AssistantService();
