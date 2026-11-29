'use client';

import { CalendarDays, ChevronDown, Clock3, Globe2, Info, Layers3, Sparkles } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { useScenes } from '@/hooks/useScenes';
import { House } from '@/types/domain';
import { CreateScheduleRequest, Schedule, ScheduleRecurrenceType, UpdateScheduleRequest } from '@/types/schedule';
import { SceneSummary } from '@/types/scene';
import { Switch } from '@/components/ui/Switch';
import { cn } from '@/lib/utils';
import { createSchedulePayload, normalizeScheduleTime, recurrenceOptions, scheduleDays } from './scheduleUtils';

export interface ScheduleFormValues {
  name: string;
  iconKey: string;
  propertyId: string;
  sceneId: string;
  timezone: string;
  startDate: string;
  localTime: string;
  recurrenceType: ScheduleRecurrenceType;
  daysOfWeek: string[];
  endDate: string;
  description: string;
  enabled: boolean;
}

export interface ScheduleFormState {
  values: ScheduleFormValues;
  scenes: SceneSummary[];
}

const scheduleSchema = z.object({
  name: z.string().trim().min(1, 'Give this schedule a name.').max(120, 'Schedule names can be up to 120 characters.'),
  iconKey: z.string().max(50),
  propertyId: z.string().min(1, 'Choose a property.'),
  sceneId: z.string().min(1, 'Choose an active scene.'),
  timezone: z.string().trim().min(1, 'Enter your home timezone.').max(64, 'Timezone is too long.'),
  startDate: z.string().min(10, 'Choose a start date.'),
  localTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Choose a valid time.'),
  recurrenceType: z.enum(['ONCE', 'DAILY', 'WEEKDAYS', 'WEEKENDS', 'CUSTOM_DAYS']),
  daysOfWeek: z.array(z.string()),
  endDate: z.string(),
  description: z.string().max(1000, 'Description can be up to 1000 characters.'),
  enabled: z.boolean(),
}).superRefine((values, context) => {
  if (values.recurrenceType === 'CUSTOM_DAYS' && values.daysOfWeek.length === 0) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['daysOfWeek'], message: 'Choose at least one day for a custom schedule.' });
  }
  if (values.endDate && values.startDate && values.endDate < values.startDate) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['endDate'], message: 'End date must be on or after the start date.' });
  }
});

export type ScheduleFormSubmit = (request: CreateScheduleRequest | UpdateScheduleRequest) => void;

