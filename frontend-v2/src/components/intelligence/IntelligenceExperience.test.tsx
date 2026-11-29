import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IntelligenceExperience } from './IntelligenceExperience';
import { useAssistantConversation } from '@/hooks/useAssistant';
import type { AssistantPresentation } from '@/types/assistant';

vi.mock('@/hooks/useOwnerProperty', () => ({
  useOwnerProperty: () => ({
    selectedPropertyId: 'house-1',
    selectedProperty: { id: 'house-1', name: "Villa d'Anfa" },
    houses: [{ id: 'house-1', name: "Villa d'Anfa" }],
    setSelectedPropertyId: vi.fn(),
  }),
}));

vi.mock('@/hooks/useRecommendations', () => ({
  useRecommendations: () => ({ data: [{ id: 'rec-1', type: 'SCHEDULE_OPPORTUNITY', titleKey: 'Salon light routine', suggestedLocalTime: '23:00' }] }),
}));

vi.mock('@/hooks/useAssistant', () => ({ useAssistantConversation: vi.fn() }));

function assistantMock(presentations: AssistantPresentation[] = [], response?: AssistantPresentation) {
  return {
    state: { data: { conversationId: 'conversation-1', propertyId: 'house-1', propertyName: "Villa d'Anfa", presentations, status: 'READY' } },
    sendTurn: { isPending: false, mutateAsync: vi.fn().mockResolvedValue({ conversationId: 'conversation-1', propertyId: 'house-1', presentations, response }) },
    confirm: { isPending: false, mutateAsync: vi.fn() },
    cancel: { isPending: false, mutateAsync: vi.fn() },
  } as unknown as ReturnType<typeof useAssistantConversation>;
}

