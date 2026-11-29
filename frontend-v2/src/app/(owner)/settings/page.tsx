'use client';

import React from 'react';
import Link from 'next/link';
import {
  Bell, Check, ChevronDown, CircleGauge, Cloud, Globe2, Home,
  Laptop, Moon, Palette, RotateCcw, Ruler, Settings2, Sun, Thermometer, Type,
} from 'lucide-react';
import { OwnerCard, OwnerState, PropertyImage } from '@/components/owner/OwnerUI';
import { useOwnerProperty } from '@/hooks/useOwnerProperty';
import {
  FontFamily, FontSize, THEME_COLOR_PALETTES, ThemeMode, useUIPreferencesStore,
} from '@/lib/stores/useUIPreferencesStore';
import { cn } from '@/lib/utils';

const units = ['Metric (°C, kWh, m²)', 'Imperial (°F, ft²)'];
const fonts: FontFamily[] = ['Inter', 'Poppins', 'Roboto', 'DM Sans', 'Montserrat'];
const fontSizes: Array<{ value: FontSize; label: string }> = [
  { value: 'sm', label: 'A' }, { value: 'md', label: 'A' }, { value: 'lg', label: 'A' },
];

function SettingsPanel({ icon: Icon, title, description, className, children }: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  className?: string;
  children: React.ReactNode;
}) {
  return <OwnerCard className={cn('p-4', className)}>
    <div className="flex items-start gap-3">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[13px] bg-[var(--owner-accent-soft)] text-[var(--owner-accent)]"><Icon className="h-[17px] w-[17px]" /></span>
      <div><h2 className="text-[12px] font-semibold text-[var(--owner-text)]">{title}</h2><p className="mt-0.5 text-[10px] leading-4 text-[var(--owner-muted)]">{description}</p></div>
    </div>
    <div className="mt-3">{children}</div>
  </OwnerCard>;
}

function SelectControl({ value, onChange, label, children }: { value: string; onChange: (value: string) => void; label: string; children: React.ReactNode }) {
  return <label className="relative block">
    <span className="sr-only">{label}</span>
    <select value={value} onChange={(event) => onChange(event.target.value)} className="h-10 w-full appearance-none rounded-[11px] border border-[var(--owner-border)] bg-[var(--owner-surface-subtle)] px-3 pr-9 text-[11px] font-medium text-[var(--owner-text)] outline-none transition focus:border-[var(--owner-accent)] focus:ring-2 focus:ring-[var(--owner-accent-soft)]">{children}</select>
    <ChevronDown className="pointer-events-none absolute right-3 top-3 h-4 w-4 text-[var(--owner-muted)]" />
  </label>;
}

