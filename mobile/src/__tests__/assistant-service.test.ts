import { apiClient } from '../api/client';
import { assistantService, normalizeAssistantPlainText, workflowStepLines } from '../services/assistant-service';

jest.mock('../api/client', () => ({
  apiClient: { post: jest.fn(), get: jest.fn() },
}));

describe('AssistantService', () => {
  beforeEach(() => jest.clearAllMocks());

  it('creates a Spring-bound conversation before sending a turn', async () => {
    (apiClient.post as jest.Mock)
      .mockResolvedValueOnce({ conversationId: 'conversation-1', propertyId: '5', presentations: [] })
      .mockResolvedValueOnce({
        state: { conversationId: 'conversation-1', propertyId: '5', presentations: [] },
        response: { id: 'presentation-1', type: 'TEXT', message: 'The bedroom light is off.' },
      });

    const conversation = await assistantService.createConversation(5);
    const turn = await assistantService.sendTurn(5, conversation.conversationId, 'wach daw dyal salon cha3el?');

    expect(apiClient.post).toHaveBeenNthCalledWith(1, '/api/owner/properties/5/assistant/conversations', {});
    expect(apiClient.post).toHaveBeenNthCalledWith(2, '/api/owner/properties/5/assistant/conversations/conversation-1/turns', { text: 'wach daw dyal salon cha3el?' });
    expect(turn.response?.type).toBe('TEXT');
  });

  it('keeps proposal confirmation on the canonical Spring endpoint', async () => {
    (apiClient.post as jest.Mock).mockResolvedValue({
      status: 'CONFIRMED',
      presentation: { id: 'result-1', type: 'DEVICE_ACTION_RESULT', message: 'Done.' },
    });

    await assistantService.confirmProposal(5, 'conversation-1', 'proposal-1');

    expect(apiClient.post).toHaveBeenCalledWith('/api/owner/properties/5/assistant/proposals/proposal-1/confirm', { conversationId: 'conversation-1' });
  });

  it('preserves future typed response blocks instead of converting them to unsupported capability', async () => {
    (apiClient.post as jest.Mock).mockResolvedValue({
      state: { conversationId: 'conversation-1', propertyId: '5', presentations: [] },
      response: { id: 'presentation-2', type: 'RECOMMENDATION_EXPLANATION', message: 'A safe explanation.' },
    });

    const result = await assistantService.sendTurn(5, 'conversation-1', 'Explain this suggestion.');

    expect(result.response?.type).toBe('RECOMMENDATION_EXPLANATION');
    expect(result.response?.message).toBe('A safe explanation.');
    expect(apiClient.post).toHaveBeenCalledWith(
      '/api/owner/properties/5/assistant/conversations/conversation-1/turns',
      { text: 'Explain this suggestion.' },
    );
  });

  it('promotes canonical Spring result metadata for the structured renderer', async () => {
    (apiClient.post as jest.Mock).mockResolvedValue({
      state: { conversationId: 'conversation-1', propertyId: '5', presentations: [] },
      response: {
        id: 'result-1',
        type: 'DEVICE_ACTION_RESULT',
        message: 'Done.',
        metadata: { deviceResult: { status: 'DEVICE_CONFIRMED', deviceName: 'Bedroom Light' } },
      },
    });

    const result = await assistantService.sendTurn(5, 'conversation-1', 'Turn it on.');

    expect(result.response?.deviceResult).toEqual({ status: 'DEVICE_CONFIRMED', deviceName: 'Bedroom Light' });
  });

  it('preserves automation proposal/result and read-only detail metadata', async () => {
    (apiClient.post as jest.Mock)
      .mockResolvedValueOnce({ state: { conversationId: 'conversation-1', propertyId: '5', presentations: [] },
        response: { id: 'automation-1', type: 'AUTOMATION_PROPOSAL', message: 'Confirm.', metadata: {
          automationProposal: { proposalId: 'proposal-1', action: 'DISABLE', confirmationState: 'PENDING_CONFIRMATION' },
        } } })
      .mockResolvedValueOnce({ status: 'COMPLETED', presentation: {
        id: 'automation-result', type: 'AUTOMATION_RESULT', message: 'Done.', metadata: {
          automationResult: { proposalId: 'proposal-1', status: 'COMPLETED', automationReference: 'automation:9' },
        } } });
    const proposal = await assistantService.sendTurn(5, 'conversation-1', 'Disable it.');
    const result = await assistantService.confirmProposal(5, 'conversation-1', 'proposal-1');
    expect(proposal.response?.automationProposal?.proposalId).toBe('proposal-1');
    expect(result.presentation?.automationResult?.automationReference).toBe('automation:9');
  });

  it('preserves mixed-plan steps and binding for proposal and confirmed result rendering', async () => {
    const steps = [
      { stepId: 'step-1', stepType: 'DEVICE_ACTION_STEP', action: 'TURN_OFF', deviceName: 'Bedroom light', status: 'PENDING' },
      { stepId: 'step-2', stepType: 'SCHEDULE_MUTATION_STEP', action: 'TURN_ON', deviceName: 'Bedroom light', localTime: '19:00', status: 'PENDING' },
    ];
    (apiClient.post as jest.Mock)
      .mockResolvedValueOnce({
        state: { conversationId: 'conversation-1', propertyId: '5', presentations: [] },
        response: { id: 'proposal-1', type: 'WORKFLOW_PREVIEW', message: 'Please confirm.', metadata: {
          workflow: { proposalId: 'mixed-1', planVersion: 'v1', confirmationState: 'PENDING_CONFIRMATION', steps },
        } },
      })
      .mockResolvedValueOnce({
        status: 'COMPLETED', presentation: { id: 'result-1', type: 'WORKFLOW_RESULT', message: 'Completed.', metadata: {
          workflow: { workflowId: 'mixed-1', status: 'COMPLETED', steps: steps.map((step) => ({ ...step, status: 'SUCCEEDED' })) },
        } },
      });

    const turn = await assistantService.sendTurn(5, 'conversation-1', 'Prepare the plan.');
    const confirmation = await assistantService.confirmProposal(5, 'conversation-1', 'mixed-1');

    expect(turn.response?.workflow?.proposalId).toBe('mixed-1');
    expect(turn.response?.workflow?.steps).toHaveLength(2);
    expect(confirmation.presentation?.workflow?.status).toBe('COMPLETED');
    expect(confirmation.presentation?.workflow?.steps).toHaveLength(2);
    expect(apiClient.post).toHaveBeenLastCalledWith(
      '/api/owner/properties/5/assistant/proposals/mixed-1/confirm', { conversationId: 'conversation-1' },
    );
  });

  it('preserves cancelled, expired, and safe-failure mixed-plan responses without prose inference', async () => {
    (apiClient.post as jest.Mock)
      .mockResolvedValueOnce({ status: 'CANCELLED', presentation: {
        id: 'cancel-1', type: 'TEXT', message: 'Cancelled. Nothing was changed.',
      } })
      .mockResolvedValueOnce({ status: 'EXPIRED', presentation: {
        id: 'expired-1', type: 'WORKFLOW_RESULT', message: 'The combined plan stopped.',
        metadata: { workflow: { workflowId: 'mixed-2', status: 'EXPIRED', steps: [] } },
      } })
      .mockResolvedValueOnce({
        state: { conversationId: 'conversation-1', propertyId: '5', presentations: [] },
        response: { id: 'failure-1', type: 'SAFE_ERROR', message: 'I could not prepare that safely.&#x20;' },
      });

    const cancelled = await assistantService.cancelProposal(5, 'conversation-1', 'mixed-1');
    const expired = await assistantService.confirmProposal(5, 'conversation-1', 'mixed-2');
    const failure = await assistantService.sendTurn(5, 'conversation-1', 'An invalid plan.');

    expect(cancelled.status).toBe('CANCELLED');
    expect(cancelled.presentation?.type).toBe('TEXT');
    expect(expired.status).toBe('EXPIRED');
    expect(expired.presentation?.workflow?.status).toBe('EXPIRED');
    expect(failure.response?.type).toBe('SAFE_ERROR');
    expect(failure.response?.message).toBe('I could not prepare that safely.');
  });

  it('formats the typed device and schedule steps without encoded text leakage', () => {
    expect(workflowStepLines({ steps: [
      { stepType: 'DEVICE_ACTION_STEP', action: 'TURN_OFF', deviceName: 'Bedroom&#x20;light', status: 'PENDING' },
      { stepType: 'SCHEDULE_MUTATION_STEP', action: 'TURN_ON', deviceName: 'Bedroom light', localTime: '19:00', status: 'PENDING' },
    ] })).toEqual([
      '1. Device · TURN OFF · Bedroom light · PENDING',
      '2. Schedule · TURN ON · Bedroom light · 19:00 · PENDING',
    ]);
  });

  it('normalizes only bounded text entities without parsing arbitrary markup', () => {
    expect(normalizeAssistantPlainText('hello&#x20;world')).toBe('hello world');
    expect(normalizeAssistantPlainText('&amp; &lt;tag&gt;')).toBe('& <tag>');
    expect(normalizeAssistantPlainText('<script>alert(1)</script>')).toBe('<script>alert(1)</script>');
  });

  it('removes encoded spacing from the Owner-visible safe fallback at the API boundary', async () => {
    (apiClient.post as jest.Mock).mockResolvedValue({
      state: { conversationId: 'conversation-1', propertyId: '5', presentations: [] },
      response: {
        id: 'safe-error-1',
        type: 'SAFE_ERROR',
        message: 'I could not map that request to a supported CASAHOST capability.&#x20;',
        metadata: { reason: 'UNSUPPORTED_CAPABILITY' },
      },
    });

    const result = await assistantService.sendTurn(5, 'conversation-1', 'A command the fixture does not support.');

    expect(result.response?.message).toBe('I could not map that request to a supported CASAHOST capability.');
    expect(result.response?.metadata?.reason).toBe('UNSUPPORTED_CAPABILITY');
  });

  it('keeps an Owner-entered literal entity unchanged in the turn request', async () => {
    (apiClient.post as jest.Mock).mockResolvedValue({
      state: { conversationId: 'conversation-1', propertyId: '5', presentations: [] },
      response: { id: 'p-3', type: 'TEXT', message: 'The literal token &#x20; was treated as text.' },
    });

    const result = await assistantService.sendTurn(5, 'conversation-1', 'Please explain &#x20; literally.');

    expect(apiClient.post).toHaveBeenCalledWith(
      '/api/owner/properties/5/assistant/conversations/conversation-1/turns',
      { text: 'Please explain &#x20; literally.' },
    );
    expect(result.response?.message).toBe('The literal token &#x20; was treated as text.');
  });
});
