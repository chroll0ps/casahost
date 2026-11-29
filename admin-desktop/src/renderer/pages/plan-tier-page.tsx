import {
  BarChart3, Bell, Building2, Check, ChevronDown, ChevronLeft, ChevronRight, Crown,
  Gauge, HardDrive, House, Menu, PanelRightOpen, RefreshCw, Search,
  Shield, ShieldCheck, Siren, Snowflake, Users, Waves, Wifi,
  Wrench, X, Zap, type LucideIcon,
} from 'lucide-react';
import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { NavLink, useNavigate, useParams } from 'react-router-dom';

import dashboardAssetStrip from '../assets/images/dashboard-kpis-admin-strip.png';
import { CasahostWordmark } from '../components/casahost-wordmark';
import { OnboardingStepper } from '../components/onboarding-stepper';
import { Drawer } from '../components/ui/overlays';
import { calculateOnboardingSummary } from '../domain/onboarding-calculations';
import { evaluatePlanSelection, type PlanEligibilityEvaluation } from '../domain/plan-eligibility';
import { usePlanEligibilityQuery } from '../hooks/use-platform-queries';
import { RepositoryError } from '../repositories/interfaces';
import { useOnboardingDraftStore } from '../stores/onboarding-draft-store';
import type { ManagementPlan, ManagementPlanId, PlanModuleCode, PlanModuleId } from '../types/domain';
import './dashboard-page.css';
import './housings-portfolio-page.css';
import './property-onboarding-page.css';
import './plan-tier-page.css';

const navigation: readonly { readonly label: string; readonly icon: LucideIcon; readonly to: string }[] = [
  { label: 'Overview', icon: House, to: '/admin/dashboard' },
  { label: 'Villas', icon: Building2, to: '/admin/housings' },
  { label: 'Clients', icon: Users, to: '/admin/users' },
  { label: 'Devices', icon: HardDrive, to: '/admin/devices' },
];

const moduleIcons: Readonly<Record<PlanModuleCode, LucideIcon>> = {
  ENERGY_MONITORING: Zap, HVAC_SUPERVISION: Snowflake, SMART_SECURITY: ShieldCheck,
  VIP_GUEST_ACCESS: Crown, WATER_LEAK_DETECTION: Waves, PMS_SYNC: RefreshCw,
  PREVENTIVE_MAINTENANCE: Wrench,
};

const moduleTones: Readonly<Record<PlanModuleCode, string>> = {
  ENERGY_MONITORING: 'green', HVAC_SUPERVISION: 'blue', SMART_SECURITY: 'violet',
  VIP_GUEST_ACCESS: 'gold', WATER_LEAK_DETECTION: 'water', PMS_SYNC: 'cyan',
  PREVENTIVE_MAINTENANCE: 'orange',
};

const money = (value: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: Number.isInteger(value) ? 0 : 2 }).format(value);
const formatCategory = (value: string) => value.split('_').map((part) => part[0] + part.slice(1).toLowerCase()).join(' ');

function AdminCrop() {
  return <span aria-hidden="true" className="portfolio-admin-crop" style={{ backgroundImage: `url(${dashboardAssetStrip})`, backgroundPosition: '100% center' }} />;
}



function PlanEmblem({ plan }: { readonly plan: ManagementPlan }) {
  return <span className={`plan-emblem plan-emblem--${plan.tier.toLowerCase()}`} aria-hidden="true"><Shield size={23} /><span>{plan.tier.slice(0, 1)}</span></span>;
}