export function ScheduleForm({
  mode,
  houses,
  initialSchedule,
  defaultPropertyId,
  formId,
  isSubmitting,
  errorMessage,
  onSubmit,
  onStateChange,
  className,
}: {
  mode: 'create' | 'edit';
  houses: House[];
  initialSchedule?: Schedule;
  defaultPropertyId?: string;
  formId: string;
  isSubmitting?: boolean;
  errorMessage?: string;
  onSubmit: ScheduleFormSubmit;
  onStateChange?: (state: ScheduleFormState) => void;
  className?: string;
}) {
  const { register, control, setValue, handleSubmit, formState: { errors } } = useForm<ScheduleFormValues>({
    resolver: zodResolver(scheduleSchema),
    defaultValues: initialSchedule ? toFormValues(initialSchedule) : {
      name: '',
      iconKey: 'sparkles',
      propertyId: defaultPropertyId ?? '',
      sceneId: '',
      timezone: 'Africa/Casablanca',
      startDate: new Date().toISOString().slice(0, 10),
      localTime: '07:00',
      recurrenceType: 'DAILY',
      daysOfWeek: [],
      endDate: '',
      description: '',
      enabled: true,
    },
  });

  const propertyId = useWatch({ control, name: 'propertyId' });
  const sceneId = useWatch({ control, name: 'sceneId' });
  const recurrenceType = useWatch({ control, name: 'recurrenceType' });
  const daysOfWeek = useWatch({ control, name: 'daysOfWeek' }) ?? [];
  const enabled = useWatch({ control, name: 'enabled' });
  const values = useWatch({ control });
  const scenesQuery = useScenes({ propertyId: propertyId || undefined, active: true }, { enabled: Boolean(propertyId) });
  const scenes = useMemo(() => scenesQuery.data ?? [], [scenesQuery.data]);

  useEffect(() => {
    if (mode === 'create' && defaultPropertyId && !propertyId) setValue('propertyId', defaultPropertyId, { shouldValidate: true });
  }, [defaultPropertyId, mode, propertyId, setValue]);

  useEffect(() => {
    if (propertyId && sceneId && !scenesQuery.isLoading && !scenes.some((scene) => scene.id === sceneId)) setValue('sceneId', '', { shouldValidate: true });
  }, [propertyId, sceneId, scenes, scenesQuery.isLoading, setValue]);

  useEffect(() => {
    if (onStateChange) onStateChange({ values: values as ScheduleFormValues, scenes });
  }, [onStateChange, scenes, values]);

  const submit = (formValues: ScheduleFormValues) => {
    const payload = createSchedulePayload(formValues);
    if (mode === 'edit' && initialSchedule) onSubmit({ ...payload, version: initialSchedule.version });
    else onSubmit(payload);
  };

  const toggleDay = (day: string) => {
    const next = daysOfWeek.includes(day) ? daysOfWeek.filter((item) => item !== day) : [...daysOfWeek, day];
    setValue('daysOfWeek', next, { shouldDirty: true, shouldValidate: true });
  };

  return <form id={formId} onSubmit={handleSubmit(submit)} className={cn('space-y-5', className)} noValidate>
    {errorMessage ? <div role="alert" className="rounded-2xl border border-[#F1D2B3] bg-[#FFF9F1] px-4 py-3 text-xs leading-5 text-[#875F31]"><p className="font-semibold text-[#6D4A19]">Couldn’t save this schedule.</p><p>{errorMessage}</p></div> : null}
    <div className="grid gap-x-5 gap-y-4 min-[900px]:grid-cols-2 xl:grid-cols-3">
      <Field label="Schedule name" error={errors.name?.message} hint="A recognizable name for this routine." className="xl:col-span-1"><div className="relative"><Sparkles className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5B54E8]" /><input {...register('name')} aria-invalid={Boolean(errors.name)} placeholder="Morning routine" className={inputClass(Boolean(errors.name), true)} /></div></Field>
      <Field label="Schedule icon" error={errors.iconKey?.message} hint="Choose a small visual cue for this routine."><select {...register('iconKey')} aria-invalid={Boolean(errors.iconKey)} className={inputClass(Boolean(errors.iconKey), false)}><option value="sparkles">Sparkles</option><option value="sun">Sunrise</option><option value="moon">Night</option><option value="home">Home</option><option value="lock">Away</option></select></Field>
      <Field label="Linked scene" error={errors.sceneId?.message} hint={propertyId ? scenesQuery.isLoading ? 'Loading active scenes for this property…' : 'The scene that will be triggered.' : 'Choose a property first.'}><div className="relative"><Layers3 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5B54E8]" /><select {...register('sceneId')} aria-invalid={Boolean(errors.sceneId)} disabled={!propertyId || scenesQuery.isLoading} className={inputClass(Boolean(errors.sceneId), true)}><option value="">{propertyId ? scenesQuery.isLoading ? 'Loading scenes…' : scenes.length ? 'Select an active scene' : 'No active scenes found' : 'Select a property first'}</option>{scenes.map((scene) => <option key={scene.id} value={scene.id}>{scene.name}{scene.propertyName ? ` · ${scene.propertyName}` : ''}</option>)}{mode === 'edit' && initialSchedule && initialSchedule.sceneId === sceneId && !scenes.some((scene) => scene.id === initialSchedule.sceneId) ? <option value={initialSchedule.sceneId}>{initialSchedule.sceneName || 'Current linked scene'} · current</option> : null}</select><ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#777B91]" /></div></Field>
      <Field label="Property" error={errors.propertyId?.message} hint="Only scenes from this property can be linked."><div className="relative"><Globe2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5B54E8]" /><select {...register('propertyId')} aria-invalid={Boolean(errors.propertyId)} className={inputClass(Boolean(errors.propertyId), true)}><option value="">Select a property</option>{houses.map((house) => <option key={house.id} value={house.id}>{house.name}</option>)}</select><ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#777B91]" /></div></Field>
      <Field label="Timezone" error={errors.timezone?.message} hint="Your schedule follows this local timezone."><div className="relative"><Globe2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#777B91]" /><input {...register('timezone')} aria-invalid={Boolean(errors.timezone)} placeholder="Africa/Casablanca" className={inputClass(Boolean(errors.timezone), true)} /></div></Field>
      <Field label="Start date" error={errors.startDate?.message} hint="When this schedule becomes eligible to run."><div className="relative"><CalendarDays className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#777B91]" /><input type="date" {...register('startDate')} aria-invalid={Boolean(errors.startDate)} className={inputClass(Boolean(errors.startDate), true)} /></div></Field>
      <Field label="Time" error={errors.localTime?.message} hint="Local time in the selected timezone."><div className="relative"><Clock3 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#777B91]" /><input type="time" {...register('localTime')} aria-invalid={Boolean(errors.localTime)} className={inputClass(Boolean(errors.localTime), true)} /></div></Field>
    </div>

    <div className="grid gap-5 border-t border-[#ECECF3] pt-5 min-[900px]:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
      <fieldset><legend className="text-xs font-semibold text-[#14162A]">Recurrence type</legend><p className="mt-1 text-[11px] text-[#85899B]">Choose how often this schedule should run.</p><div className="mt-3 flex flex-wrap gap-2">{recurrenceOptions.map((option) => <label key={option.value} className={cn('cursor-pointer rounded-xl border px-3 py-2 text-[11px] font-semibold transition focus-within:ring-2 focus-within:ring-[#5B54E8]', recurrenceType === option.value ? 'border-[#5B54E8] bg-[#F0EFFF] text-[#514AE2]' : 'border-[#E5E6EF] bg-white text-[#697087] hover:border-[#C8C4FF]')}><input type="radio" value={option.value} {...register('recurrenceType')} className="sr-only" />{option.label}</label>)}</div></fieldset>
      <fieldset disabled={recurrenceType !== 'CUSTOM_DAYS'}><legend className="text-xs font-semibold text-[#14162A]">Custom days <span className="font-normal text-[#85899B]">{recurrenceType === 'CUSTOM_DAYS' ? '(required)' : '(only for custom days)'}</span></legend><p className="mt-1 text-[11px] text-[#85899B]">Select the days when this schedule can run.</p><div className="mt-3 flex flex-wrap gap-2">{scheduleDays.map((day) => <button type="button" key={day.value} onClick={() => toggleDay(day.value)} aria-pressed={daysOfWeek.includes(day.value)} className={cn('rounded-xl border px-3 py-2 text-[11px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B54E8]', daysOfWeek.includes(day.value) ? 'border-[#5B54E8] bg-[#5B54E8] text-white' : 'border-[#E5E6EF] bg-white text-[#697087] hover:border-[#C8C4FF]', recurrenceType !== 'CUSTOM_DAYS' && 'cursor-not-allowed opacity-50')}>{day.short}</button>)}</div>{errors.daysOfWeek?.message ? <p role="alert" className="mt-2 text-[11px] text-[#B33D3D]">{errors.daysOfWeek.message}</p> : null}</fieldset>
    </div>

    <div className="grid gap-5 border-t border-[#ECECF3] pt-5 min-[900px]:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
      <Field label="End date" error={errors.endDate?.message} hint="Leave empty to keep this schedule active indefinitely."><div className="relative"><CalendarDays className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#777B91]" /><input type="date" {...register('endDate')} aria-invalid={Boolean(errors.endDate)} className={inputClass(Boolean(errors.endDate), true)} /></div></Field>
      <div><span className="text-xs font-semibold text-[#14162A]">Enable schedule</span><p className="mt-1 text-[11px] text-[#85899B]">An enabled schedule will run automatically when eligible.</p><label className="mt-3 inline-flex items-center gap-3 rounded-xl border border-[#E5E6EF] bg-[#FCFCFE] px-3 py-2.5"><Switch checked={Boolean(enabled)} onCheckedChange={(value) => setValue('enabled', value, { shouldDirty: true })} aria-label="Enable schedule" className="data-[state=checked]:bg-[#5B54E8]" /><span className="text-xs font-semibold text-[#41465C]">{enabled ? 'Enabled' : 'Paused'}</span></label></div>
    </div>

    <Field label="Description" error={errors.description?.message} hint="Optional context for this schedule."><textarea {...register('description')} aria-invalid={Boolean(errors.description)} maxLength={1000} rows={3} placeholder="Describe what this routine is for…" className={cn(inputClass(Boolean(errors.description), false), 'resize-y py-3')} /></Field>
    <p className="flex items-start gap-2 rounded-xl bg-[#F8F8FD] px-3 py-2.5 text-[11px] leading-5 text-[#777B91]"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#5B54E8]" />The linked scene stays unchanged. This form only controls when it is triggered.</p>
    {isSubmitting ? <p role="status" className="text-xs text-[#777B91]">Saving your schedule…</p> : null}
  </form>;
}