export default function SettingsPage() {
  const { houses, selectedProperty, selectedPropertyId, setSelectedPropertyId, isLoading, error } = useOwnerProperty();
  const preferences = useUIPreferencesStore();

  if (isLoading) return <OwnerState type="loading" title="Loading settings" message="Your property choices and local preferences are being prepared." />;
  if (error) return <OwnerState type="error" title="Settings unavailable" message={error.message} onRetry={() => window.location.reload()} />;

  const defaultHouse = houses.find((house) => house.id === preferences.defaultProperty) ?? selectedProperty;
  const setDefaultProperty = (propertyId: string) => {
    preferences.setDefaultProperty(propertyId);
    setSelectedPropertyId(propertyId);
  };
  return <div className="pb-8">
    <header className="mb-4">
      <h1 className="text-[27px] font-semibold tracking-[-0.04em] text-[var(--owner-text)]">Settings</h1>
      <p className="mt-1 text-[12px] text-[var(--owner-muted)]">Customize this browser workspace and manage supported preferences.</p>
    </header>

    <nav aria-label="Settings sections" className="mb-4 flex items-center gap-7 border-b border-[var(--owner-border)] px-1 text-[11px] font-medium">
      <span className="border-b-2 border-[var(--owner-accent)] px-1 pb-3 text-[var(--owner-accent)]">Preferences</span>
      <Link href="/profile" className="px-1 pb-3 text-[var(--owner-muted)] hover:text-[var(--owner-text)]">Account</Link>
      <Link href="/security" className="px-1 pb-3 text-[var(--owner-muted)] hover:text-[var(--owner-text)]">Security</Link>
      <span aria-disabled="true" className="cursor-not-allowed px-1 pb-3 text-[#A8ABBA]">Integrations</span>
    </nav>

    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_286px]">
      <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <SettingsPanel icon={Globe2} title="Language" description="Interface localization is not available yet.">
          <label className="block"><span className="sr-only">Language unavailable</span><select disabled value="unavailable" className="h-10 w-full cursor-not-allowed rounded-[11px] border border-[var(--owner-border)] bg-[var(--owner-surface-subtle)] px-3 text-[11px] text-[var(--owner-muted)] opacity-70"><option value="unavailable">Unavailable</option></select></label>
          <p className="mt-2 text-[9px] leading-4 text-[var(--owner-muted)]">No translation catalog or account language API is currently connected.</p>
        </SettingsPanel>

        <SettingsPanel icon={Ruler} title="Units" description="Choose measurement labels for this workspace.">
          <SelectControl value={preferences.units} onChange={preferences.setUnits} label="Measurement units">{units.map((unit) => <option key={unit}>{unit}</option>)}</SelectControl>
        </SettingsPanel>

        <SettingsPanel icon={Thermometer} title="Temperature Unit" description="Choose how temperatures are displayed.">
          <div className="grid grid-cols-2 rounded-[11px] border border-[var(--owner-border)] bg-[var(--owner-surface-subtle)] p-1">
            {(['C', 'F'] as const).map((unit) => <button key={unit} type="button" onClick={() => preferences.setTempUnit(unit)} aria-pressed={preferences.tempUnit === unit} className={cn('rounded-[8px] py-2 text-[11px] font-semibold transition', preferences.tempUnit === unit ? 'bg-[var(--owner-accent-soft)] text-[var(--owner-accent)] shadow-sm' : 'text-[var(--owner-muted)]')}>°{unit}</button>)}
          </div>
        </SettingsPanel>

        <SettingsPanel icon={Home} title="Default Property" description="Choose the property opened in this workspace.">
          {houses.length ? <div className="space-y-2">
            {defaultHouse ? <div className="flex items-center gap-2 rounded-[11px] border border-[var(--owner-border)] bg-[var(--owner-surface-subtle)] p-2"><PropertyImage src={defaultHouse.imageUrl} alt="" className="h-8 w-10 rounded-[8px]" /><span className="min-w-0 flex-1 truncate text-[10px] font-semibold text-[var(--owner-text)]">{defaultHouse.name}</span></div> : null}
            <SelectControl value={preferences.defaultProperty || selectedPropertyId || ''} onChange={setDefaultProperty} label="Default property">{houses.map((house) => <option key={house.id} value={house.id}>{house.name}</option>)}</SelectControl>
          </div> : <p className="rounded-[11px] border border-dashed border-[var(--owner-border)] p-3 text-[10px] text-[var(--owner-muted)]">No authorized property is available.</p>}
        </SettingsPanel>

        <SettingsPanel icon={Bell} title="Notifications" description="Notification delivery settings are unavailable.">
          <div className="rounded-[11px] border border-dashed border-[var(--owner-border)] bg-[var(--owner-surface-subtle)] p-3"><p className="text-[10px] font-medium text-[var(--owner-text)]">No notification preference API</p><p className="mt-1 text-[9px] leading-4 text-[var(--owner-muted)]">Push, email, and critical-alert preferences cannot be changed safely from this workspace.</p></div>
        </SettingsPanel>

        <SettingsPanel icon={Palette} title="Appearance" description="Customize the look of Casahost." className="sm:col-span-2 lg:col-span-1 lg:row-span-2">
          <p className="text-[10px] font-medium text-[var(--owner-text)]">Theme color</p>
          <div className="mt-2 flex flex-wrap gap-2">{Object.values(THEME_COLOR_PALETTES).map((palette) => <button key={palette.id} type="button" aria-label={`${palette.name} theme`} aria-pressed={preferences.themeColor === palette.id} onClick={() => preferences.setThemeColor(palette.id)} className="relative h-7 w-7 rounded-full border-2 border-white shadow-[0_0_0_1px_var(--owner-border)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--owner-accent)]" style={{ backgroundColor: palette.color }}>{preferences.themeColor === palette.id ? <Check className="absolute inset-0 m-auto h-3.5 w-3.5 text-white" /> : null}</button>)}</div>

          <p className="mt-4 text-[10px] font-medium text-[var(--owner-text)]">Light / Dark Mode</p>
          <div className="mt-2 grid grid-cols-3 gap-1.5">{([
            { value: 'light', label: 'Light', icon: Sun }, { value: 'dark', label: 'Dark', icon: Moon }, { value: 'auto', label: 'Auto', icon: Laptop },
          ] as Array<{ value: ThemeMode; label: string; icon: typeof Sun }>).map((mode) => <button key={mode.value} type="button" onClick={() => preferences.setThemeMode(mode.value)} aria-pressed={preferences.themeMode === mode.value} className={cn('flex items-center justify-center gap-1 rounded-[9px] border py-2 text-[9px] font-medium', preferences.themeMode === mode.value ? 'border-[var(--owner-accent-border)] bg-[var(--owner-accent-soft)] text-[var(--owner-accent)]' : 'border-[var(--owner-border)] bg-[var(--owner-surface-subtle)] text-[var(--owner-muted)]')}><mode.icon className="h-3 w-3" />{mode.label}</button>)}</div>

          <p className="mt-4 text-[10px] font-medium text-[var(--owner-text)]">Font Family</p>
          <SelectControl value={preferences.fontFamily} onChange={(value) => preferences.setFontFamily(value as FontFamily)} label="Font family">{fonts.map((font) => <option key={font}>{font}</option>)}</SelectControl>

          <p className="mt-4 text-[10px] font-medium text-[var(--owner-text)]">Font Size</p>
          <div className="mt-2 grid grid-cols-3 rounded-[10px] border border-[var(--owner-border)] bg-[var(--owner-surface-subtle)] p-1">{fontSizes.map((size, index) => <button key={size.value} type="button" onClick={() => preferences.setFontSize(size.value)} aria-label={`${size.value} font size`} aria-pressed={preferences.fontSize === size.value} className={cn('rounded-[7px] py-1.5 font-medium', preferences.fontSize === size.value ? 'bg-[var(--owner-accent-soft)] text-[var(--owner-accent)] shadow-sm' : 'text-[var(--owner-muted)]', index === 0 ? 'text-[9px]' : index === 1 ? 'text-[11px]' : 'text-[13px]')}>{size.label}</button>)}</div>
        </SettingsPanel>

        <SettingsPanel icon={Cloud} title="Cloud Preferences" description="Backend preference sync is not available." className="lg:col-span-2">
          <div className="flex items-center gap-3 rounded-[11px] border border-dashed border-[var(--owner-border)] bg-[var(--owner-surface-subtle)] p-3"><CircleGauge className="h-4 w-4 shrink-0 text-[var(--owner-muted)]" /><p className="text-[10px] leading-4 text-[var(--owner-muted)]">Changes on this page are saved only in this browser. Privacy, energy, integrations and emergency-contact settings are not exposed by the current Owner API.</p></div>
        </SettingsPanel>
      </div>

      <aside className="space-y-4">
        <OwnerCard className="p-5">
          <h2 className="text-sm font-semibold text-[var(--owner-text)]">Settings Overview</h2><p className="mt-1 text-[10px] text-[var(--owner-muted)]">A quick summary of this browser.</p>
          <div className="mx-auto my-5 flex h-[108px] w-[108px] items-center justify-center rounded-full border-[14px] border-[var(--owner-accent-soft)] bg-[var(--owner-surface-subtle)]"><span className="flex h-14 w-14 items-center justify-center rounded-[19px] bg-[var(--owner-accent-soft)] text-[var(--owner-accent)]"><Settings2 className="h-7 w-7" /></span></div>
          <dl className="space-y-3">
            {[
              { icon: Globe2, label: 'Language', value: 'Unavailable' }, { icon: Ruler, label: 'Units', value: preferences.units.startsWith('Metric') ? 'Metric' : 'Imperial' },
              { icon: Thermometer, label: 'Temperature', value: `°${preferences.tempUnit}` }, { icon: Palette, label: 'Theme Color', value: THEME_COLOR_PALETTES[preferences.themeColor].name },
              { icon: Type, label: 'Font', value: preferences.fontFamily }, { icon: Bell, label: 'Notifications', value: 'Unavailable' },
              { icon: Home, label: 'Default Property', value: defaultHouse?.name ?? 'Not set' },
            ].map((row) => <div key={row.label} className="grid grid-cols-[22px_1fr_auto] items-center gap-2"><row.icon className="h-4 w-4 text-[var(--owner-accent)]" /><dt className="text-[10px] font-medium text-[var(--owner-text)]">{row.label}</dt><dd className="max-w-[112px] truncate text-right text-[9px] text-[var(--owner-muted)]">{row.value}</dd></div>)}
          </dl>
          <button type="button" onClick={preferences.resetDefaults} className="mt-5 flex w-full items-center justify-center gap-2 rounded-[11px] border border-[var(--owner-border)] bg-[var(--owner-surface-subtle)] py-2.5 text-[10px] font-semibold text-[var(--owner-accent)] hover:border-[var(--owner-accent-border)]"><RotateCcw className="h-3.5 w-3.5" />Reset to Defaults</button>
        </OwnerCard>

        <OwnerCard className="p-5">
          <h2 className="text-sm font-semibold text-[var(--owner-text)]">Save Changes</h2><p className="mt-1 text-[10px] text-[var(--owner-muted)]">Preferences are automatically saved on this device.</p>
          <div className="mt-5 flex min-h-[112px] flex-col items-center justify-center rounded-[15px] bg-[var(--owner-surface-subtle)] text-center"><span className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--owner-accent-soft)] text-[var(--owner-accent)]"><Check className="h-6 w-6" /></span><p className="mt-3 text-[10px] font-medium text-[var(--owner-text)]">Local preferences active</p><p className="mt-1 max-w-[190px] text-[9px] leading-4 text-[var(--owner-muted)]">Cloud synchronization is not currently supported.</p></div>
        </OwnerCard>
      </aside>
    </div>
  </div>;
}