function PlanCard({ plan, selected, recommended, onSelect, onArrow }: {
  readonly plan: ManagementPlan; readonly selected: boolean; readonly recommended: boolean;
  readonly onSelect: () => void; readonly onArrow: (direction: -1 | 1) => void;
}) {
  return <article className={`plan-card plan-card--${plan.tier.toLowerCase()} ${selected ? 'is-selected' : ''}`}>
    {plan.tier === 'GOLD' && <span className="plan-card__popular">Most Popular</span>}
    {recommended && <span className="plan-card__recommended">Recommended</span>}
    <PlanEmblem plan={plan} />
    <h3>{plan.name}</h3><p>{plan.positioningLine}</p>
    <strong className="plan-card__price">{plan.monthlyBasePrice === null ? 'Custom' : money(plan.monthlyBasePrice)}{plan.monthlyBasePrice !== null && <small>/month</small>}</strong>
    <span className="plan-card__billing">{plan.monthlyBasePrice === null ? 'Contact Sales' : 'Billed monthly'}</span>
    <ul>
      <li><HardDrive /> <span>{plan.maximumDeviceInstances ? `Up to ${plan.maximumDeviceInstances} Devices` : 'Unlimited Devices'}</span></li>
      <li><Users /> <span>{plan.supportLevel}</span></li><li><BarChart3 /> <span>{plan.analyticsLevel}</span></li>
      <li><ShieldCheck /> <span>{plan.securityLevel}</span></li><li><Wrench /> <span>{plan.maintenanceLevel}</span></li>
    </ul>
    <button type="button" role="radio" aria-label={`${plan.name} plan${selected ? ', selected' : ''}`} aria-checked={selected} tabIndex={selected ? 0 : -1} onClick={onSelect} onKeyDown={(event) => {
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') { event.preventDefault(); onArrow(1); }
      if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') { event.preventDefault(); onArrow(-1); }
    }}>{selected ? <><Check size={12} /> Selected</> : 'Select Plan'}</button>
  </article>;
}

function SelectionSummary({ evaluation, onBack, onContinue }: {
  readonly evaluation: PlanEligibilityEvaluation; readonly onBack: () => void; readonly onContinue: () => void;
}) {
  const { selectedPlan: plan, capacity, pricing } = evaluation;
  const selected = evaluation.moduleEligibility.filter((item) => item.selected);
  const discountApplied = !pricing.custom && (pricing.discount ?? 0) > 0;
  return <div className="plan-summary-content">
    <h2>Your Selection Summary</h2>
    <h3>Selected Plan</h3><article className="plan-summary-plan"><PlanEmblem plan={plan} /><span><strong>{plan.name} Plan</strong><small>{plan.positioningLine}</small></span><b>{plan.monthlyBasePrice === null ? 'Custom' : money(plan.monthlyBasePrice)}{plan.monthlyBasePrice !== null && <small>/ month</small>}</b></article>
    <h3>Plan Inclusions</h3><ul className="plan-summary-inclusions"><li><Check /> {plan.maximumDeviceInstances ? `Up to ${plan.maximumDeviceInstances} Devices` : 'Unlimited Devices'}</li><li><Check /> {plan.supportLevel}</li><li><Check /> {plan.analyticsLevel}</li><li><Check /> {plan.securityLevel}</li><li><Check /> {plan.maintenanceLevel}</li></ul>
    <h3>Selected Modules ({selected.length})</h3><ul className="plan-summary-modules">{selected.map((item) => { const Icon = moduleIcons[item.module.code]; return <li key={item.module.id}><Icon /><span>{item.module.name}{item.included && <small>Included</small>}</span><b>{item.included ? 'Included' : `${money(item.module.monthlyPrice)} /month`}</b></li>; })}</ul>
    <div className="plan-summary-capacity"><Gauge /><span><small>Estimated capacity</small><strong>{capacity.estimatedMinimum}–{capacity.estimatedMaximum} devices</strong></span><b className={capacity.fits ? 'fits' : 'exceeds'}>{capacity.fits ? 'Fits plan' : `Exceeds ${capacity.planMaximum}`}</b></div>
    {!capacity.fits && <p className="plan-capacity-warning" role="alert"><Siren /> Capacity exceeds this tier. Upgrade to {capacity.recommendedTier[0]}{capacity.recommendedTier.slice(1).toLowerCase()} to continue.</p>}
    <dl className="plan-pricing"><div><dt>Base plan</dt><dd>{pricing.custom ? 'Contact Sales' : money(pricing.basePrice ?? 0)}</dd></div><div><dt>Module add-ons</dt><dd>{pricing.custom ? 'Included in quote' : money(pricing.moduleAddOnPrice)}</dd></div><div><dt>Monthly Subtotal</dt><dd>{pricing.custom ? 'Custom quote' : money(pricing.subtotal ?? 0)}</dd></div><div><dt>Discount{discountApplied && plan.discountRule ? ` (${plan.discountRule.percentage}%)` : ''}</dt><dd>{pricing.custom ? 'Custom' : discountApplied ? `−${money(pricing.discount ?? 0)}` : plan.discountRule ? `Not applied · select ${plan.discountRule.moduleCountThreshold} add-ons` : 'Not applied'}</dd></div><div className="total"><dt>Monthly Total</dt><dd>{pricing.custom ? 'Contact Sales' : money(pricing.total ?? 0)}{!pricing.custom && <small>/month</small>}</dd></div></dl>
    <p className="plan-pricing-note">All prices are in USD. Taxes may apply.</p>
    <h3>Deployment Notes</h3><dl className="deployment-notes"><div><dt>Setup Time</dt><dd>{plan.deploymentNotes.setupTime}</dd></div><div><dt>Contract Term</dt><dd>{plan.deploymentNotes.contractTerm}</dd></div><div><dt>Payment</dt><dd>{plan.deploymentNotes.payment}</dd></div><div><dt>Cancellation</dt><dd>{plan.deploymentNotes.cancellation}</dd></div></dl>
    <div className="plan-summary-actions"><button type="button" onClick={onBack}>Back</button><button type="button" disabled={!capacity.fits} onClick={onContinue}>Continue <ChevronRight size={13} /></button></div>
  </div>;
}

