'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, Check, X } from 'lucide-react';
import { useOwnerProperty } from '@/hooks/useOwnerProperty';
import { useDevicesByProperty } from '@/hooks/useDevices';
import { useRoomsByProperty } from '@/hooks/useRooms';
import { useCreateRule, useRule, useUpdateRule } from '@/hooks/useRules';
import { useScene, useScenes } from '@/hooks/useScenes';
import type { ConditionNode, CreateRuleRequest, Rule, RuleComparisonOperator, RuleTriggerType } from '@/types/rule';
import { fieldRegistry, operatorsForField, serializeConditionTree } from '@/lib/automations/conditionTree';
import { AutomationHeader, AutomationSteps, primaryButton, secondaryButton } from './AutomationUI';
import { ConditionTreeBuilder } from './ConditionTreeBuilder';
import { ConditionRails } from './WizardElements';
import { WhenScreen, WhenRail, ThenScreen, SceneImpact, ReviewScreen, PublishRail } from './WizardScreens';
import styles from './Wizard.module.css';

export type WizardValues = { name: string; description: string; propertyId: string; triggerType: RuleTriggerType; sourceDeviceId: string; sourceField: string; comparisonOperator: RuleComparisonOperator; comparisonValue: string; resetValue: string; cooldownSeconds: string; sceneId: string; conditionTree: ConditionNode | null; enabled: boolean };
export type SetWizardValue = <K extends keyof WizardValues>(key: K, value: WizardValues[K]) => void;
const blankValues: WizardValues = { name: '', description: '', propertyId: '', triggerType: 'DEVICE_STATE_CHANGED', sourceDeviceId: '', sourceField: '', comparisonOperator: 'EQ', comparisonValue: 'ON', resetValue: '', cooldownSeconds: '0', sceneId: '', conditionTree: null, enabled: true };

