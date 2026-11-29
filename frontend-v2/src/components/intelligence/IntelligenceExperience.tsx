'use client';

import React from 'react';
import Link from 'next/link';
import {
  ArrowUpRight, Bot, Check, ChevronRight, CircleAlert, Clock3, Command, Lightbulb,
  Loader2, MessageCircle, Minimize2, Moon, PanelRightClose, Send, Sparkles, X, Zap,
} from 'lucide-react';
import { useOwnerProperty } from '@/hooks/useOwnerProperty';
import { useAssistantConversation } from '@/hooks/useAssistant';
import { useRecommendations } from '@/hooks/useRecommendations';
import { OwnerButton } from '@/components/owner/OwnerPrimitives';
import { notifyOwner } from '@/components/owner/OwnerNotifications';
import type { AssistantPresentation, AssistantWorkflowStep } from '@/types/assistant';
import './IntelligenceExperience.css';

const QUICK_PROMPTS = [
  { label: "What's on?", value: "What's happening now?" },
  { label: 'Show suggestions', value: 'Show my suggestions' },
  { label: 'My schedules', value: 'What schedules are active?' },
  { label: 'Prepare bedroom', value: 'Prepare my bedroom' },
];

function isArabic(profile?: string) {
  return profile === 'DARIJA_ARABIC' || profile === 'ARABIC';
}

function proposalOf(item: AssistantPresentation) {
  return item.deviceProposal ?? item.scheduleProposal ?? item.scheduleUpdate ?? item.sceneProposal ?? item.sceneRun ?? item.automationProposal ?? (item.workflow?.proposalId ? { proposalId: item.workflow.proposalId } : undefined);
}

interface LocalAssistantTurn {
  id: string;
  ownerText: string;
  response?: AssistantPresentation;
  failed?: boolean;
}

