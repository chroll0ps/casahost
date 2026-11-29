import { Check } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

interface StepperStepDef {
  readonly num: number;
  readonly title: string;
  readonly sub: string;
  readonly pathSegment: string;
}

const ONBOARDING_6_STEPS: readonly StepperStepDef[] = [
  { num: 1, title: 'Property & Rooms', sub: 'Add property & rooms', pathSegment: 'property' },
  { num: 2, title: 'Plan', sub: 'Choose plan / continue setup', pathSegment: 'plan' },
  { num: 3, title: 'Controller Nodes', sub: 'Configure property controllers', pathSegment: 'controllers' },
  { num: 4, title: 'Devices & Equipment', sub: 'Add controllable equipment', pathSegment: 'devices' },
  { num: 5, title: 'Bindings & Capabilities', sub: 'Configure technical mappings', pathSegment: 'bindings' },
  { num: 6, title: 'Activation', sub: 'Review & activate', pathSegment: 'activation' },
];

export function OnboardingStepper({
  activeStep,
  houseId,
  completedMaxStep = activeStep - 1,
}: {
  readonly activeStep: number;
  readonly houseId: string;
  readonly completedMaxStep?: number;
}) {
  const navigate = useNavigate();

  return (
    <ol className="onboarding-stepper" aria-label="Property onboarding progress" style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', height: 61, padding: '0 16px', margin: '0 0 14px', listStyle: 'none', border: '1px solid #e8eaed', borderRadius: 11, background: '#fff' }}>
      {ONBOARDING_6_STEPS.map((st, index) => {
        const isCurrent = activeStep === st.num;
        const isCompleted = completedMaxStep >= st.num;
        // Navigation Rule: Only previous completed steps or current step are clickable. Future/pending steps are DISABLED.
        const isClickable = isCompleted || isCurrent;
        const targetPath = st.num === 1
          ? `/admin/housings/${houseId}/onboarding/property`
          : `/admin/housings/${houseId}/onboarding/${st.pathSegment}`;

        return (
          <li
            key={st.num}
            aria-current={isCurrent ? 'step' : undefined}
            className={`${isCurrent ? 'active' : ''} ${isCompleted ? 'completed' : ''}`}
            title={!isClickable ? 'Complete the current step to continue.' : undefined}
            onClick={() => {
              if (isClickable && !isCurrent && houseId && houseId !== 'new' && houseId !== 'draft-property-setup') {
                void navigate(targetPath);
              }
            }}
            style={{
              position: 'relative',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              minWidth: 0,
              cursor: isClickable ? (isCurrent ? 'default' : 'pointer') : 'not-allowed',
              opacity: !isClickable ? 0.6 : 1,
            }}
          >
            <span
              style={{
                position: 'relative',
                zIndex: 1,
                display: 'grid',
                width: 28,
                height: 28,
                placeItems: 'center',
                flex: '0 0 auto',
                borderRadius: '50%',
                fontSize: 10,
                fontWeight: 700,
                color: isCurrent || isCompleted ? '#ffffff' : '#33383f',
                background: isCurrent ? 'linear-gradient(135deg,#ff772f,#ee561b)' : isCompleted ? '#20b15a' : '#f0f2f5',
                boxShadow: isCurrent ? '0 3px 8px rgba(239,91,31,.22)' : 'none',
              }}
            >
              {isCompleted ? <Check size={14} /> : st.num}
            </span>
            <div style={{ position: 'relative', zIndex: 1, background: 'white', paddingRight: 6, minWidth: 0, overflow: 'hidden' }}>
              <strong style={{ display: 'block', fontSize: 10, fontWeight: 700, color: isCurrent ? '#f05d25' : isCompleted ? '#166534' : '#17191d', whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden', lineHeight: '14px' }}>
                {st.title}
              </strong>
              <small style={{ display: 'block', color: isCurrent ? '#f05d25' : isCompleted ? '#20b15a' : '#818792', fontSize: 8, whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden', lineHeight: '12px' }}>
                {st.sub}
              </small>
            </div>
            {index < 5 && <i aria-hidden="true" style={{ position: 'absolute', left: 110, right: 8, top: '50%', borderTop: '1px dashed #ccd0d5' }} />}
          </li>
        );
      })}
    </ol>
  );
}
