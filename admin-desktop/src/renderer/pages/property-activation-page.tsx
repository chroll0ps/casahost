import {
  CheckCircle2, ChevronLeft, ChevronRight, Crown, RefreshCw, Siren,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import dashboardAssetStrip from '../assets/images/dashboard-kpis-admin-strip.png';
import { calculateOnboardingSummary, ONBOARDING_ROOM_DEFINITIONS } from '../domain/onboarding-calculations';
import { useApplicationPlatform } from '../hooks/use-application-platform';
import { useOnboardingDraftStore } from '../stores/onboarding-draft-store';
import type { RoomType } from '../types/domain';
import './dashboard-page.css';
import './housings-portfolio-page.css';
import './property-onboarding-page.css';
import './plan-tier-page.css';

function AdminCrop() {
  return <span aria-hidden="true" className="portfolio-admin-crop" style={{ backgroundImage: `url(${dashboardAssetStrip})`, backgroundPosition: '100% center' }} />;
}

function ActivationStepper() {
  const steps = [
    ['Property Profile', 'Add property & rooms'],
    ['Plan & Tier', 'Choose plan & modules'],
    ['Property Activation', 'Review & activate'],
  ] as const;
  return (
    <ol className="onboarding-stepper plan-stepper" aria-label="Property onboarding progress">
      {steps.map(([title, description], index) => (
        <li
          key={title}
          className={index === 2 ? 'active' : 'complete'}
          aria-current={index === 2 ? 'step' : undefined}
        >
          <span>{index < 2 ? <CheckCircle2 size={12} /> : index + 1}</span>
          <div>
            <strong>{title}</strong>
            <small>{description}</small>
          </div>
          {index < 2 && <i aria-hidden="true" />}
        </li>
      ))}
    </ol>
  );
}

export function PropertyActivationPage() {
  const { houseId = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { services } = useApplicationPlatform();
  const draft = useOnboardingDraftStore((state) => state.draft);
  const clearDraft = useOnboardingDraftStore((state) => state.clearDraft);
  const [serverError, setServerError] = useState<string | null>(null);

  const summary = useMemo(() => calculateOnboardingSummary(draft), [draft]);

  const roomList = useMemo(() => {
    return (Object.entries(draft.roomQuantities) as Array<[RoomType, number]>)
      .filter(([, qty]) => qty > 0)
      .map(([type, qty]) => {
        const def = ONBOARDING_ROOM_DEFINITIONS.find((r) => r.type === type);
        return { type, name: def?.label || type, quantity: qty };
      });
  }, [draft.roomQuantities]);

  const activateMutation = useMutation({
    mutationFn: async () => {
      const flatRooms: Array<{ name: string; type: string }> = [];
      roomList.forEach((r) => {
        for (let i = 0; i < r.quantity; i += 1) {
          flatRooms.push({
            name: r.quantity > 1 ? `${r.name} ${i + 1}` : r.name,
            type: r.type,
          });
        }
      });

      return services.onboarding.activateProperty({
        propertyName: draft.property.propertyName || 'Villa Casablanca',
        propertyCode: draft.property.propertyCode || `VH-${Date.now().toString().slice(-4)}`,
        city: draft.property.city || 'Casablanca',
        address: draft.property.address || "Boulevard d'Anfa",
        ownerId: draft.property.ownerId || undefined,
        contractStartDate: draft.property.contractStartDate || undefined,
        rooms: flatRooms,
        planId: draft.planSelection?.selectedPlanId,
        selectedModuleIds: draft.planSelection?.selectedModuleIds,
      });
    },
    onSuccess: () => {
      clearDraft();
      void queryClient.invalidateQueries({ queryKey: ['housings-portfolio'] });
      void queryClient.invalidateQueries({ queryKey: ['housings'] });
      void navigate('/admin/housings');
    },
    onError: (err: Error) => {
      setServerError(err.message || 'Failed to activate property on backend.');
    },
  });

  const isValidDraft = Boolean(draft.property.propertyName.trim() && summary.totalRooms > 0);

  if (!isValidDraft) {
    return (
      <div className="dashboard-state dashboard-state--error" role="alert">
        <Siren size={28} />
        <h1>Onboarding draft incomplete</h1>
        <p>Please complete Step 1 (Property Details & Rooms) before property activation.</p>
        <button type="button" onClick={() => void navigate('/admin/housings/new')}>
          <ChevronLeft size={14} /> Return to Property Profile
        </button>
      </div>
    );
  }

  return (
    <div className="executive-dashboard property-onboarding plan-tier-page">
      <header className="dashboard-topbar">
        <h1>Property Activation</h1>
        <button className="admin-identity" type="button">
          <AdminCrop />
          <span>
            <strong>Admin</strong>
            <small>Casahost Admin</small>
          </span>
        </button>
      </header>

      <main className="plan-tier-main">
        <ActivationStepper />

        <div className="plan-tier-workspace" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 340px', gap: 20 }}>
          <div style={{ display: 'grid', gap: 16 }}>
            {serverError && (
              <div className="dashboard-state dashboard-state--error" role="alert">
                <p>{serverError}</p>
              </div>
            )}

            {/* Section 1: Property Profile & Owner */}
            <section className="portfolio-rail-card" style={{ background: '#ffffff', borderRadius: 10, padding: 20, border: '1px solid #e6e8ec' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
                <h2 style={{ fontSize: 15, margin: 0, fontWeight: 700, color: '#17191d' }}>Property Overview</h2>
                <span className="portfolio-status" style={{ background: '#eef8f2', color: '#29915d', padding: '4px 10px', borderRadius: 12, fontSize: 11, fontWeight: 600 }}>Ready for Activation</span>
              </div>
              <dl style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, margin: 0, fontSize: 12 }}>
                <div><dt style={{ color: '#717784', fontSize: 11 }}>Property Name</dt><dd style={{ margin: 0, fontWeight: 600, color: '#17191d' }}>{draft.property.propertyName}</dd></div>
                <div><dt style={{ color: '#717784', fontSize: 11 }}>Property Code</dt><dd style={{ margin: 0, fontWeight: 600, color: '#17191d' }}>{draft.property.propertyCode}</dd></div>
                <div><dt style={{ color: '#717784', fontSize: 11 }}>City & Location</dt><dd style={{ margin: 0, fontWeight: 600, color: '#17191d' }}>{draft.property.city || 'Casablanca'}, Morocco</dd></div>
                <div><dt style={{ color: '#717784', fontSize: 11 }}>Address</dt><dd style={{ margin: 0, fontWeight: 600, color: '#17191d' }}>{draft.property.address}</dd></div>
                <div><dt style={{ color: '#717784', fontSize: 11 }}>Contract Start Date</dt><dd style={{ margin: 0, fontWeight: 600, color: '#17191d' }}>{draft.property.contractStartDate || 'Immediate'}</dd></div>
              </dl>
            </section>

            {/* Section 2: Configured Rooms Summary */}
            <section className="portfolio-rail-card" style={{ background: '#ffffff', borderRadius: 10, padding: 20, border: '1px solid #e6e8ec' }}>
              <h2 style={{ fontSize: 15, margin: '0 0 14px', fontWeight: 700, color: '#17191d' }}>Configured Rooms ({summary.totalRooms})</h2>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                {roomList.map((r) => (
                  <div key={r.type} style={{ background: '#f7f8fa', border: '1px solid #e6e8ec', borderRadius: 8, padding: '8px 14px', fontSize: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
                    <strong style={{ color: '#17191d' }}>{r.name}</strong>
                    <span style={{ background: '#FF5A0A', color: '#fff', borderRadius: 10, padding: '1px 7px', fontSize: 11 }}>×{r.quantity}</span>
                  </div>
                ))}
              </div>
            </section>

            {/* Section 3: Management Plan Summary */}
            <section className="portfolio-rail-card" style={{ background: '#ffffff', borderRadius: 10, padding: 20, border: '1px solid #e6e8ec' }}>
              <h2 style={{ fontSize: 15, margin: '0 0 14px', fontWeight: 700, color: '#17191d' }}>Selected Management Plan</h2>
              <div style={{ display: 'flex', alignItems: 'center', gap: 14, background: '#fff5ef', border: '1px solid #ffcdb4', borderRadius: 8, padding: 14 }}>
                <Crown size={24} style={{ color: '#FF5A0A' }} />
                <div>
                  <strong style={{ fontSize: 14, color: '#17191d' }}>{summary.recommendedPlan} Plan</strong>
                  <p style={{ margin: '2px 0 0', fontSize: 12, color: '#717784' }}>Estimated Capacity: {summary.capacityMinimum}–{summary.capacityMaximum} devices</p>
                </div>
              </div>
            </section>
          </div>

          {/* Right Action Rail */}
          <aside className="plan-selection-summary" style={{ display: 'block', width: '100%' }}>
            <div className="plan-summary-content" style={{ background: '#ffffff', borderRadius: 10, padding: 20, border: '1px solid #e6e8ec' }}>
              <h2 style={{ fontSize: 16, margin: '0 0 14px', fontWeight: 700, color: '#17191d' }}>Activation Summary</h2>
              
              <div style={{ display: 'grid', gap: 12, marginBottom: 20, fontSize: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #f0f1f3', paddingBottom: 8 }}>
                  <span style={{ color: '#717784' }}>Total Rooms</span>
                  <strong style={{ color: '#17191d' }}>{summary.totalRooms} rooms</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #f0f1f3', paddingBottom: 8 }}>
                  <span style={{ color: '#717784' }}>Estimated Capacity</span>
                  <strong style={{ color: '#17191d' }}>{summary.capacityMinimum}–{summary.capacityMaximum} devices</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #f0f1f3', paddingBottom: 8 }}>
                  <span style={{ color: '#717784' }}>Readiness Score</span>
                  <strong style={{ color: '#20B15A' }}>{summary.readinessScore}%</strong>
                </div>
              </div>

              <div style={{ display: 'grid', gap: 10 }}>
                <button
                  type="button"
                  disabled={activateMutation.isPending}
                  onClick={() => activateMutation.mutate()}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    width: '100%',
                    padding: '12px 16px',
                    fontSize: 13,
                    fontWeight: 600,
                    color: '#ffffff',
                    background: '#FF5A0A',
                    border: 'none',
                    borderRadius: 8,
                    cursor: activateMutation.isPending ? 'not-allowed' : 'pointer',
                    boxShadow: '0 4px 12px rgba(255, 90, 10, 0.25)',
                    transition: 'all 0.15s ease',
                  }}
                >
                  {activateMutation.isPending ? (
                    <>
                      <RefreshCw className="dashboard-state__spinner" size={16} /> Activating Property…
                    </>
                  ) : (
                    <>
                      Activate Property Now <ChevronRight size={16} />
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={activateMutation.isPending}
                  onClick={() => void navigate(`/admin/housings/${houseId}/onboarding/plan`)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    width: '100%',
                    padding: '10px 16px',
                    fontSize: 12,
                    fontWeight: 500,
                    color: '#717784',
                    background: '#ffffff',
                    border: '1px solid #e6e8ec',
                    borderRadius: 8,
                    cursor: 'pointer',
                  }}
                >
                  <ChevronLeft size={14} /> Back to Plan Selection
                </button>
              </div>
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
