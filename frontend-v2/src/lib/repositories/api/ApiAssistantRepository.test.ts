import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiAssistantRepository } from './ApiAssistantRepository';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('@/lib/api/client', () => ({
  apiFetch,
  extractApiData: (body: unknown) => body,
}));

describe('ApiAssistantRepository', () => {
  beforeEach(() => apiFetch.mockReset());

  it('uses the same Spring conversation route and text-only turn contract as Mobile', async () => {
    apiFetch.mockResolvedValue({
      state: { conversationId: 'conversation-1', propertyId: '5', presentations: [] },
      response: { id: 'p-1', type: 'DEVICE_ACTION_RESULT', message: 'Completed.' },
    });

    const result = await new ApiAssistantRepository().sendTurn('5', 'conversation-1', {
      text: 'Turn on the bedroom light.',
      conversationId: 'conversation-1',
    });

    expect(apiFetch).toHaveBeenCalledWith(
      '/api/owner/properties/5/assistant/conversations/conversation-1/turns',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ text: 'Turn on the bedroom light.' }) }),
    );
    expect(result.response?.type).toBe('DEVICE_ACTION_RESULT');
  });

  it('repairs bounded text entities without HTML parsing', async () => {
    apiFetch.mockResolvedValue({
      state: { conversationId: 'conversation-1', propertyId: '5', presentations: [] },
      response: { id: 'p-2', type: 'SAFE_ERROR', message: 'hello&#x20;world &amp; &lt;tag&gt;' },
    });

    const result = await new ApiAssistantRepository().sendTurn('5', 'conversation-1', { text: 'Test entities.' });

    expect(result.response?.message).toBe('hello world & <tag>');
  });

  it('preserves unknown backend response types and structured option metadata', async () => {
    apiFetch.mockResolvedValue({
      state: { conversationId: 'conversation-1', propertyId: '5', presentations: [] },
      response: {
        id: 'p-3',
        type: 'FUTURE_CLARIFICATION_BLOCK',
        message: 'Choose one option.',
        metadata: { options: [{ id: 'bedroom', label: 'Bedroom', detail: 'One room' }] },
      },
    });

    const result = await new ApiAssistantRepository().sendTurn('5', 'conversation-1', { text: 'Which room?' });

    expect(result.response?.type).toBe('FUTURE_CLARIFICATION_BLOCK');
    expect(result.response?.options).toEqual([{ id: 'bedroom', label: 'Bedroom', detail: 'One room' }]);
  });

  it('maps the canonical Assistant schedule projection without reconstructing prose', async () => {
    apiFetch.mockResolvedValue({
      state: { conversationId: 'conversation-1', propertyId: '5', presentations: [] },
      response: { id: 'schedules', type: 'TEXT', message: 'Your schedules.', metadata: {
        tool: 'list_schedules', data: [{ reference: 'schedule:9', name: 'Evening light',
          scene: 'Evening scene', actionSummary: 'scene action', localTime: '19:00',
          timezone: 'Africa/Casablanca', recurrence: 'DAILY', daysOfWeek: [], enabled: true }],
      } },
    });

    const result = await new ApiAssistantRepository().sendTurn('5', 'conversation-1', { text: 'List schedules.' });
    expect(result.response?.scheduleEvidence).toEqual([expect.objectContaining({
      name: 'Evening light', sceneName: 'Evening scene', action: 'scene action',
      recurrenceType: 'DAILY', timezone: 'Africa/Casablanca',
    })]);
  });

  it('preserves typed automation confirmation and read-only scene detail metadata', async () => {
    apiFetch.mockResolvedValueOnce({
      state: { conversationId: 'conversation-1', propertyId: '5', presentations: [] },
      response: { id: 'automation-1', type: 'AUTOMATION_PROPOSAL', message: 'Confirm the change.', metadata: {
        automationProposal: { proposalId: 'proposal-1', action: 'DISABLE',
          automationReference: 'automation:9', confirmationState: 'PENDING_CONFIRMATION', expiresAt: '2026-10-03T12:00:00Z' },
      } },
    });
    apiFetch.mockResolvedValueOnce({
      state: { conversationId: 'conversation-1', propertyId: '5', presentations: [] },
      response: { id: 'scene-1', type: 'TEXT', message: 'Scene details.', metadata: {
        tool: 'get_scene_detail', data: { reference: 'scene:2', name: 'Night',
          actions: [{ order: 1, device: 'Light A', operation: 'TURN_OFF' }] },
      } },
    });
    const repo = new ApiAssistantRepository();
    const proposal = await repo.sendTurn('5', 'conversation-1', { text: 'Disable that automation.' });
    const detail = await repo.sendTurn('5', 'conversation-1', { text: 'Explain that scene.' });
    expect(proposal.response?.automationProposal?.proposalId).toBe('proposal-1');
    expect(detail.response?.metadata?.tool).toBe('get_scene_detail');
    expect(detail.response?.metadata?.data).toEqual(expect.objectContaining({ name: 'Night' }));
  });

  it('preserves an entity that the Owner explicitly supplied as literal text', async () => {
    apiFetch.mockResolvedValue({
      state: { conversationId: 'conversation-1', propertyId: '5', presentations: [] },
      response: { id: 'p-4', type: 'TEXT', message: 'The literal token &#x20; was treated as text.' },
    });

    const result = await new ApiAssistantRepository().sendTurn('5', 'conversation-1', {
      text: 'Please explain &#x20; literally.',
    });

    expect(result.response?.message).toBe('The literal token &#x20; was treated as text.');
  });

  it('keeps mixed-plan proposal, expiry, cancellation, and safe failure as typed Spring states', async () => {
    apiFetch.mockResolvedValueOnce({
      state: { conversationId: 'conversation-1', propertyId: '5', presentations: [] },
      response: { id: 'plan-1', type: 'WORKFLOW_PREVIEW', message: 'Please confirm.', metadata: {
        workflow: { workflowId: 'mixed-1', proposalId: 'mixed-1', title: 'CASAHOST combined plan',
          confirmationState: 'PENDING_CONFIRMATION', steps: [
            { stepId: 'step-1', stepType: 'DEVICE_ACTION_STEP', action: 'TURN_OFF', deviceName: 'Bedroom light', status: 'PENDING' },
            { stepId: 'step-2', stepType: 'SCHEDULE_MUTATION_STEP', action: 'TURN_ON', deviceName: 'Bedroom light', localTime: '19:00', status: 'PENDING' },
          ] },
      } },
    });
    apiFetch.mockResolvedValueOnce({ status: 'CANCELLED', presentation: {
      id: 'cancel-1', type: 'TEXT', message: 'Cancelled. Nothing was changed.',
    } });
    apiFetch.mockResolvedValueOnce({ status: 'EXPIRED', presentation: {
      id: 'expired-1', type: 'WORKFLOW_RESULT', message: 'The combined plan stopped safely.',
      metadata: { workflow: { workflowId: 'mixed-2', status: 'EXPIRED', steps: [] } },
    } });
    apiFetch.mockResolvedValueOnce({
      state: { conversationId: 'conversation-1', propertyId: '5', presentations: [] },
      response: { id: 'failure-1', type: 'SAFE_ERROR', message: 'I could not prepare that safely.&#x20;' },
    });
    const repo = new ApiAssistantRepository();
    const proposal = await repo.sendTurn('5', 'conversation-1', { text: 'Prepare a combined plan.' });
    const cancelled = await repo.cancelProposal('5', 'conversation-1', 'mixed-1');
    const expired = await repo.confirmProposal('5', 'conversation-1', 'mixed-2');
    const failure = await repo.sendTurn('5', 'conversation-1', { text: 'An invalid plan.' });

    expect(proposal.response?.workflow?.proposalId).toBe('mixed-1');
    expect(proposal.response?.workflow?.steps).toHaveLength(2);
    expect(proposal.response?.workflow?.steps[0].label).toContain('Device: TURN OFF Bedroom light');
    expect(proposal.response?.workflow?.steps[1].label).toContain('Schedule: TURN ON Bedroom light · 19:00');
    expect(cancelled.status).toBe('CANCELLED');
    expect(cancelled.presentation?.type).toBe('TEXT');
    expect(expired.status).toBe('EXPIRED');
    expect(expired.presentation?.workflow?.status).toBe('EXPIRED');
    expect(failure.response?.type).toBe('SAFE_ERROR');
    expect(failure.response?.message).toBe('I could not prepare that safely.');
  });
});