function createTurnId() {
  return `owner-turn-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function notifyForAssistantPresentation(response?: AssistantPresentation) {
  if (!response) return;
  if (response.type === 'DEVICE_ACTION_PENDING') return;
  if (response.type === 'DEVICE_ACTION_RESULT' || response.type === 'SCHEDULE_CREATED' || response.type === 'SCHEDULE_UPDATED' || response.type === 'SCENE_CREATED' || response.type === 'SCENE_RUN_RESULT') {
    notifyOwner({ tone: 'success', title: 'CasaHost', message: response.message ?? 'The authorized operation completed.', durationMs: 2400 });
    return;
  }
  if (response.type === 'WORKFLOW_RESULT') {
    const status = response.workflow?.status?.toUpperCase() ?? '';
    const failed = status.includes('FAILED') || status.includes('PARTIAL') || status.includes('REVIEW') || status.includes('BLOCKED');
    notifyOwner({ tone: failed ? 'error' : 'success', title: 'CasaHost', message: response.message ?? (failed ? 'The workflow needs your review.' : 'The bounded workflow completed.'), durationMs: 3000 });
    return;
  }
  if (response.type === 'SAFE_ERROR' || response.type === 'CONTEXT_EXPIRED') {
    notifyOwner({ tone: 'error', title: 'CasaHost', message: response.message ?? 'The request could not be completed safely.' });
  }
}

export function IntelligenceExperience() {
  const { selectedProperty, selectedPropertyId, houses, setSelectedPropertyId } = useOwnerProperty();
  const propertyId = selectedPropertyId ?? '';
  const assistant = useAssistantConversation(propertyId);
  const recommendations = useRecommendations(propertyId);
  const [open, setOpen] = React.useState(false);
  const [expanded, setExpanded] = React.useState(false);
  const [tab, setTab] = React.useState<'NOW' | 'SUGGESTIONS' | 'ASK'>('NOW');
  const [draft, setDraft] = React.useState('');
  const [announcement, setAnnouncement] = React.useState('');
  const [localTurns, setLocalTurns] = React.useState<LocalAssistantTurn[]>([]);
  const scrollRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const openPanel = () => { setOpen(true); setTab('NOW'); };
    window.addEventListener('casahost-open-intelligence', openPanel);
    return () => window.removeEventListener('casahost-open-intelligence', openPanel);
  }, []);

  React.useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      setExpanded(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [open]);

  React.useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    const nearBottom = node.scrollHeight - node.scrollTop - node.clientHeight < 120;
    if (nearBottom) node.scrollTo({ top: node.scrollHeight, behavior: 'smooth' });
  }, [assistant.state.data?.presentations.length, assistant.sendTurn.isPending]);

  React.useEffect(() => {
    // A property switch creates a new Assistant context. Never carry the
    // previous property's owner bubbles or clarification into it.
    setLocalTurns([]);
  }, [propertyId]);

  const send = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed || !propertyId || assistant.sendTurn.isPending) return;
    const turnId = createTurnId();
    setLocalTurns((current) => [...current, { id: turnId, ownerText: trimmed }].slice(-30));
    setDraft('');
    setAnnouncement('CasaHost is thinking');
    void assistant.sendTurn.mutateAsync(trimmed)
      .then((next) => {
        const response = next?.response ?? next?.presentations?.at(-1);
        setLocalTurns((current) => current.map((turn) => turn.id === turnId ? { ...turn, response } : turn));
        notifyForAssistantPresentation(response);
        setAnnouncement('CasaHost replied');
      })
      .catch(() => {
        setLocalTurns((current) => current.map((turn) => turn.id === turnId ? { ...turn, failed: true } : turn));
        setAnnouncement('CasaHost is unavailable');
      });
  };
  React.useEffect(() => {
    const handleChoice = (event: Event) => {
      const value = (event as CustomEvent<string>).detail;
      if (typeof value === 'string') send(value);
    };
    window.addEventListener('casahost-assistant-choice', handleChoice);
    return () => window.removeEventListener('casahost-assistant-choice', handleChoice);
  });

  const presentations = assistant.state.data?.presentations ?? [];
  const pending = assistant.state.data?.pendingProposal ?? [...presentations].reverse().find((item) => {
    const candidate = proposalOf(item);
    return Boolean(candidate && 'confirmationState' in candidate && candidate.confirmationState === 'PENDING_CONFIRMATION');
  });
  const status = assistant.sendTurn.isPending ? 'THINKING' : assistant.state.data?.status ?? 'IDLE';
  const direction = isArabic(assistant.state.data?.languageProfile) ? 'rtl' : 'ltr';
  const visibleSuggestions = (recommendations.data ?? []).filter((item) => item.status === 'GENERATED' || item.status === 'PRESENTED');
  const suggestionCount = visibleSuggestions.length;
  const attentionCount = suggestionCount + (pending ? 1 : 0);
  const nowPresentation = presentations.find((item) => item.type === 'NOW_INSIGHT' || item.type === 'NOW_EXPLANATION');

  const localResponseIds = new Set(localTurns.flatMap((turn) => turn.response?.id ? [turn.response.id] : []));
  const historicalPresentations = presentations.filter((item) => !localResponseIds.has(item.id));
  const confirmProposal = async (proposalId: string) => {
    try {
      const result = await assistant.confirm.mutateAsync({ proposalId });
      notifyForAssistantPresentation(result?.presentation);
    } catch {
      // The shared API error channel owns the safe failure notification.
    }
  };
  const cancelProposal = async (proposalId: string) => {
    try {
      const result = await assistant.cancel.mutateAsync({ proposalId });
      notifyForAssistantPresentation(result?.presentation);
    } catch {
      // The shared API error channel owns the safe failure notification.
    }
  };

  return <>
    {!open && <button
      type="button"
      className={`intelligence-notch intelligence-notch-${status.toLowerCase()}`}
      aria-label={`Open CasaHost Intelligence${status === 'THINKING' ? ', thinking' : pending ? ', confirmation needed' : ''}`}
      aria-expanded={false}
      onClick={() => { setOpen(true); setTab('NOW'); }}
    >
      <span className="intelligence-notch-mark"><Sparkles size={20} aria-hidden="true" /></span>
      {attentionCount > 0 && <span className="intelligence-notch-badge" aria-label={pending ? `${attentionCount} items need your attention` : `${suggestionCount} suggestions`}>{attentionCount > 9 ? '9+' : attentionCount}</span>}
    </button>}

    {open && <div className={`intelligence-overlay ${expanded ? 'is-expanded' : ''}`} role="dialog" aria-modal="false" aria-label="CasaHost Intelligence command center">
      <div className="intelligence-panel" dir={direction}>
        <header className="intelligence-header">
          <div className="intelligence-header-brand"><span className="intelligence-header-icon"><Sparkles size={18} aria-hidden="true" /></span><div><p className="intelligence-eyebrow">CASAHOST INTELLIGENCE</p><h2>Make the next moment effortless.</h2></div></div>
          <div className="intelligence-header-actions"><button type="button" className="intelligence-icon-btn" aria-label={expanded ? 'Exit expanded mode' : 'Expand assistant'} onClick={() => setExpanded((value) => !value)}>{expanded ? <PanelRightClose size={17} /> : <ArrowUpRight size={17} />}</button><button type="button" className="intelligence-icon-btn" aria-label="Minimize assistant" onClick={() => setOpen(false)}><Minimize2 size={17} /></button><button type="button" className="intelligence-icon-btn" aria-label="Close assistant" onClick={() => setOpen(false)}><X size={17} /></button></div>
        </header>
        <div className="intelligence-property-bar"><div className="intelligence-property"><span className="intelligence-live-dot" aria-hidden="true" /><span><small>ACTIVE PROPERTY</small><strong>{selectedProperty?.name ?? 'Property context unavailable'}</strong></span></div><label className="intelligence-property-switch"><span className="sr-only">Switch property</span><select value={propertyId} onChange={(event) => { setSelectedPropertyId(event.target.value); setAnnouncement('Property context changed'); }} disabled={!houses.length}>{houses.map((house) => <option key={house.id} value={house.id}>{house.name}</option>)}</select><ChevronRight size={14} aria-hidden="true" /></label></div>
        <nav className="intelligence-tabs" aria-label="Intelligence views"><button type="button" className={tab === 'NOW' ? 'is-active' : ''} onClick={() => setTab('NOW')}><Zap size={15} />NOW</button><button type="button" className={tab === 'SUGGESTIONS' ? 'is-active' : ''} onClick={() => setTab('SUGGESTIONS')}><Lightbulb size={15} />SUGGESTIONS{suggestionCount > 0 && <span>{suggestionCount}</span>}</button><button type="button" className={tab === 'ASK' ? 'is-active' : ''} onClick={() => setTab('ASK')}><MessageCircle size={15} />ASK CASAHOST</button></nav>

        {tab === 'NOW' && <section className="intelligence-now" aria-labelledby="intelligence-now-title"><div className="intelligence-now-orbit"><Moon size={20} aria-hidden="true" /><span>QUIETLY AWARE</span></div><h3 id="intelligence-now-title">{nowPresentation?.now?.title ?? 'Nothing needs your attention right now.'}</h3><p>{nowPresentation?.message ?? nowPresentation?.now?.summary ?? 'CasaHost will surface a meaningful insight here when your property has something worth your attention.'}</p>{nowPresentation?.type === 'NOW_EXPLANATION' && <div className="intelligence-evidence"><span><Check size={13} />Grounded in your property</span><span><Clock3 size={13} />No action taken</span></div>}<button type="button" className="intelligence-text-link" onClick={() => { setTab('ASK'); setDraft('What is happening in my property right now?'); }}>Ask what is happening <ArrowUpRight size={14} /></button></section>}

        {tab === 'SUGGESTIONS' && <section className="intelligence-suggestions" aria-labelledby="intelligence-suggestions-title"><div className="intelligence-section-heading"><div><p className="intelligence-eyebrow">CURATED FOR THIS PROPERTY</p><h3 id="intelligence-suggestions-title">Suggestions</h3></div><span className="intelligence-count">{suggestionCount} available</span></div>{suggestionCount === 0 && <div className="intelligence-empty"><Sparkles size={18} /><p>No suggestions need your attention.</p><small>CasaHost will keep watching for a useful next step.</small></div>}{suggestionCount > 0 && <div className="intelligence-suggestion-list">{(recommendations.data ?? []).slice(0, 3).map((item) => <div key={item.id} className="intelligence-suggestion-row"><span className="intelligence-suggestion-icon"><Lightbulb size={16} /></span><div><strong>{item.title ?? item.type ?? 'Recommendation'}</strong><small>{item.suggestedLocalTime ?? item.explanation?.summary ?? 'A property-aware suggestion'}</small></div><button type="button" aria-label={`Ask about ${item.title ?? 'suggestion'}`} onClick={() => { setTab('ASK'); setDraft(`Why did you suggest ${item.title ?? 'this'}?`); }}><ChevronRight size={16} /></button></div>)}</div>}<Link className="intelligence-outline-cta" href="/recommendations">View all suggestions <ArrowUpRight size={14} /></Link></section>}

        {tab === 'ASK' && <section className="intelligence-chat" aria-labelledby="intelligence-chat-title"><div className="intelligence-context-row"><span className="intelligence-eyebrow" id="intelligence-chat-title">ASK CASAHOST</span>{(assistant.state.data?.contextChips ?? []).slice(0, 3).map((chip) => <span className="intelligence-chip" key={`${chip.kind}-${chip.label}`}>{chip.label}</span>)}</div><div className="intelligence-messages scrollbar-hidden" ref={scrollRef} aria-live="polite">{historicalPresentations.length === 0 && localTurns.length === 0 && <div className="intelligence-welcome"><span className="intelligence-welcome-mark"><Bot size={22} /></span><h3>Your property, understood.</h3><p>Ask about rooms, devices, schedules, scenes, or suggestions. I’ll check with CasaHost before I answer.</p></div>}{historicalPresentations.map((item) => <AssistantPresentationCard key={item.id} item={item} propertyName={selectedProperty?.name} onConfirm={confirmProposal} onCancel={cancelProposal} onChoice={send} confirming={assistant.confirm.isPending || assistant.cancel.isPending} />)}{localTurns.map((turn) => <React.Fragment key={turn.id}><div className="assistant-owner-bubble"><span className="sr-only">You said</span>{turn.ownerText}</div>{turn.response ? <AssistantPresentationCard item={turn.response} propertyName={selectedProperty?.name} onConfirm={confirmProposal} onCancel={cancelProposal} onChoice={send} confirming={assistant.confirm.isPending || assistant.cancel.isPending} /> : turn.failed ? <div className="assistant-card assistant-text-card is-error"><CircleAlert size={15} /><p>CasaHost could not complete that request. Please try again.</p></div> : null}</React.Fragment>)}{assistant.sendTurn.isPending && <div className="intelligence-thinking"><Loader2 size={15} className="animate-spin" />Checking your property…</div>}</div><div className="intelligence-quick-prompts">{QUICK_PROMPTS.map((prompt) => <button type="button" key={prompt.label} onClick={() => send(prompt.value)} disabled={!propertyId || assistant.sendTurn.isPending}>{prompt.label}</button>)}</div><form className="intelligence-composer" onSubmit={(event) => { event.preventDefault(); send(draft); }}><textarea value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); send(draft); } }} placeholder="Ask CasaHost…" aria-label="Ask CasaHost" rows={1} disabled={!propertyId || assistant.sendTurn.isPending} /><button type="submit" aria-label="Send message" disabled={!draft.trim() || !propertyId || assistant.sendTurn.isPending}><Send size={16} /></button></form><p className="intelligence-composer-hint"><Command size={12} /> Enter to send · Shift + Enter for a new line</p></section>}
        <p className="intelligence-announcement sr-only" aria-live="polite">{announcement}</p>
      </div>
    </div>}
  </>;
}

function AssistantPresentationCard({ item, propertyName, onConfirm, onCancel, onChoice, confirming }: { item: AssistantPresentation; propertyName?: string; onConfirm: (proposalId: string) => void; onCancel: (proposalId: string) => void; onChoice?: (value: string) => void; confirming: boolean }) {
  const proposal = proposalOf(item);
  if (item.type === 'CLARIFICATION') return <div className="assistant-card assistant-text-card"><CircleAlert size={15} /><div><p>{item.message ?? 'I need one more detail before I continue.'}</p>{item.options && <div className="assistant-choice-list">{item.options.map((option) => <OwnerButton key={option.id} variant="ghost" onClick={() => onChoice ? onChoice(option.label) : window.dispatchEvent(new CustomEvent('casahost-assistant-choice', { detail: option.label }))}>{option.label}<ChevronRight size={13} /></OwnerButton>)}</div>}</div></div>;
  if (item.scheduleEvidence) return <ScheduleEvidenceCard item={item} />;
  if (item.type === 'DEVICE_ACTION_PROPOSAL' && item.deviceProposal) return <div className="assistant-card assistant-proposal-card"><CardKicker label="DEVICE ACTION" icon={<Zap size={14} />} /><h4>{item.deviceProposal.action.replaceAll('_', ' ')} <span>{item.deviceProposal.deviceName}</span></h4><p>{item.deviceProposal.roomName ?? 'Property device'} · {propertyName ?? item.deviceProposal.propertyName ?? 'Active property'}</p>{isPending(item.deviceProposal.confirmationState) ? <ProposalActions proposalId={item.deviceProposal.proposalId} onConfirm={onConfirm} onCancel={onCancel} confirming={confirming} primary="Confirm action" /> : <span className="assistant-result-status">{item.deviceProposal.confirmationState.replaceAll('_', ' ')}</span>}</div>;
  if (item.type === 'DEVICE_ACTION_RESULT' && item.deviceResult) return <div className="assistant-card assistant-result-card"><CardKicker label="ACTION RESULT" icon={<Check size={14} />} /><h4>{item.deviceResult.deviceName ?? 'Device action'}</h4><p>{item.message ?? 'CASAHOST returned an authoritative action result.'}</p><span className="assistant-result-status">{item.deviceResult.status.replaceAll('_', ' ')}</span></div>;
  if (item.type === 'DEVICE_ACTION_PENDING' && item.deviceResult) return <div className="assistant-card assistant-proposal-card"><CardKicker label="DEVICE COMMAND" icon={<Loader2 size={14} />} /><h4>{item.deviceResult.deviceName ?? 'Device action'}</h4><p>{item.message ?? 'The command was sent and is waiting for device confirmation.'}</p><span className="assistant-result-status">Awaiting device confirmation</span></div>;
  if (item.type === 'SCHEDULE_PROPOSAL' && item.scheduleProposal) return <div className="assistant-card assistant-proposal-card"><CardKicker label="SCHEDULE PROPOSAL" icon={<Clock3 size={14} />} /><h4>{item.scheduleProposal.action.replaceAll('_', ' ')} <span>{item.scheduleProposal.deviceName}</span></h4><div className="assistant-detail-grid"><span><small>WHEN</small><strong>{item.scheduleProposal.recurrence} · {item.scheduleProposal.localTime}</strong></span><span><small>TIMEZONE</small><strong>{item.scheduleProposal.timezone}</strong></span></div>{isPending(item.scheduleProposal.confirmationState) ? <ProposalActions proposalId={item.scheduleProposal.proposalId} onConfirm={onConfirm} onCancel={onCancel} confirming={confirming} primary="Create schedule" /> : <span className="assistant-result-status">{item.scheduleProposal.confirmationState.replaceAll('_', ' ')}</span>}</div>;
  if (item.type === 'SCHEDULE_CREATED' && item.scheduleCreated) return <div className="assistant-card assistant-result-card"><CardKicker label="SCHEDULE CREATED" icon={<Clock3 size={14} />} /><h4>{item.scheduleCreated.scheduleName}</h4><p>{item.scheduleCreated.recurrence ?? 'Scheduled'}{item.scheduleCreated.localTime ? ` · ${item.scheduleCreated.localTime}` : ''}</p>{item.scheduleCreated.timezone && <span className="assistant-result-status">{item.scheduleCreated.timezone}</span>}</div>;
  if (item.type === 'SCHEDULE_UPDATE_PROPOSAL' && item.scheduleUpdate) return <div className="assistant-card assistant-proposal-card"><CardKicker label="SCHEDULE UPDATE" icon={<Clock3 size={14} />} /><h4>{item.scheduleUpdate.scheduleReference}</h4><p>{item.message}</p><div className="assistant-detail-grid"><span><small>NEW TIME</small><strong>{item.scheduleUpdate.localTime}</strong></span></div>{isPending(item.scheduleUpdate.confirmationState) ? <ProposalActions proposalId={item.scheduleUpdate.proposalId} onConfirm={onConfirm} onCancel={onCancel} confirming={confirming} primary="Confirm update" /> : <span className="assistant-result-status">{item.scheduleUpdate.confirmationState.replaceAll('_', ' ')}</span>}</div>;
  if (item.type === 'SCHEDULE_UPDATED' && item.scheduleUpdateResult) return <div className="assistant-card assistant-result-card"><CardKicker label="SCHEDULE UPDATE" icon={<Clock3 size={14} />} /><h4>{item.scheduleUpdateResult.scheduleReference ?? 'Schedule'}</h4><p>{item.message}</p><span className="assistant-result-status">{item.scheduleUpdateResult.status}</span></div>;
  if (item.type === 'SCENE_PROPOSAL' && item.sceneProposal) return <div className="assistant-card assistant-proposal-card"><CardKicker label="SCENE PROPOSAL" icon={<Sparkles size={14} />} /><h4>{item.sceneProposal.sceneName}</h4><p>{item.sceneProposal.actions.length} actions · {propertyName ?? item.sceneProposal.propertyName ?? 'Active property'}</p><ol className="assistant-action-list">{item.sceneProposal.actions.map((action, index) => <li key={`${action.deviceName}-${index}`}><span>{index + 1}</span><strong>{action.action.replaceAll('_', ' ')}</strong><small>{action.deviceName}{action.roomName ? ` · ${action.roomName}` : ''}</small></li>)}</ol>{isPending(item.sceneProposal.confirmationState) ? <ProposalActions proposalId={item.sceneProposal.proposalId} onConfirm={onConfirm} onCancel={onCancel} confirming={confirming} primary="Create scene" /> : <span className="assistant-result-status">{item.sceneProposal.confirmationState.replaceAll('_', ' ')}</span>}</div>;
  if (item.type === 'SCENE_CREATED' && item.sceneCreated) return <div className="assistant-card assistant-result-card"><CardKicker label="SCENE CREATED" icon={<Sparkles size={14} />} /><h4>{item.sceneCreated.sceneName}</h4><p>{item.message ?? 'The scene is saved and ready for you.'}</p><span className="assistant-result-status">{item.sceneCreated.actionCount ?? 0} actions · not executed</span></div>;
  if (item.type === 'SCENE_RUN_PROPOSAL' && item.sceneRun) return <div className="assistant-card assistant-proposal-card"><CardKicker label="SCENE RUN" icon={<Sparkles size={14} />} /><h4>{item.sceneRun.sceneName}</h4><p>{item.message}</p>{isPending(item.sceneRun.confirmationState) ? <ProposalActions proposalId={item.sceneRun.proposalId} onConfirm={onConfirm} onCancel={onCancel} confirming={confirming} primary="Run scene" /> : <span className="assistant-result-status">{item.sceneRun.confirmationState.replaceAll('_', ' ')}</span>}</div>;
  if (item.type === 'SCENE_RUN_RESULT' && item.sceneRunResult) return <div className="assistant-card assistant-result-card"><CardKicker label="SCENE EXECUTION" icon={<Sparkles size={14} />} /><h4>{item.sceneRunResult.sceneReference ?? 'Scene'}</h4><p>{item.message}</p><span className="assistant-result-status">{item.sceneRunResult.status}{item.sceneRunResult.executionId ? ` · #${item.sceneRunResult.executionId}` : ''}</span></div>;
  if (item.type === 'AUTOMATION_PROPOSAL' && item.automationProposal) return <div className="assistant-card assistant-proposal-card"><CardKicker label="AUTOMATION CHANGE" icon={<Sparkles size={14} />} /><h4>{item.automationProposal.name || item.automationProposal.automationReference || 'Automation'}</h4><p>{item.message} · {item.automationProposal.action.replaceAll('_', ' ')}</p>{isPending(item.automationProposal.confirmationState) ? <ProposalActions proposalId={item.automationProposal.proposalId} onConfirm={onConfirm} onCancel={onCancel} confirming={confirming} primary="Confirm change" /> : <span className="assistant-result-status">{item.automationProposal.confirmationState.replaceAll('_', ' ')}</span>}</div>;
  if (item.type === 'AUTOMATION_RESULT' && item.automationResult) return <div className="assistant-card assistant-result-card"><CardKicker label="AUTOMATION RESULT" icon={<Check size={14} />} /><h4>{item.automationResult.automationReference || 'Automation'}</h4><p>{item.message}</p><span className="assistant-result-status">{item.automationResult.status.replaceAll('_', ' ')}</span></div>;
  if (item.type === 'TEXT' && typeof item.metadata?.tool === 'string' && item.metadata.data) return <AssistantToolReadCard item={item} />;
  if (item.type === 'WORKFLOW_PREVIEW' && item.workflow) return <div className="assistant-card assistant-workflow-card"><CardKicker label="WORKFLOW PREVIEW" icon={<Command size={14} />} /><h4>{item.workflow.title}</h4><ol className="assistant-workflow-list">{item.workflow.steps.map((step, index) => <WorkflowStep key={step.stepId} step={step} index={index} />)}</ol>{proposal && isPending(item.workflow.confirmationState) && <ProposalActions proposalId={proposal.proposalId} onConfirm={onConfirm} onCancel={onCancel} confirming={confirming} primary="Confirm workflow" />}{proposal && !isPending(item.workflow.confirmationState) && <span className="assistant-result-status">{item.workflow.confirmationState?.replaceAll('_', ' ') ?? item.workflow.status ?? 'COMPLETED'}</span>}</div>;
  if ((item.type === 'WORKFLOW_PROGRESS' || item.type === 'WORKFLOW_RESULT') && item.workflow) return <div className="assistant-card assistant-workflow-card"><CardKicker label={item.type === 'WORKFLOW_RESULT' ? 'WORKFLOW RESULT' : 'WORKFLOW PROGRESS'} icon={item.type === 'WORKFLOW_RESULT' ? <Check size={14} /> : <Loader2 size={14} />} /><h4>{item.workflow.title}</h4><span className="workflow-overall-status">{(item.workflow.status ?? 'PENDING').replaceAll('_', ' ')}</span><ol className="assistant-workflow-list">{item.workflow.steps.map((step, index) => <WorkflowStep key={step.stepId} step={step} index={index} />)}</ol></div>;
  if (item.type === 'RECOMMENDATION' && item.recommendations) return <div className="assistant-card assistant-recommendation-card"><CardKicker label="SUGGESTIONS" icon={<Lightbulb size={14} />} /><p>{item.message}</p><ul>{item.recommendations.map((recommendation, index) => <li key={recommendation.recommendationId}><strong>{index + 1}. {recommendation.title}</strong><small>{recommendation.summary ?? recommendation.roomName ?? 'Property recommendation'}</small></li>)}</ul></div>;
  if (item.type === 'NOW_INSIGHT' || item.type === 'NOW_EXPLANATION') return <div className="assistant-card assistant-now-card"><CardKicker label="NOW" icon={<Zap size={14} />} /><h4>{item.now?.title ?? 'Current property insight'}</h4><p>{item.message ?? item.now?.summary ?? 'No current insight is available.'}</p></div>;
  if (item.type === 'CONTEXT_EXPIRED') return <div className="assistant-card assistant-text-card is-error"><CircleAlert size={15} /><p>{item.message ?? 'This assistant context has expired. Start a new request to continue.'}</p></div>;
  return <div className={`assistant-card assistant-text-card ${item.type === 'SAFE_ERROR' ? 'is-error' : ''}`}>{item.type === 'SAFE_ERROR' ? <CircleAlert size={15} /> : <Bot size={15} />}<p>{item.message ?? 'CasaHost has no additional detail for this update.'}</p></div>;
}