function toFormValues(schedule: Schedule): ScheduleFormValues {
  return {
    name: schedule.name,
    iconKey: schedule.iconKey ?? schedule.sceneIconKey ?? 'sparkles',
    propertyId: schedule.propertyId,
    sceneId: schedule.sceneId,
    timezone: schedule.timezone,
    startDate: schedule.startDate,
    localTime: normalizeScheduleTime(schedule.localTime),
    recurrenceType: schedule.recurrenceType,
    daysOfWeek: schedule.daysOfWeek ?? [],
    endDate: schedule.endDate ?? '',
    description: schedule.description ?? '',
    enabled: schedule.enabled,
  };
}

function inputClass(error: boolean, withIcon: boolean): string {
  return cn('h-11 w-full rounded-xl border bg-white text-xs text-[#41465C] outline-none transition placeholder:text-[#A0A3B1] focus:border-[#5B54E8] focus:ring-2 focus:ring-[#5B54E8]/10', withIcon ? 'pl-10 pr-9' : 'px-3.5', error ? 'border-[#E56C6C] bg-[#FFF9F9]' : 'border-[#E5E6EF]');
}

function Field({ label, hint, error, className, children }: { label: string; hint?: string; error?: string; className?: string; children: React.ReactNode }) {
  return <div className={className}><label className="block text-xs font-semibold text-[#14162A]">{label}{children}</label>{hint ? <p className="mt-1 text-[11px] leading-4 text-[#85899B]">{hint}</p> : null}{error ? <p role="alert" className="mt-1 text-[11px] leading-4 text-[#B33D3D]">{error}</p> : null}</div>;
}