function PageState({ kind, message, retry }: { readonly kind: 'loading' | 'error' | 'invalid'; readonly message?: string; readonly retry?: () => void }) {
  const navigate = useNavigate();
  return <div className={`dashboard-state ${kind !== 'loading' ? 'dashboard-state--error' : ''}`} role={kind === 'loading' ? 'status' : 'alert'}>
    {kind === 'loading' ? <RefreshCw className="dashboard-state__spinner" size={26} /> : <Crown size={28} />}
    <h1>{kind === 'loading' ? 'Preparing plans and eligibility' : kind === 'invalid' ? 'Onboarding draft is unavailable' : 'Plan eligibility is unavailable'}</h1>
    <p>{message ?? 'Commercial plan eligibility is decoupled from technical property provisioning. You can proceed directly with property and device setup.'}</p>
    {retry && <button type="button" onClick={retry}><RefreshCw size={14} /> Retry plans</button>}
    <button type="button" onClick={() => void navigate(kind === 'invalid' ? '/admin/housings/new' : '/admin/housings')}>{kind === 'invalid' ? 'Return to Property Details' : 'Return to Housings Portfolio'}</button>
  </div>;
}

function PlanTierContent({ evaluation, onboardingId }: { readonly evaluation: PlanEligibilityEvaluation; readonly onboardingId: string }) {
  const navigate = useNavigate();
  const draft = useOnboardingDraftStore((state) => state.draft);
  const setPlanSelection = useOnboardingDraftStore((state) => state.setPlanSelection);
  const [sidebarOpen, setSidebarOpen] = useState(false); const [summaryOpen, setSummaryOpen] = useState(false); const [announcement, setAnnouncement] = useState('');
  const navToggleRef = useRef<HTMLButtonElement>(null); const navPanelRef = useRef<HTMLElement>(null); const summaryToggleRef = useRef<HTMLButtonElement>(null);
  const summary = calculateOnboardingSummary(draft);

  const storeEvaluation = (next: PlanEligibilityEvaluation, announce: string) => {
    setPlanSelection({ selectedPlanId: next.selectedPlan.id, selectedTier: next.selectedPlan.tier, selectedModuleIds: next.selectedModuleIds, pricing: { subtotal: next.pricing.subtotal, discount: next.pricing.discount, total: next.pricing.total, custom: next.pricing.custom }, updatedAt: new Date().toISOString() });
    setAnnouncement(next.reconciliationMessage ? `${announce} ${next.reconciliationMessage}` : announce);
  };
  const selectPlan = (planId: ManagementPlanId) => storeEvaluation(evaluatePlanSelection(evaluation.plans, evaluation.modules, draft, planId, evaluation.selectedModuleIds), `${evaluation.plans.find((plan) => plan.id === planId)?.name ?? 'Plan'} selected.`);
  const toggleModule = (moduleId: PlanModuleId) => {
    const selected = new Set(evaluation.selectedModuleIds);
    if (selected.has(moduleId)) selected.delete(moduleId); else selected.add(moduleId);
    const next = evaluatePlanSelection(evaluation.plans, evaluation.modules, draft, evaluation.selectedPlan.id, [...selected]);
    storeEvaluation(next, `${evaluation.modules.find((module) => module.id === moduleId)?.name ?? 'Module'} ${selected.has(moduleId) ? 'selected' : 'removed'}.`);
  };
  const cyclePlan = (currentIndex: number, direction: -1 | 1) => {
    const index = (currentIndex + direction + evaluation.plans.length) % evaluation.plans.length;
    const next = evaluation.plans[index]; if (next) { selectPlan(next.id); window.setTimeout(() => document.querySelectorAll<HTMLButtonElement>('[role="radio"]')[index]?.focus(), 0); }
  };
  const closeNav = () => { setSidebarOpen(false); window.setTimeout(() => navToggleRef.current?.focus(), 0); };
  const navKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') { event.preventDefault(); closeNav(); return; }
    if (event.key !== 'Tab' || !navPanelRef.current) return;
    const focusable = [...navPanelRef.current.querySelectorAll<HTMLElement>('button:not([disabled]),a[href]')]; const first = focusable[0]; const last = focusable.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  };
  const back = () => void navigate('/admin/housings/new');
  const continueFlow = () => {
    if (!evaluation.capacity.fits) { setAnnouncement('Continue is blocked because estimated capacity exceeds this plan.'); return; }
    storeEvaluation(evaluation, 'Plan selection saved. Opening activation placeholder.');
    void navigate(`/admin/housings/${onboardingId}/onboarding/controllers`);
  };

  return <div className="executive-dashboard property-onboarding plan-tier-page">
    <button ref={navToggleRef} className="dashboard-mobile-menu" type="button" aria-label="Open navigation" aria-controls="plan-tier-navigation" aria-expanded={sidebarOpen} onClick={() => { setSidebarOpen(true); window.setTimeout(() => navPanelRef.current?.querySelector<HTMLButtonElement>('button')?.focus(), 0); }}><Menu size={20} /></button>
    {sidebarOpen && <button type="button" className="dashboard-nav-scrim" aria-label="Close navigation overlay" onClick={closeNav} />}
    <aside ref={navPanelRef} id="plan-tier-navigation" className={`dashboard-sidebar ${sidebarOpen ? 'dashboard-sidebar--open' : ''}`} role={sidebarOpen ? 'dialog' : undefined} aria-modal={sidebarOpen || undefined} aria-label={sidebarOpen ? 'Primary navigation menu' : undefined} onKeyDown={navKeyDown}>
      <div className="dashboard-brand"><CasahostWordmark /></div><button className="dashboard-sidebar-close" type="button" aria-label="Close navigation" onClick={closeNav}><X size={18} /></button>
      <nav aria-label="Primary navigation">{navigation.map(({ label, icon: Icon, to }) => <NavLink key={label} to={to} onClick={() => setSidebarOpen(false)} className={() => label === 'Villas' ? 'active' : ''}><Icon size={16} /><span>{label}</span></NavLink>)}</nav><button className="dashboard-collapse" type="button"><ChevronLeft size={15} /> Collapse</button>
    </aside>
    <header className="dashboard-topbar"><h1>Management Plan &amp; Tier</h1><label className="global-search"><Search size={14} /><span className="sr-only">Search villas, clients, devices</span><input placeholder="Search villas, clients, devices…" /></label><button ref={summaryToggleRef} className="onboarding-summary-trigger" type="button" aria-label="Open selection summary" aria-expanded={summaryOpen} onClick={() => setSummaryOpen(true)}><PanelRightOpen size={16} /> Summary</button><button className="notification-button" type="button" aria-label="View 7 active notifications"><Bell size={18} /><span>7</span></button><button className="admin-identity" type="button"><AdminCrop /><span><strong>Admin</strong><small>Casahost Admin</small></span><ChevronDown size={13} /></button></header>
    <main className="plan-tier-main"><OnboardingStepper activeStep={2} houseId={onboardingId} completedMaxStep={1} /><div className="plan-tier-workspace">
      <div className="plan-tier-content"><section className="plan-choice-section"><h2>Choose Your Management Plan</h2><p>Select the plan that best fits your property portfolio and operational needs.</p><span id="plan-scroll-guidance" className="plan-scroll-hint">Scroll horizontally to compare all four plans. Arrow keys change the focused selection.</span><div className="plan-card-grid" role="radiogroup" aria-label="Management plans" aria-describedby="plan-scroll-guidance">{evaluation.plans.map((plan, index) => <PlanCard key={plan.id} plan={plan} selected={plan.id === evaluation.selectedPlan.id} recommended={plan.tier === summary.recommendedPlan.toUpperCase() || plan.tier === evaluation.capacity.recommendedTier} onSelect={() => selectPlan(plan.id)} onArrow={(direction) => cyclePlan(index, direction)} />)}</div></section>
      <section className="plan-module-section"><h2>Enhance Your Plan <small>(Optional Modules)</small></h2><p>Add powerful modules to extend your capabilities.</p><div className="plan-module-grid">{evaluation.moduleEligibility.map((item) => { const Icon = moduleIcons[item.module.code]; const detailId = `module-details-${item.module.id}`; const reasonId = item.unavailableReason ? `reason-${item.module.id}` : undefined; return <article key={item.module.id} className={`plan-module plan-module--${moduleTones[item.module.code]} ${item.selected ? 'is-selected' : ''} ${!item.eligible ? 'is-unavailable' : ''}`}>
        <span className="plan-module__icon"><Icon size={18} /></span><span className="plan-module__copy"><strong>{item.module.name}</strong>{item.recommended && <em>Recommended</em>}<small>{item.module.description}</small><b>{item.included ? 'Included' : `${money(item.module.monthlyPrice)} /month`}</b>{item.unavailableReason && <span id={reasonId} className="plan-module__reason">{item.unavailableReason}</span>}</span>
        <label className="plan-module__toggle"><span className="sr-only">Select {item.module.name}</span><input type="checkbox" checked={item.selected} disabled={!item.eligible || item.included} aria-describedby={[reasonId, detailId].filter(Boolean).join(' ')} onChange={() => toggleModule(item.module.id)} /></label>
        <details id={detailId} className="plan-module__details"><summary>Eligibility details</summary><dl><div><dt>Required devices</dt><dd>{item.module.requiredDeviceCategories.map(formatCategory).join(', ') || 'None'}</dd></div><div><dt>Recommended</dt><dd>{item.module.recommendedDeviceCategories.map(formatCategory).join(', ') || 'None'}</dd></div><div><dt>Prerequisites</dt><dd>{item.module.prerequisites.join('; ') || 'None'}</dd></div>{item.unavailableReason && <div><dt>Availability</dt><dd>{item.unavailableReason}</dd></div>}</dl></details>
      </article>; })}</div></section>
      <section className="plan-device-eligibility" aria-label="Enabled device categories"><Wifi /><span><strong>Contract-enabled device categories</strong><small>{evaluation.enabledDeviceCategories.length ? evaluation.enabledDeviceCategories.map((value) => value[0] + value.slice(1).toLowerCase()).join(' · ') : 'Select eligible modules to enable device categories.'}</small></span></section>
      </div><aside className="plan-selection-summary" aria-label="Your selection summary"><SelectionSummary evaluation={evaluation} onBack={back} onContinue={continueFlow} /></aside>
    </div></main>
    <Drawer open={summaryOpen} onOpenChange={(open) => { setSummaryOpen(open); if (!open) window.setTimeout(() => summaryToggleRef.current?.focus(), 0); }} title="Your Selection Summary" description="Plan, modules, capacity and monthly pricing."><SelectionSummary evaluation={evaluation} onBack={back} onContinue={continueFlow} /></Drawer>
    <footer className="dashboard-footer"><span>© 2025 Casahost. All rights reserved.</span><span>Casahost Admin v2.4.0</span><span>Data updated 2 mins ago <RefreshCw size={10} /></span></footer><div className="sr-only" role="status" aria-live="polite">{announcement}</div>
  </div>;
}

export function PlanTierPage() {
  const { houseId = '' } = useParams(); const draft = useOnboardingDraftStore((state) => state.draft);
  const summary = useMemo(() => calculateOnboardingSummary(draft), [draft]);
  const validLocalDraft = houseId !== draft.temporaryId || Boolean(draft.property.propertyName.trim() && summary.totalRooms > 0);
  const query = usePlanEligibilityQuery(validLocalDraft ? houseId : '', draft);
  if (!validLocalDraft) return <PageState kind="invalid" message="Property details and at least one room are required before selecting a management plan." />;
  if (query.isPending) return <PageState kind="loading" />;
  if (query.isError) {
    if (query.error instanceof RepositoryError && query.error.code === 'NOT_FOUND') return <PageState kind="invalid" message={query.error.message} />;
    return <PageState kind="error" message={query.error instanceof Error ? query.error.message : 'Unable to load plan eligibility.'} retry={() => void query.refetch()} />;
  }
  const evaluation = evaluatePlanSelection(query.data.plans, query.data.modules, draft, draft.planSelection?.selectedPlanId, draft.planSelection?.selectedModuleIds ?? []);
  return <PlanTierContent evaluation={evaluation} onboardingId={houseId} />;
}