function AssistantToolReadCard({ item }: { item: AssistantPresentation }) {
  const tool = String(item.metadata?.tool ?? 'read');
  const data = item.metadata?.data;
  const rows = Array.isArray(data) ? data : data && typeof data === 'object' ? [data] : [];
  const safe = (value: unknown) => typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  return <div className="assistant-card assistant-result-card"><CardKicker label={tool.replaceAll('_', ' ').toUpperCase()} icon={<Bot size={14} />} /><p>{item.message}</p>{rows.length === 0 ? <span className="assistant-result-status">No authorized result</span> : <ol className="assistant-action-list">{rows.slice(0, 20).map((row, index) => { const entry = row && typeof row === 'object' ? row as Record<string, unknown> : {}; const title = safe(entry.name) || safe(entry.displayName) || safe(entry.status) || safe(entry.reference) || `Item ${index + 1}`; const detail = [entry.localTime, entry.nextRunAt, entry.triggerType, entry.operation, entry.sourceField, entry.comparisonOperator].map(safe).filter(Boolean).join(' · '); const actions = Array.isArray(entry.actions) ? entry.actions.slice(0, 20) : []; return <li key={`${tool}-${index}`}><span>{index + 1}</span><strong>{title}</strong>{detail && <small>{detail}</small>}{actions.map((rawAction, actionIndex) => { const action = rawAction && typeof rawAction === 'object' ? rawAction as Record<string, unknown> : {}; return <small key={actionIndex}>{[safe(action.operation), safe(action.device), safe(action.room), action.enabled === false ? 'Disabled' : ''].filter(Boolean).join(' · ')}</small>; })}</li>; })}</ol>}</div>;
}

