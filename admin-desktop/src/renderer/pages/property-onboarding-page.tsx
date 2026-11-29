import axios from 'axios';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Bath, BedDouble, Bell, Building2, CalendarDays, Car, CheckCircle2, ChevronDown,
  ChevronLeft, CircleEllipsis, CookingPot, Crown, DoorOpen,
  Footprints, HardDrive, House, ImagePlus, Info, LampDesk, Leaf, Menu, Minus,
  PanelRightOpen, Plus, RefreshCw, Search, Siren,
  Sofa, Trash2, UploadCloud, Users, Utensils, Waves, Wifi, X,
  type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { NavLink, useNavigate } from 'react-router-dom';
import { z } from 'zod';

import dashboardAssetStrip from '../assets/images/dashboard-kpis-admin-strip.png';
import villaStrip from '../assets/images/dashboard-villas-strip.png';
import { CasahostWordmark } from '../components/casahost-wordmark';
import { Footer } from '../components/layout/footer';
import { OnboardingStepper } from '../components/onboarding-stepper';
import { ConfirmDialog } from '../components/ui/confirm-dialog';
import { Drawer } from '../components/ui/overlays';
import {
  calculateOnboardingSummary, ONBOARDING_ROOM_DEFINITIONS, ONBOARDING_ROOM_MAX_QUANTITY,
} from '../domain/onboarding-calculations';
import { usePropertyOnboardingConfigurationQuery } from '../hooks/use-platform-queries';
import { useOptionalApplicationPlatform } from '../hooks/use-application-platform';
import { useQueryClient } from '@tanstack/react-query';
import { useOnboardingDraftStore } from '../stores/onboarding-draft-store';
import type { RoomType } from '../types/domain';
import type { OnboardingDraft } from '../types/onboarding-draft';
import './dashboard-page.css';
import './housings-portfolio-page.css';
import './property-onboarding-page.css';

const MAX_IMAGE_SIZE_BYTES = 10 * 1024 * 1024;
const APPROVED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

const propertySchema = z.object({
  propertyName: z.string().trim().min(3, 'Enter a meaningful property name.'),
  propertyCode: z.string().trim().min(1, 'Property code is required.').regex(/^[A-Z0-9]+(?:-[A-Z0-9]+)*$/, 'Use uppercase letters, numbers and hyphens only.'),
  ownerId: z.string().min(1, 'Select a property owner.'),
  city: z.string().min(1, 'Select a supported city.'),
  address: z.string().trim().min(8, 'Enter a complete property address.'),
  contractStartDate: z.string().refine((value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), 'Choose a valid contract start date.'),
});

type PropertyFormValues = z.infer<typeof propertySchema>;

const navigation: readonly { readonly label: string; readonly icon: LucideIcon; readonly to: string }[] = [
  { label: 'Overview', icon: House, to: '/admin/dashboard' },
  { label: 'Villas', icon: Building2, to: '/admin/housings' },
  { label: 'Clients', icon: Users, to: '/admin/users' },
  { label: 'Devices', icon: HardDrive, to: '/admin/devices' },
];

const roomIcons: Readonly<Record<RoomType, LucideIcon>> = {
  MASTER_SUITE: BedDouble,
  BEDROOM: BedDouble,
  BATHROOM: Bath,
  KITCHEN: CookingPot,
  GRAND_SALON: Sofa,
  DINING_ROOM: Utensils,
  OFFICE: LampDesk,
  POOL_TERRACE: Waves,
  GARAGE: Car,
  GUEST_SUITE: BedDouble,
  ENTRANCE: DoorOpen,
  GARDEN: Leaf,
  STAFF_ROOM: Footprints,
  OTHER: CircleEllipsis,
};

const roomTones: Readonly<Record<RoomType, string>> = {
  MASTER_SUITE: 'orange', BEDROOM: 'green', BATHROOM: 'blue', KITCHEN: 'violet',
  GRAND_SALON: 'orange', DINING_ROOM: 'orange', OFFICE: 'blue', POOL_TERRACE: 'blue',
  GARAGE: 'indigo', GUEST_SUITE: 'violet', ENTRANCE: 'orange', GARDEN: 'green',
  STAFF_ROOM: 'indigo', OTHER: 'gray',
};

