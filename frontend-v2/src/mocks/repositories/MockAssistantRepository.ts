import { IAssistantRepository } from '@/lib/repositories/interfaces';
import {
  AssistantConversationState,
  AssistantCreateConversationResponse,
  AssistantMutationResult,
  AssistantPresentation,
  AssistantTurnRequest,
  AssistantTurnResponse,
} from '@/types/assistant';

const wait = (ms = 180) => new Promise((resolve) => setTimeout(resolve, ms));

function id(prefix: string) {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

/** Deterministic local adapter used only with NEXT_PUBLIC_USE_MOCK_API=true. */
export class MockAssistantRepository implements IAssistantRepository {
  private readonly states = new Map<string, AssistantConversationState>();

  async createConversation(propertyId: string): Promise<AssistantCreateConversationResponse> {
    await wait();
    const conversationId = id('conversation');
    this.states.set(conversationId, {
      conversationId,
      propertyId,
      propertyName: 'Villa d\'Anfa',
      presentations: [],
      contextChips: [{ label: 'Villa d\'Anfa', kind: 'PROPERTY' }],
      status: 'READY',
    });
    return { conversationId, propertyId, propertyName: 'Villa d\'Anfa', presentations: [] };
  }

  async getState(propertyId: string, conversationId: string): Promise<AssistantConversationState> {
    await wait(90);
    return this.states.get(conversationId) ?? {
      conversationId,
      propertyId,
      propertyName: 'Villa d\'Anfa',
      presentations: [],
      status: 'READY',
    };
  }

  async sendTurn(propertyId: string, conversationId: string, request: AssistantTurnRequest): Promise<AssistantTurnResponse> {
    await wait(260);
    const state = this.states.get(conversationId) ?? (await this.getState(propertyId, conversationId));
    const text = request.text.toLowerCase();
    let presentation: AssistantPresentation;
    if (text.includes('schedule') || text.includes('program') || text.includes('horaire')) {
      presentation = {
        id: id('presentation'), type: 'SCHEDULE_PROPOSAL', message: 'I found a schedule opportunity for the living room light.',
        scheduleProposal: { proposalId: id('proposal'), propertyName: state.propertyName, deviceName: 'Salon ceiling light', action: 'TURN_OFF', recurrence: 'Every night', localTime: '23:00', timezone: 'Africa/Casablanca', confirmationState: 'PENDING_CONFIRMATION' },
        chips: [{ label: 'Salon', kind: 'ROOM' }, { label: '23:00', kind: 'SCHEDULE' }],
      };
      state.status = 'WAITING_FOR_CONFIRMATION';
    } else if (text.includes('scene') || text.includes('bedtime')) {
      presentation = {
        id: id('presentation'), type: 'SCENE_PROPOSAL', message: 'Here is the validated bedtime scene proposal.',
        sceneProposal: { proposalId: id('proposal'), propertyName: state.propertyName, sceneName: 'Bedtime', confirmationState: 'PENDING_CONFIRMATION', actions: [{ deviceName: 'Bedroom light', roomName: 'Master bedroom', action: 'TURN_OFF' }, { deviceName: 'Bedroom curtain', roomName: 'Master bedroom', action: 'CLOSE' }] },
        chips: [{ label: 'Master bedroom', kind: 'ROOM' }, { label: '2 actions', kind: 'SCENE' }],
      };
      state.status = 'WAITING_FOR_CONFIRMATION';
    } else if (text.includes('turn off') || text.includes('tfi') || text.includes('طفي')) {
      presentation = {
        id: id('presentation'), type: 'DEVICE_ACTION_PROPOSAL', message: 'I can prepare that action for your confirmation.',
        deviceProposal: { proposalId: id('proposal'), propertyName: state.propertyName, roomName: 'Salon', deviceName: 'Salon ceiling light', action: 'TURN_OFF', confirmationState: 'PENDING_CONFIRMATION' },
        chips: [{ label: 'Salon', kind: 'ROOM' }, { label: 'Ceiling light', kind: 'DEVICE' }],
      };
      state.status = 'WAITING_FOR_CONFIRMATION';
    } else if (text.includes('suggest') || text.includes('recommend') || text.includes('اقتراح')) {
      presentation = {
        id: id('presentation'), type: 'RECOMMENDATION', message: 'Two suggestions are available for Villa d\'Anfa.',
        recommendations: [{ recommendationId: 'recommendation-1', title: 'Turn off the salon light', summary: 'Repeated around 23:00', roomName: 'Salon', suggestedTime: '23:00' }, { recommendationId: 'recommendation-2', title: 'Close the bedroom curtain', summary: 'Observed on several evenings', roomName: 'Master bedroom', suggestedTime: '22:30' }],
      };
      state.contextChips = [{ label: '2 suggestions', kind: 'RECOMMENDATION' }];
    } else {
      presentation = { id: id('presentation'), type: 'TEXT', message: 'I can check your property, devices, schedules, scenes, and suggestions. What would you like to explore?', chips: [{ label: 'Villa d\'Anfa', kind: 'PROPERTY' }] };
    }
    state.presentations = [...state.presentations, presentation].slice(-30);
    state.updatedAt = new Date().toISOString();
    this.states.set(conversationId, state);
    return { ...state, response: presentation };
  }

  async confirmProposal(propertyId: string, conversationId: string, proposalId: string): Promise<AssistantMutationResult> {
    await wait(220);
    const state = this.states.get(conversationId);
    if (!state) return { status: 'CONTEXT_EXPIRED' };
    const presentation = state.presentations.find((item) => item.deviceProposal?.proposalId === proposalId || item.scheduleProposal?.proposalId === proposalId || item.sceneProposal?.proposalId === proposalId);
    if (presentation?.deviceProposal) presentation.deviceProposal.confirmationState = 'COMPLETED';
    if (presentation?.scheduleProposal) presentation.scheduleProposal.confirmationState = 'COMPLETED';
    if (presentation?.sceneProposal) presentation.sceneProposal.confirmationState = 'COMPLETED';
    state.status = 'READY';
    const result: AssistantPresentation = { id: id('result'), type: presentation?.scheduleProposal ? 'SCHEDULE_CREATED' : presentation?.sceneProposal ? 'SCENE_CREATED' : 'DEVICE_ACTION_RESULT', message: 'The confirmed request completed with the authoritative CASAHOST service.', deviceResult: presentation?.deviceProposal ? { proposalId, status: 'ACCEPTED', deviceName: presentation.deviceProposal.deviceName } : undefined, scheduleCreated: presentation?.scheduleProposal ? { proposalId, scheduleName: 'Salon light schedule', localTime: presentation.scheduleProposal.localTime, timezone: presentation.scheduleProposal.timezone, recurrence: presentation.scheduleProposal.recurrence } : undefined, sceneCreated: presentation?.sceneProposal ? { proposalId, sceneName: presentation.sceneProposal.sceneName, actionCount: presentation.sceneProposal.actions.length } : undefined };
    state.presentations = [...state.presentations, result].slice(-30);
    return { status: 'COMPLETED', presentation, state };
  }

  async cancelProposal(propertyId: string, conversationId: string, proposalId: string): Promise<AssistantMutationResult> {
    await wait(160);
    const state = this.states.get(conversationId);
    if (!state) return { status: 'CONTEXT_EXPIRED' };
    state.status = 'READY';
    const presentation = state.presentations.find((item) => item.deviceProposal?.proposalId === proposalId || item.scheduleProposal?.proposalId === proposalId || item.sceneProposal?.proposalId === proposalId);
    if (presentation?.deviceProposal) presentation.deviceProposal.confirmationState = 'CANCELLED';
    if (presentation?.scheduleProposal) presentation.scheduleProposal.confirmationState = 'CANCELLED';
    if (presentation?.sceneProposal) presentation.sceneProposal.confirmationState = 'CANCELLED';
    const result: AssistantPresentation = { id: id('cancelled'), type: 'TEXT', message: 'Cancelled. Nothing was changed.' };
    state.presentations = [...state.presentations, result].slice(-30);
    return { status: 'CANCELLED', presentation: result, state };
  }
}