export function AutomationWizard({ ruleId }: { ruleId?: string }) {
  const router = useRouter();
  const isEdit = Boolean(ruleId);
  const { houses, selectedPropertyId, isLoading: propertiesLoading } = useOwnerProperty();
  const existingQuery = useRule(ruleId ?? '');
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [values, setValues] = useState<WizardValues>(blankValues);
  const [initialized, setInitialized] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const devicesQuery = useDevicesByProperty(values.propertyId);
  const roomsQuery = useRoomsByProperty(values.propertyId);
  const scenesQuery = useScenes({ propertyId: values.propertyId, active: true }, { enabled: Boolean(values.propertyId) });
  const sceneQuery = useScene(values.sceneId);
  const createMutation = useCreateRule();
  const updateMutation = useUpdateRule(ruleId ?? '');
  const devices = useMemo(() => devicesQuery.data ?? [], [devicesQuery.data]);
  const rooms = useMemo(() => roomsQuery.data ?? [], [roomsQuery.data]);
  const sourceType = values.triggerType === 'TELEMETRY_THRESHOLD' ? 'TELEMETRY' : 'DEVICE_STATE';
  const eligibleDevices = useMemo(() => devices.filter((device) => fieldRegistry(device, sourceType).length), [devices, sourceType]);
  const sourceDevice = eligibleDevices.find((device) => device.id === values.sourceDeviceId);
  const fields = useMemo(() => sourceDevice ? fieldRegistry(sourceDevice, sourceType) : [], [sourceDevice, sourceType]);
  const activeField = fields.find((field) => field.field === values.sourceField);
  const operators = activeField ? operatorsForField(activeField) : [];

  useEffect(() => {
    if (initialized || propertiesLoading) return;
    if (existingQuery.data) {
      const rule = existingQuery.data;
      setValues({ name: rule.name, description: rule.description ?? '', propertyId: rule.propertyId, triggerType: rule.triggerType, sourceDeviceId: rule.sourceDeviceId, sourceField: rule.sourceField, comparisonOperator: rule.comparisonOperator, comparisonValue: String(rule.comparisonValue ?? ''), resetValue: rule.resetValue == null ? '' : String(rule.resetValue), cooldownSeconds: String(rule.cooldownSeconds ?? 0), sceneId: rule.sceneId, conditionTree: rule.conditionTree ?? null, enabled: rule.enabled });
      setInitialized(true);
    } else if (!isEdit && (selectedPropertyId || houses[0])) {
      setValues((current) => ({ ...current, propertyId: selectedPropertyId ?? houses[0]?.id ?? '' })); setInitialized(true);
    }
  }, [existingQuery.data, houses, initialized, isEdit, propertiesLoading, selectedPropertyId]);

  useEffect(() => {
    const sync = () => { const candidate = Number(new URL(window.location.href).searchParams.get('step')); setStep(candidate >= 1 && candidate <= 4 ? candidate as 1 | 2 | 3 | 4 : 1); };
    sync(); window.addEventListener('popstate', sync); return () => window.removeEventListener('popstate', sync);
  }, []);

  const set: SetWizardValue = (key, value) => setValues((current) => {
    if (key === 'propertyId') return { ...current, propertyId: String(value), sourceDeviceId: '', sourceField: '', sceneId: '', conditionTree: null };
    if (key === 'triggerType') return { ...current, triggerType: value as RuleTriggerType, sourceDeviceId: '', sourceField: '', resetValue: '' };
    if (key === 'sourceDeviceId') {
      const device = eligibleDevices.find((item) => item.id === value);
      const field = device ? fieldRegistry(device, sourceType)[0] : undefined;
      return { ...current, sourceDeviceId: String(value), sourceField: field?.field ?? '', comparisonOperator: field?.kind === 'enum' ? 'EQ' : 'GTE', comparisonValue: field?.values?.[0] ?? '0', resetValue: '' };
    }
    if (key === 'sourceField') {
      const field = fields.find((item) => item.field === value);
      return { ...current, sourceField: String(value), comparisonOperator: field?.kind === 'enum' ? 'EQ' : 'GTE', comparisonValue: field?.values?.[0] ?? '0', resetValue: '' };
    }
    return { ...current, [key]: value };
  });
  const changeStep = (next: 1 | 2 | 3 | 4) => { setStep(next); const url = new URL(window.location.href); url.searchParams.set('step', String(next)); window.history.pushState(null, '', url); };
  const validateTrigger = () => {
    if (!values.propertyId || !sourceDevice || !activeField || !operators.includes(values.comparisonOperator)) return 'Choose an available device and a supported trigger field.';
    if (activeField.kind === 'numeric' && (!values.comparisonValue.trim() || !Number.isFinite(Number(values.comparisonValue)))) return 'Enter a valid numeric trigger value.';
    return null;
  };
  const goNext = () => {
    setFormError(null);
    const error = step === 1 ? validateTrigger() : step === 3 && !values.sceneId ? 'Choose a scene before continuing.' : null;
    if (error) { setFormError(error); return; }
    if (step === 2) { try { serializeConditionTree(values.conditionTree); } catch (error) { setFormError(error instanceof Error ? error.message : 'Review the conditions.'); return; } }
    if (step < 4) changeStep((step + 1) as 1 | 2 | 3 | 4);
  };
  const submit = () => {
    setFormError(null);
    if (!values.name.trim()) { setFormError('Give your automation a name before saving.'); return; }
    const error = validateTrigger(); if (error || !values.sceneId) { setFormError(error ?? 'Choose a scene.'); return; }
    let tree: ConditionNode | null;
    try { tree = serializeConditionTree(values.conditionTree); } catch (error) { setFormError(error instanceof Error ? error.message : 'Conditions are invalid.'); changeStep(2); return; }
    const request: CreateRuleRequest = { propertyId: Number(values.propertyId), sceneId: Number(values.sceneId), sourceDeviceId: Number(values.sourceDeviceId), name: values.name.trim(), description: values.description.trim() || undefined, enabled: values.enabled, triggerType: values.triggerType, sourceField: values.sourceField, comparisonOperator: values.comparisonOperator, comparisonValue: activeField?.kind === 'numeric' ? Number(values.comparisonValue) : values.comparisonValue, resetValue: activeField?.kind === 'numeric' && values.resetValue.trim() ? Number(values.resetValue) : undefined, cooldownSeconds: Math.max(0, Number(values.cooldownSeconds) || 0), conditionTree: tree };
    // HTTP failures are surfaced by the shared Owner toast. Keep this form
    // error area for local validation only so one action never produces both
    // a transient toast and a duplicate page banner.
    const handlers = { onSuccess: (rule: Rule) => router.push(`/automations/${rule.id}`) };
    if (isEdit && existingQuery.data) updateMutation.mutate({ ...request, version: existingQuery.data.version }, handlers);
    else createMutation.mutate(request, handlers);
  };
  const saving = createMutation.isPending || updateMutation.isPending;
  if (propertiesLoading || (isEdit && existingQuery.isLoading)) return <div aria-busy="true" className="h-[600px] animate-pulse rounded-2xl bg-white" />;
  if (isEdit && existingQuery.error) return <div role="alert" className={styles.error}>This automation could not be loaded. <Link href="/automations">Back to Automations</Link></div>;

  return <div style={{ paddingBottom: 24 }}>
    <AutomationHeader title={isEdit ? 'Edit Automation' : 'Create Automation'} description="Set up your automation with triggers, conditions and actions." backHref="/automations" action={<Link aria-label="Cancel automation" href="/automations" className={secondaryButton}><X size={17} /></Link>} />
    <div className={styles.layout} style={{ marginTop: 8 }}>
      <main className={styles.main}>
        <AutomationSteps step={step} />
        {formError && <div role="alert" className={styles.error}>{formError}</div>}
        {devicesQuery.error && <div role="alert" className={styles.error}>Devices could not be loaded. <button onClick={() => devicesQuery.refetch()}>Retry</button></div>}
        {step === 1 && <WhenScreen values={values} set={set} houses={houses} rooms={rooms} devices={eligibleDevices} sourceDevice={sourceDevice} fields={fields} operators={operators} />}
        {step === 2 && <ConditionTreeBuilder value={values.conditionTree} onChange={(tree) => set('conditionTree', tree)} devices={devices} />}
        {step === 3 && <ThenScreen scenes={scenesQuery.data ?? []} selectedId={values.sceneId} onChange={(id) => set('sceneId', id)} scene={sceneQuery.data} rooms={rooms} loading={scenesQuery.isLoading} error={scenesQuery.error?.message} />}
        {step === 4 && <ReviewScreen values={values} set={set} device={sourceDevice} devices={devices} scene={sceneQuery.data} propertyName={houses.find((house) => house.id === values.propertyId)?.name} onEdit={changeStep} />}
        {step < 4 && <div className={styles.footer}><button type="button" className={secondaryButton} onClick={() => step === 1 ? router.push('/automations') : changeStep((step - 1) as 1 | 2 | 3 | 4)}><ArrowLeft size={15} />{step === 1 ? 'Cancel' : 'Previous'}</button><button type="button" className={primaryButton} onClick={goNext}>Next: {step === 1 ? 'Conditions' : step === 2 ? 'Actions' : 'Review'}<ArrowRight size={15} /></button></div>}
      </main>
      <aside className={styles.rail}>
        {step === 1 && <WhenRail values={values} device={sourceDevice} fields={fields} propertyName={houses.find((house) => house.id === values.propertyId)?.name} devices={eligibleDevices} onSelect={(id) => set('sourceDeviceId', id)} />}
        {step === 2 && <ConditionRails tree={values.conditionTree} devices={devices} rooms={rooms} />}
        {step === 3 && <SceneImpact scene={sceneQuery.data} />}
        {step === 4 && <PublishRail scene={sceneQuery.data} values={values} propertyName={houses.find((house) => house.id === values.propertyId)?.name} onSave={submit} onBack={() => changeStep(3)} saving={saving} />}
      </aside>
    </div>
  </div>;
}