function AdminCrop() {
  return <span aria-hidden="true" className="portfolio-admin-crop" style={{ backgroundImage: `url(${dashboardAssetStrip})`, backgroundPosition: '100% center' }} />;
}

function VillaAzureImage({ className = '' }: { readonly className?: string }) {
  return <span aria-hidden="true" className={`onboarding-villa-azure ${className}`} style={{ backgroundImage: `url(${villaStrip})` }} />;
}

function trapFocus(event: KeyboardEvent<HTMLElement>, panel: HTMLElement | null) {
  if (event.key !== 'Tab' || !panel) return;
  const focusable = Array.from(panel.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'));
  const first = focusable[0];
  const last = focusable.at(-1);
  if (!first || !last) return;
  if (event.shiftKey && (document.activeElement === first || !panel.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
  else if (!event.shiftKey && (document.activeElement === last || !panel.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
}

function OnboardingSkeleton() {
  return <div className="dashboard-state" aria-label="Loading onboarding configuration"><RefreshCw className="dashboard-state__spinner" size={24} /><h1>Preparing property onboarding</h1><p>Loading approved owners and deployment configuration…</p><div className="dashboard-skeleton-grid" aria-hidden="true">{Array.from({ length: 8 }, (_, index) => <span key={index} />)}</div></div>;
}

function OnboardingError({ message, retry }: { readonly message: string; readonly retry: () => void }) {
  return <div className="dashboard-state dashboard-state--error" role="alert"><Siren size={28} /><h1>Onboarding configuration is unavailable</h1><p>{message}</p><button type="button" onClick={retry}><RefreshCw size={15} /> Retry configuration</button></div>;
}



function FormField({ label, required = true, error, children }: { readonly label: string; readonly required?: boolean; readonly error: string | undefined; readonly children: React.ReactNode }) {
  return <label className="onboarding-field"><span>{label}{required && <b aria-hidden="true"> *</b>}</span>{children}{error && <small role="alert">{error}</small>}</label>;
}

function RoomCard({ type, quantity, onChange }: { readonly type: RoomType; readonly quantity: number; readonly onChange: (quantity: number) => void }) {
  const definition = ONBOARDING_ROOM_DEFINITIONS.find((item) => item.type === type);
  if (!definition) return null;
  const Icon = roomIcons[type];
  const selected = quantity > 0;
  return <article className={`onboarding-room onboarding-room--${roomTones[type]} ${selected ? 'is-selected' : ''}`} aria-label={`${definition.label}, quantity ${quantity}`}>
    <span className="onboarding-room__icon"><Icon size={18} strokeWidth={1.8} /></span>
    <div><strong>{definition.label}</strong><span className="onboarding-room__controls">
      <button type="button" aria-label={`Decrease ${definition.label} quantity`} disabled={quantity === 0} onClick={() => onChange(quantity - 1)}><Minus size={11} /></button>
      <output aria-live="polite" aria-label={`${definition.label} quantity`}>{quantity}</output>
      <button type="button" aria-label={`Increase ${definition.label} quantity`} disabled={quantity === ONBOARDING_ROOM_MAX_QUANTITY} onClick={() => onChange(quantity + 1)}><Plus size={11} /></button>
    </span></div>
    {selected && <CheckCircle2 className="onboarding-room__selected" size={14} aria-label="Selected" />}
  </article>;
}

function PropertySummary({ draft, previewUrl, ownerName, city, onContinue, onExit, busy }: {
  readonly draft: OnboardingDraft; readonly previewUrl: string | null; readonly ownerName: string;
  readonly city: string; readonly onContinue: () => void; readonly onExit: () => void; readonly busy: boolean;
}) {
  const summary = useMemo(() => calculateOnboardingSummary(draft), [draft]);
  return <div className="onboarding-summary-content">
    <div className="onboarding-summary-heading"><h2>Property Summary</h2><span><i /> Live Preview</span></div>
    {previewUrl ? <img className="onboarding-summary-image" src={previewUrl} alt={`Preview for ${draft.property.propertyName || 'new property'}`} /> : <VillaAzureImage className="onboarding-summary-image" />}
    <dl className="onboarding-summary-facts"><div><dt>Property Name</dt><dd>{draft.property.propertyName || '—'}</dd></div><div><dt>Property Code</dt><dd>{draft.property.propertyCode || '—'}</dd></div><div><dt>Location</dt><dd>{city ? `${city}, Morocco` : '—'}</dd></div><div><dt>Owner</dt><dd>{ownerName || '—'}</dd></div><div><dt>Contract Start</dt><dd>{draft.property.contractStartDate ? new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${draft.property.contractStartDate}T00:00:00Z`)) : '—'}</dd></div></dl>
    <div className="onboarding-summary-metrics" aria-live="polite"><article><Users size={16} /><span>Total Selected Rooms<strong>{summary.totalRooms}</strong><small>rooms & spaces</small></span></article><article><Wifi size={16} /><span>Estimated Device Capacity<strong>{summary.capacityMinimum}–{summary.capacityMaximum}</strong><small>devices</small></span></article></div>
    <article className="onboarding-plan"><Crown size={19} /><span><small>Recommended Plan</small><strong>{summary.recommendedPlan}</strong><em>Best Fit</em><small>{summary.recommendedPlan === 'Signature' ? 'Unlimited devices' : `Up to ${summary.recommendedPlan === 'Silver' ? 20 : summary.recommendedPlan === 'Gold' ? 75 : 200} devices`}</small></span><button type="button" onClick={() => document.getElementById('save-continue')?.focus()}>Review next <ChevronLeft size={12} /></button></article>
    <article className="onboarding-readiness"><div className="readiness-ring" style={{ '--score': `${summary.readinessScore * 3.6}deg` } as React.CSSProperties}><span>{summary.readinessScore}%</span></div><div><small>Readiness Score</small><strong>{summary.readinessScore >= 80 ? 'Excellent' : summary.readinessScore >= 60 ? 'Nearly ready' : 'Needs details'}</strong><p>Your property is {summary.readinessScore >= 80 ? 'ready for setup.' : 'being prepared for setup.'}</p></div><ul>{summary.checklist.map((item) => <li key={item.id} className={item.complete ? 'complete' : ''}>{item.label}{item.complete ? <CheckCircle2 size={10} /> : <span />}</li>)}</ul></article>
    <button id="save-continue" type="button" className="onboarding-continue" disabled={busy} onClick={onContinue}>{busy ? 'Saving…' : 'Save & Continue'} <ChevronLeft size={14} /></button>
    <button type="button" className="onboarding-exit" disabled={busy} onClick={onExit}>Save & Exit</button>
  </div>;
}

function PropertyOnboardingContent({ owners, cities }: { readonly owners: readonly { readonly id: string; readonly displayName: string }[]; readonly cities: readonly string[] }) {
  const draft = useOnboardingDraftStore((state) => state.draft);
  const setProperty = useOnboardingDraftStore((state) => state.setProperty);
  const setImage = useOnboardingDraftStore((state) => state.setImage);
  const setRoomQuantity = useOnboardingDraftStore((state) => state.setRoomQuantity);
  const markSaved = useOnboardingDraftStore((state) => state.markSaved);
  const clearDraft = useOnboardingDraftStore((state) => state.clearDraft);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [imageError, setImageError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const navToggleRef = useRef<HTMLButtonElement>(null);
  const summaryToggleRef = useRef<HTMLButtonElement>(null);
  const navCloseRef = useRef<HTMLButtonElement>(null);
  const navPanelRef = useRef<HTMLElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const previewUrlRef = useRef<string | null>(null);
  const navigate = useNavigate();
  const form = useForm<PropertyFormValues>({ resolver: zodResolver(propertySchema), defaultValues: draft.property, mode: 'onBlur' });
  const watched = useWatch({ control: form.control });

  useEffect(() => {
    setProperty({
      propertyName: watched.propertyName ?? '', propertyCode: watched.propertyCode ?? '', ownerId: watched.ownerId ?? '',
      city: watched.city ?? '', address: watched.address ?? '', contractStartDate: watched.contractStartDate ?? '',
    });
  }, [setProperty, watched.address, watched.city, watched.contractStartDate, watched.ownerId, watched.propertyCode, watched.propertyName]);

  useEffect(() => () => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
  }, []);

  const closeNavigation = useCallback(() => { setSidebarOpen(false); window.setTimeout(() => navToggleRef.current?.focus(), 0); }, []);
  useEffect(() => {
    if (!sidebarOpen) return undefined;
    navCloseRef.current?.focus();
    const close = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape') closeNavigation(); };
    document.addEventListener('keydown', close, true);
    return () => document.removeEventListener('keydown', close, true);
  }, [closeNavigation, sidebarOpen]);

  const handleImage = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    setImageError('');
    if (!file) return;
    if (!APPROVED_IMAGE_TYPES.has(file.type)) { setImageError('Choose an approved PNG, JPEG or WEBP image.'); event.target.value = ''; return; }
    if (file.size > MAX_IMAGE_SIZE_BYTES) { setImageError('Choose an image no larger than 10 MB.'); event.target.value = ''; return; }
    const nextPreviewUrl = URL.createObjectURL(file);
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    previewUrlRef.current = nextPreviewUrl;
    setPreviewUrl(nextPreviewUrl);
    setImage({ name: file.name, size: file.size, type: file.type, source: 'USER_FILE' });
    setStatusMessage(`${file.name} is ready for this onboarding draft.`);
  };

  const removeImage = () => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPreviewUrl(null);
    if (imageInputRef.current) imageInputRef.current.value = '';
    setImage(null);
    setStatusMessage('Property image removed from the draft.');
  };

  const platform = useOptionalApplicationPlatform();
  let queryClient: ReturnType<typeof useQueryClient> | null = null;
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    queryClient = useQueryClient();
  } catch {
    queryClient = null;
  }

  const submit = (destination: 'continue' | 'exit') => {
    if (isSaving) return;
    setStatusMessage('');
    void form.handleSubmit(async () => {
      const currentDraft = useOnboardingDraftStore.getState().draft;
      if (calculateOnboardingSummary(currentDraft).totalRooms === 0) {
        setStatusMessage('Define at least one room or space before saving.');
        document.getElementById('rooms-heading')?.focus();
        return;
      }
      setIsSaving(true);
      try {
        let createdPropertyId = 'draft-property-setup';
        if (platform?.services) {
          const roomList: { name: string; type: string }[] = [];
          Object.entries(currentDraft.roomQuantities).forEach(([type, count]) => {
            const def = ONBOARDING_ROOM_DEFINITIONS.find((item) => item.type === type);
            const baseName = def?.label || type;
            for (let i = 1; i <= count; i++) {
              roomList.push({ name: count > 1 ? `${baseName} ${i}` : baseName, type });
            }
          });

          const res = await platform.services.onboarding.activateProperty({
            propertyName: currentDraft.property.propertyName,
            propertyCode: currentDraft.property.propertyCode,
            ownerId: currentDraft.property.ownerId,
            city: currentDraft.property.city,
            address: currentDraft.property.address,
            rooms: roomList,
          });
          createdPropertyId = String(res.id);
          await queryClient?.invalidateQueries({ queryKey: ['onboarding-rooms', createdPropertyId] });
          await queryClient?.invalidateQueries({ queryKey: ['activation-readiness', createdPropertyId] });
          await queryClient?.invalidateQueries({ queryKey: ['housings-portfolio'] });
        }

        markSaved();
        setStatusMessage('Property profile and rooms saved successfully.');

        window.setTimeout(() => void navigate(destination === 'continue' ? `/admin/housings/${createdPropertyId}/onboarding/plan` : '/admin/housings'), 120);
      } catch (err: unknown) {
        setIsSaving(false);
        let msg = 'Unable to save property and rooms.';
        if (axios.isAxiosError(err)) {
          const body = err.response?.data as { message?: string; error?: string; errors?: Array<{ defaultMessage?: string; message?: string }> } | undefined;
          if (body?.message) {
            msg = body.message;
          } else if (body?.errors && body.errors.length > 0) {
            msg = body.errors.map((e) => e.defaultMessage || e.message).filter(Boolean).join('; ');
          } else if (err.message) {
            msg = err.message;
          }
        } else if (err instanceof Error) {
          msg = err.message;
        }
        setStatusMessage(msg);
      }
    }, () => { setIsSaving(false); setStatusMessage('Review the highlighted property details before saving.'); })();
  };

  const ownerName = owners.find((owner) => owner.id === draft.property.ownerId)?.displayName ?? '';
  const normalizedCode = (value: string) => value.toUpperCase().replace(/[^A-Z0-9-]/g, '').replace(/-{2,}/g, '-');

  return <div className="executive-dashboard property-onboarding">
    <button ref={navToggleRef} className="dashboard-mobile-menu" type="button" aria-label="Open navigation" aria-controls="onboarding-navigation" aria-expanded={sidebarOpen} onClick={() => setSidebarOpen(true)}><Menu size={20} /></button>
    {sidebarOpen && <button type="button" className="dashboard-nav-scrim" aria-label="Close navigation" onClick={closeNavigation} />}
    <aside ref={navPanelRef} id="onboarding-navigation" className={`dashboard-sidebar ${sidebarOpen ? 'dashboard-sidebar--open' : ''}`} role={sidebarOpen ? 'dialog' : undefined} aria-modal={sidebarOpen ? 'true' : undefined} aria-label={sidebarOpen ? 'Primary navigation menu' : undefined} onKeyDown={(event) => trapFocus(event, navPanelRef.current)}><div className="dashboard-brand"><CasahostWordmark /></div><button ref={navCloseRef} className="dashboard-sidebar-close" type="button" aria-label="Close navigation" onClick={closeNavigation}><X size={18} /></button><nav aria-label="Primary navigation">{navigation.map(({ label, icon: Icon, to }) => <NavLink key={label} to={to} onClick={() => setSidebarOpen(false)} className={label === 'Villas' ? 'active' : ''}><Icon size={16} strokeWidth={1.8} /><span>{label}</span></NavLink>)}</nav><button className="dashboard-collapse" type="button"><ChevronLeft size={15} /> Collapse</button></aside>
    <header className="dashboard-topbar"><h1>Onboard Property</h1><label className="global-search"><Search size={14} /><span className="sr-only">Search villas, clients, devices</span><input placeholder="Search villas, clients, devices…" /></label><button ref={summaryToggleRef} className="onboarding-summary-trigger" type="button" aria-label="Open live property summary" aria-expanded={summaryOpen} onClick={() => setSummaryOpen(true)}><PanelRightOpen size={16} /> Summary</button><button className="notification-button" type="button" aria-label="View 7 active notifications"><Bell size={18} /><span>7</span></button><button className="admin-identity" type="button"><AdminCrop /><span><strong>Admin</strong><small>Casahost Admin</small></span><ChevronDown size={13} /></button></header>
    <main className="onboarding-main"><OnboardingStepper activeStep={1} houseId="new" /><div className="onboarding-workspace">
      <form className="onboarding-form" onSubmit={(event) => event.preventDefault()} noValidate>
        <section className="onboarding-section onboarding-profile"><div className="onboarding-section-heading"><h2>Property Profile</h2><p>Enter the basic information about the property.</p><button type="button" onClick={() => setClearOpen(true)}><Trash2 size={11} /> Clear Draft</button></div>
          <div className="onboarding-profile-grid"><div className="onboarding-profile-column">
            <FormField label="Property Name" error={form.formState.errors.propertyName?.message}><input {...form.register('propertyName')} autoComplete="organization" /></FormField>
            <FormField label="Property Code" error={form.formState.errors.propertyCode?.message}><input {...form.register('propertyCode')} onInput={(event) => { event.currentTarget.value = normalizedCode(event.currentTarget.value); }} autoCapitalize="characters" spellCheck={false} /></FormField>
            <FormField label="City" error={form.formState.errors.city?.message}><select {...form.register('city')}><option value="">Select city</option>{cities.map((city) => <option key={city} value={city}>{city}</option>)}</select></FormField>
            <FormField label="Address" error={form.formState.errors.address?.message}><textarea {...form.register('address')} rows={3} /></FormField>
            <p className="onboarding-help"><Info size={12} /> You can edit these details later from the property settings.</p>
          </div><div className="onboarding-profile-column">
            {owners.length === 0 ? (
              <FormField label="Owner *" error={form.formState.errors.ownerId?.message}>
                <div className="empty-owner-box" style={{ padding: '10px 12px', border: '1px solid #fee2e2', borderRadius: 8, background: '#fff5f5' }}>
                  <p style={{ margin: '0 0 6px', fontSize: 12, fontWeight: 600, color: '#ef4444' }}>No Owner available. Create an Owner first.</p>
                  <button
                    type="button"
                    onClick={() => void navigate('/admin/users')}
                    style={{ fontSize: 11, padding: '4px 10px', background: '#ff5a0a', color: 'white', border: 0, borderRadius: 5, cursor: 'pointer', fontWeight: 600 }}
                  >
                    + Create Owner
                  </button>
                </div>
              </FormField>
            ) : (
              <FormField label="Owner *" error={form.formState.errors.ownerId?.message}><select {...form.register('ownerId')}><option value="">Select owner</option>{owners.map((owner) => <option key={owner.id} value={owner.id}>{owner.displayName} ({owner.displayName} Account)</option>)}</select></FormField>
            )}
            <FormField label="Contract Start Date" error={form.formState.errors.contractStartDate?.message}><span className="date-field"><CalendarDays size={13} /><input type="date" {...form.register('contractStartDate')} /></span></FormField>
            <FormField label="Property Image" required={false} error={imageError}><div className={`onboarding-image-uploader ${imageError ? 'has-error' : ''}`}>{previewUrl ? <img src={previewUrl} alt="Selected property preview" /> : draft.image?.source === 'DEFAULT_ASSET' ? <VillaAzureImage /> : <label><UploadCloud size={20} /><strong>Choose an approved image</strong><small>PNG, JPEG or WEBP · max 10 MB</small><input ref={imageInputRef} type="file" accept="image/png,image/jpeg,image/webp" onChange={handleImage} /></label>}<div className="onboarding-image-actions"><label aria-label="Choose property image"><ImagePlus size={14} /><input ref={draft.image ? imageInputRef : undefined} type="file" accept="image/png,image/jpeg,image/webp" onChange={handleImage} /></label>{draft.image && <button type="button" aria-label="Remove property image" onClick={removeImage}><Trash2 size={13} /></button>}</div></div></FormField>
          </div></div>
        </section>
        <section className="onboarding-section onboarding-rooms"><div className="onboarding-section-heading"><h2 id="rooms-heading" tabIndex={-1}>Define Rooms &amp; Spaces</h2><p>Select all the rooms and spaces available in this property.</p></div><div className="onboarding-room-grid">{ONBOARDING_ROOM_DEFINITIONS.map((definition) => <RoomCard key={definition.type} type={definition.type} quantity={draft.roomQuantities[definition.type]} onChange={(quantity) => setRoomQuantity(definition.type, quantity)} />)}</div></section>
      </form>
      <aside className="onboarding-summary" aria-label="Live property summary"><PropertySummary draft={draft} previewUrl={previewUrl} ownerName={ownerName} city={draft.property.city} onContinue={() => submit('continue')} onExit={() => submit('exit')} busy={isSaving || form.formState.isSubmitting} /></aside>
    </div></main>
    <Drawer open={summaryOpen} onOpenChange={(open) => { setSummaryOpen(open); if (!open) window.setTimeout(() => summaryToggleRef.current?.focus(), 0); }} title="Property Summary" description="Live onboarding readiness and capacity preview."><PropertySummary draft={draft} previewUrl={previewUrl} ownerName={ownerName} city={draft.property.city} onContinue={() => submit('continue')} onExit={() => submit('exit')} busy={isSaving || form.formState.isSubmitting} /></Drawer>
    <ConfirmDialog open={clearOpen} onOpenChange={setClearOpen} title="Clear onboarding draft?" description="This removes the property profile, selected image metadata and all room quantities from this application session." onConfirm={() => { clearDraft(); form.reset(useOnboardingDraftStore.getState().draft.property); removeImage(); setStatusMessage('Onboarding draft cleared.'); }} />
    <Footer className="property-onboarding-footer" />
    <div className={`dashboard-toast ${statusMessage ? 'dashboard-toast--visible' : ''}`} role="status" aria-live="polite">{statusMessage}</div>
  </div>;
}

export function PropertyOnboardingPage() {
  const query = usePropertyOnboardingConfigurationQuery();
  if (query.isPending) return <OnboardingSkeleton />;
  if (query.isError) return <OnboardingError message={query.error instanceof Error ? query.error.message : 'Unable to load onboarding configuration.'} retry={() => void query.refetch()} />;
  return <PropertyOnboardingContent owners={query.data.owners} cities={query.data.cities} />;
}