function ScheduleEvidenceCard({ item }: { item: AssistantPresentation }) {
  const schedules = item.scheduleEvidence ?? [];
  return <div className="assistant-card assistant-schedule-evidence-card">
    <CardKicker label="SCHEDULES" icon={<Clock3 size={14} />} />
    <h4>{item.message ?? 'Schedules currently visible in this property.'}</h4>
    {schedules.length === 0 ? <p className="assistant-schedule-empty">No schedules are currently visible.</p> : <ul className="assistant-schedule-list">{schedules.map((schedule, index) => <li key={`${schedule.name}-${index}`}><span className="assistant-schedule-status" data-enabled={schedule.enabled === false ? 'false' : 'true'} aria-hidden="true" /><div><strong>{schedule.name}</strong><small>{[schedule.localTime, schedule.recurrenceType, schedule.timezone].filter(Boolean).join(' · ') || schedule.sceneName || schedule.action || 'Property schedule'}</small></div></li>)}</ul>}
  </div>;
}

function CardKicker({ label, icon }: { label: string; icon: React.ReactNode }) { return <div className="assistant-card-kicker"><span>{icon}</span>{label}<span className="assistant-card-kicker-line" /></div>; }
function isPending(value?: string) { return value === 'PENDING_CONFIRMATION' || value === 'CONFIRMATION_REQUIRED'; }
function ProposalActions({ proposalId, onConfirm, onCancel, confirming, primary }: { proposalId: string; onConfirm: (proposalId: string) => void; onCancel: (proposalId: string) => void; confirming: boolean; primary: string }) { return <div className="assistant-proposal-actions"><OwnerButton variant="ghost" onClick={() => onCancel(proposalId)} disabled={confirming}><X size={14} />Cancel</OwnerButton><OwnerButton variant="primary" onClick={() => onConfirm(proposalId)} loading={confirming}><Check size={14} />{primary}</OwnerButton></div>; }
function WorkflowStep({ step, index }: { step: AssistantWorkflowStep; index: number }) { const icon = step.status === 'SUCCESS' || step.status === 'SUCCEEDED' ? <Check size={12} /> : step.status === 'RUNNING' ? <Loader2 size={12} className="animate-spin" /> : <span>{index + 1}</span>; return <li className={`workflow-step workflow-step-${step.status.toLowerCase()}`}><span>{icon}</span><strong>{step.label}</strong><small>{step.detail ?? step.status.replaceAll('_', ' ')}</small></li>; }
