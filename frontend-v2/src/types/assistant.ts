export type AssistantLanguageProfile =
  | 'DARIJA_ARABIC'
  | 'DARIJA_LATIN'
  | 'DARIJA_MIXED_FRENCH'
  | 'ARABIC'
  | 'FRENCH'
  | 'ENGLISH'
  | 'UNKNOWN';

export type AssistantPresentationType =
  | 'TEXT'
  | 'CLARIFICATION'
  | 'DEVICE_ACTION_PROPOSAL'
  | 'DEVICE_ACTION_PENDING'
  | 'DEVICE_ACTION_RESULT'
  | 'SCHEDULE_PROPOSAL'
  | 'SCHEDULE_CREATED'
  | 'SCHEDULE_UPDATE_PROPOSAL'
  | 'SCHEDULE_UPDATED'
  | 'SCENE_PROPOSAL'
  | 'SCENE_CREATED'
  | 'SCENE_RUN_PROPOSAL'
  | 'SCENE_RUN_RESULT'
  | 'AUTOMATION_PROPOSAL'
  | 'AUTOMATION_RESULT'
  | 'WORKFLOW_PREVIEW'
  | 'WORKFLOW_PROGRESS'
  | 'WORKFLOW_RESULT'
  | 'RECOMMENDATION'
  | 'RECOMMENDATION_EXPLANATION'
  | 'NOW_INSIGHT'
  | 'NOW_EXPLANATION'
  | 'SAFE_ERROR'
  | 'CONTEXT_EXPIRED'
  /** Future Spring blocks remain identifiable while clients render their safe text fallback. */
  | (string & {});

export type AssistantProposalState = 'PENDING_CONFIRMATION' | 'CONFIRMED' | 'CANCELLED' | 'EXPIRED' | 'COMPLETED';

export interface AssistantContextChip {
  label: string;
  kind: 'PROPERTY' | 'ROOM' | 'DEVICE' | 'SCHEDULE' | 'SCENE' | 'RECOMMENDATION' | 'WORKFLOW';
}

export interface AssistantDeviceProposal {
  proposalId: string;
  propertyName?: string;
  roomName?: string;
  deviceName: string;
  action: string;
  value?: string | number;
  expiresAt?: string;
  confirmationState: AssistantProposalState;
}

export interface AssistantScheduleProposal {
  proposalId: string;
  propertyName?: string;
  deviceName: string;
  action: string;
  value?: string | number;
  recurrence: string;
  localTime: string;
  timezone: string;
  expiresAt?: string;
  confirmationState: AssistantProposalState;
}

export interface AssistantScheduleUpdateProposal {
  proposalId: string;
  scheduleReference: string;
  localTime: string;
  expectedVersion: string;
  expiresAt: string;
  confirmationState: AssistantProposalState;
}

export interface AssistantScheduleUpdateResult {
  proposalId: string;
  status: string;
  scheduleReference?: string;
  version?: number;
}

export interface AssistantSceneAction {
  deviceName: string;
  roomName?: string;
  action: string;
  value?: string | number;
}

export interface AssistantSceneProposal {
  proposalId: string;
  propertyName?: string;
  sceneName: string;
  actions: AssistantSceneAction[];
  expiresAt?: string;
  confirmationState: AssistantProposalState;
}

export interface AssistantSceneRunProposal {
  proposalId: string;
  sceneReference: string;
  sceneName: string;
  risk: string;
  expiresAt: string;
  confirmationState: AssistantProposalState;
}

export interface AssistantSceneRunResult {
  sceneReference?: string;
  executionId?: number;
  status: string;
}

export interface AssistantAutomationProposal {
  proposalId: string;
  action: 'CREATE' | 'UPDATE' | 'ENABLE' | 'DISABLE' | 'DELETE';
  automationReference?: string;
  name?: string;
  expiresAt: string;
  confirmationState: AssistantProposalState;
}

export interface AssistantAutomationResult {
  proposalId: string;
  status: string;
  automationReference?: string;
  version?: number;
}

export interface AssistantWorkflowStep {
  stepId: string;
  label: string;
  status: 'PENDING' | 'RUNNING' | 'SUCCESS' | 'SUCCEEDED' | 'FAILED' | 'SKIPPED' | 'BLOCKED' | 'UNAVAILABLE';
  detail?: string;
}

export interface AssistantWorkflow {
  workflowId: string;
  proposalId?: string;
  title: string;
  steps: AssistantWorkflowStep[];
  confirmationState?: AssistantProposalState;
  status?: string;
}

export interface AssistantRecommendation {
  recommendationId: string;
  title: string;
  summary?: string;
  roomName?: string;
  suggestedTime?: string;
}

/** Owner-safe schedule evidence returned by the canonical list_schedules tool. */
export interface AssistantScheduleEvidence {
  name: string;
  sceneName?: string;
  action?: string;
  localTime?: string;
  timezone?: string;
  recurrenceType?: string;
  daysOfWeek?: string[];
  enabled?: boolean;
}

export interface AssistantPresentation {
  id: string;
  type: AssistantPresentationType;
  message?: string;
  languageProfile?: AssistantLanguageProfile;
  intent?: string;
  evidenceCount?: number;
  chips?: AssistantContextChip[];
  options?: Array<{ id: string; label: string; detail?: string }>;
  deviceProposal?: AssistantDeviceProposal;
  deviceResult?: { proposalId?: string; requestId?: string; status: string; message?: string; deviceName?: string; state?: string };
  scheduleProposal?: AssistantScheduleProposal;
  scheduleCreated?: { proposalId?: string; scheduleName: string; localTime?: string; timezone?: string; recurrence?: string };
  scheduleUpdate?: AssistantScheduleUpdateProposal;
  scheduleUpdateResult?: AssistantScheduleUpdateResult;
  sceneProposal?: AssistantSceneProposal;
  sceneCreated?: { proposalId?: string; sceneName: string; actionCount?: number };
  sceneRun?: AssistantSceneRunProposal;
  sceneRunResult?: AssistantSceneRunResult;
  automationProposal?: AssistantAutomationProposal;
  automationResult?: AssistantAutomationResult;
  workflow?: AssistantWorkflow;
  recommendation?: AssistantRecommendation;
  recommendations?: AssistantRecommendation[];
  scheduleEvidence?: AssistantScheduleEvidence[];
  now?: { title: string; summary: string; status?: 'AVAILABLE' | 'ABSTAIN' | 'DATA_NOT_READY' | 'UNAVAILABLE' };
  metadata?: Record<string, unknown>;
}

export interface AssistantConversationState {
  conversationId: string;
  propertyId: string;
  propertyName?: string;
  languageProfile?: AssistantLanguageProfile;
  presentations: AssistantPresentation[];
  pendingProposal?: AssistantPresentation;
  contextChips?: AssistantContextChip[];
  status?: 'READY' | 'THINKING' | 'WAITING_FOR_CONFIRMATION' | 'ACTION_IN_PROGRESS' | 'ERROR' | 'CONTEXT_EXPIRED';
  updatedAt?: string;
}

export interface AssistantTurnRequest {
  text: string;
  conversationId?: string;
}

export interface AssistantTurnResponse extends AssistantConversationState {
  response?: AssistantPresentation;
}

export interface AssistantCreateConversationResponse {
  conversationId: string;
  propertyId: string;
  propertyName?: string;
  languageProfile?: AssistantLanguageProfile;
  presentations?: AssistantPresentation[];
}

export interface AssistantMutationResult {
  status: string;
  presentation?: AssistantPresentation;
  state?: AssistantConversationState;
}