describe('IntelligenceExperience', () => {
  afterEach(() => { cleanup(); vi.mocked(useAssistantConversation).mockReset(); });

  it('renders the closed launcher as an orb and restores it after minimize', () => {
    vi.mocked(useAssistantConversation).mockReturnValue(assistantMock());
    render(<IntelligenceExperience />);
    const orb = screen.getByRole('button', { name: /Open CasaHost Intelligence/i });
    expect(orb).toHaveClass('intelligence-notch');
    fireEvent.click(orb);
    expect(screen.queryByRole('button', { name: /Open CasaHost Intelligence/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Minimize assistant' }));
    expect(screen.getByRole('button', { name: /Open CasaHost Intelligence/i })).toBeInTheDocument();
  });

  it('opens a structured command center with Now, Suggestions, and Ask views', () => {
    vi.mocked(useAssistantConversation).mockReturnValue(assistantMock());
    render(<IntelligenceExperience />);
    fireEvent.click(screen.getByRole('button', { name: /Open CasaHost Intelligence/i }));
    expect(screen.getByRole('dialog', { name: /CasaHost Intelligence/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'NOW' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /SUGGESTIONS/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /ASK CASAHOST/i })).toBeInTheDocument();
  });

  it('keeps a free-text composer and property context in the Ask surface', () => {
    vi.mocked(useAssistantConversation).mockReturnValue(assistantMock());
    render(<IntelligenceExperience />);
    fireEvent.click(screen.getByRole('button', { name: /Open CasaHost Intelligence/i }));
    fireEvent.click(screen.getByRole('button', { name: /ASK CASAHOST/i }));
    expect(screen.getByDisplayValue('')).toHaveAttribute('placeholder', 'Ask CasaHost…');
    expect(screen.getAllByText("Villa d'Anfa").length).toBeGreaterThan(0);
  });

  it('keeps the owner bubble immediately before its assistant response', async () => {
    vi.mocked(useAssistantConversation).mockReturnValue(assistantMock([], { id: 'answer-1', type: 'TEXT', message: 'There is one room available.' }));
    render(<IntelligenceExperience />);
    fireEvent.click(screen.getByRole('button', { name: /Open CasaHost Intelligence/i }));
    fireEvent.click(screen.getByRole('button', { name: /ASK CASAHOST/i }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Ask CasaHost' }), { target: { value: 'What rooms are available?' } });
    fireEvent.submit(screen.getByRole('textbox', { name: 'Ask CasaHost' }).closest('form')!);
    await waitFor(() => expect(screen.getByText('What rooms are available?')).toBeInTheDocument());
    const transcript = document.querySelector('.intelligence-messages')!;
    expect(transcript.textContent!.indexOf('What rooms are available?')).toBeLessThan(transcript.textContent!.indexOf('There is one room available.'));
  });

  it('renders schedule-list evidence only from the typed tool metadata', () => {
    vi.mocked(useAssistantConversation).mockReturnValue(assistantMock([{
      id: 'schedules-1',
      type: 'TEXT',
      message: 'Here are the schedules currently visible in this property.',
      scheduleEvidence: [{ name: 'Night lights', localTime: '23:00', timezone: 'Europe/Paris', enabled: true }],
    }]));
    render(<IntelligenceExperience />);
    fireEvent.click(screen.getByRole('button', { name: /Open CasaHost Intelligence/i }));
    fireEvent.click(screen.getByRole('button', { name: /ASK CASAHOST/i }));
    expect(screen.getByText('Night lights')).toBeInTheDocument();
    expect(screen.getByText('23:00 · Europe/Paris')).toBeInTheDocument();
  });

  it('renders automation confirmation and canonical scene actions from typed metadata', () => {
    vi.mocked(useAssistantConversation).mockReturnValue(assistantMock([
      { id: 'automation-1', type: 'AUTOMATION_PROPOSAL', message: 'Please confirm.',
        automationProposal: { proposalId: 'proposal-1', action: 'DISABLE', name: 'Warm room',
          expiresAt: '2026-10-03T12:00:00Z', confirmationState: 'PENDING_CONFIRMATION' } },
      { id: 'scene-1', type: 'TEXT', message: 'Scene details.', metadata: {
        tool: 'get_scene_detail', data: { name: 'Night', actions: [
          { order: 1, device: 'Bedroom light', room: 'Bedroom', operation: 'TURN_OFF' },
        ] },
      } },
    ]));
    render(<IntelligenceExperience />);
    fireEvent.click(screen.getByRole('button', { name: /Open CasaHost Intelligence/i }));
    fireEvent.click(screen.getByRole('button', { name: /ASK CASAHOST/i }));
    expect(screen.getByText('Warm room')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Confirm change/i })).toBeInTheDocument();
    expect(screen.getByText('TURN_OFF · Bedroom light · Bedroom')).toBeInTheDocument();
  });

  it('renders workflow ordinals instead of internal step identifiers', () => {
    vi.mocked(useAssistantConversation).mockReturnValue(assistantMock([{
      id: 'workflow-1',
      type: 'WORKFLOW_PREVIEW',
      message: 'Confirm this bounded workflow.',
      workflow: {
        workflowId: 'workflow-internal-1',
        title: 'Prepare bedroom',
        confirmationState: 'PENDING_CONFIRMATION',
        steps: [{ stepId: '551236223228398621915', label: 'Turn off bedroom light', status: 'PENDING' }],
      },
    }]));
    render(<IntelligenceExperience />);
    fireEvent.click(screen.getByRole('button', { name: /Open CasaHost Intelligence/i }));
    fireEvent.click(screen.getByRole('button', { name: /ASK CASAHOST/i }));
    expect(screen.getByText('Turn off bedroom light')).toBeInTheDocument();
    expect(screen.getByText('1')).toBeInTheDocument();
    expect(screen.queryByText('551236223228398621915')).not.toBeInTheDocument();
  });

  it('renders the confirmed mixed-plan result from typed step statuses', () => {
    vi.mocked(useAssistantConversation).mockReturnValue(assistantMock([{
      id: 'mixed-result-1',
      type: 'WORKFLOW_RESULT',
      message: 'The combined plan completed.',
      workflow: {
        workflowId: 'internal-mixed-id',
        title: 'CASAHOST combined plan',
        status: 'COMPLETED',
        steps: [
          { stepId: 'step-1', label: 'TURN OFF Bedroom light', status: 'SUCCEEDED' },
          { stepId: 'step-2', label: 'TURN ON Bedroom light at 19:00', status: 'SUCCEEDED' },
        ],
      },
    }]));
    render(<IntelligenceExperience />);
    fireEvent.click(screen.getByRole('button', { name: /Open CasaHost Intelligence/i }));
    fireEvent.click(screen.getByRole('button', { name: /ASK CASAHOST/i }));
    expect(screen.getByText('CASAHOST combined plan')).toBeInTheDocument();
    expect(screen.getByText('TURN OFF Bedroom light')).toBeInTheDocument();
    expect(screen.getByText('TURN ON Bedroom light at 19:00')).toBeInTheDocument();
  });

  it('renders an unknown future response block as inert text without changing its type', () => {
    const unsafeLookingText = '<img src=x onerror=alert(1)>';
    vi.mocked(useAssistantConversation).mockReturnValue(assistantMock([{
      id: 'future-block-1',
      type: 'FUTURE_SAFE_BLOCK',
      message: unsafeLookingText,
    }]));
    render(<IntelligenceExperience />);
    fireEvent.click(screen.getByRole('button', { name: /Open CasaHost Intelligence/i }));
    fireEvent.click(screen.getByRole('button', { name: /ASK CASAHOST/i }));

    expect(screen.getByText(unsafeLookingText)).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
  });
});
