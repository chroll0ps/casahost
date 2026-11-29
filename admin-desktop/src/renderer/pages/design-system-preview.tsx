import { Bell, Box, ChevronRight, CircleGauge, Copy, Download, Home, Plus, ShieldCheck, Sparkles, Upload } from 'lucide-react';
import { useState } from 'react';
import { AdminShell, ContextRail, PageHeader } from '../components/layout';
import { Avatar } from '../components/ui/avatar';
import { Badge, StatusBadge } from '../components/ui/badge';
import { Button, IconButton } from '../components/ui/button';
import { ConfirmDialog } from '../components/ui/confirm-dialog';
import { EmptyState, ErrorState, Skeleton } from '../components/ui/feedback';
import { ImageUploader } from '../components/ui/image-uploader';
import { Input, SearchInput } from '../components/ui/input';
import { MetricCard } from '../components/ui/metric-card';
import { Drawer, DropdownMenu, Modal, Popover, Tooltip } from '../components/ui/overlays';
import { CircularProgress, Progress } from '../components/ui/progress';
import { Checkbox, Radio, Switch } from '../components/ui/selection-controls';
import { Select, MultiSelect } from '../components/ui/select';
import { SectionHeader } from '../components/ui/section-header';
import { Card, Panel } from '../components/ui/surfaces';
import { Stepper } from '../components/ui/stepper';
import { DataTable, Pagination, type DataColumn } from '../components/ui/table';
import { Tabs } from '../components/ui/tabs';
import { Toast } from '../components/ui/toast';

const swatches = [
  { name: 'Brand', value: '#FF5A0A' }, { name: 'Soft brand', value: '#FFF4ED' },
  { name: 'Ink', value: '#17191D' }, { name: 'Secondary', value: '#717784' },
  { name: 'Border', value: '#E6E8EC' }, { name: 'Canvas', value: '#F7F8FA' },
  { name: 'Success', value: '#20B15A' }, { name: 'Warning', value: '#F59E0B' },
  { name: 'Danger', value: '#EF4444' }, { name: 'Info', value: '#3B82F6' },
] as const;

interface PreviewRow { readonly id: string; readonly component: string; readonly family: string; readonly status: 'Stable' | 'Review'; readonly owner: string }
const previewRows: readonly PreviewRow[] = [
  { id: 'DS-001', component: 'Button', family: 'Control', status: 'Stable', owner: 'UI Systems' },
  { id: 'DS-002', component: 'StatusBadge', family: 'Data display', status: 'Stable', owner: 'Operations' },
  { id: 'DS-003', component: 'Drawer', family: 'Overlay', status: 'Review', owner: 'Platform' },
  { id: 'DS-004', component: 'DataTable', family: 'Data display', status: 'Stable', owner: 'UI Systems' },
] as const;

const previewColumns: readonly DataColumn<PreviewRow>[] = [
  { key: 'component', header: 'Component', cell: (row) => <span className="font-semibold">{row.component}</span> },
  { key: 'family', header: 'Family', cell: (row) => row.family },
  { key: 'status', header: 'Status', cell: (row) => <StatusBadge tone={row.status === 'Stable' ? 'success' : 'warning'}>{row.status}</StatusBadge> },
  { key: 'owner', header: 'Owner', cell: (row) => row.owner },
  { key: 'id', header: 'ID', align: 'right', cell: (row) => <span className="font-mono text-[9px] text-[var(--ch-text-secondary)]">{row.id}</span> },
] as const;

export function DesignSystemPreview() {
  const [search, setSearch] = useState('');
  const [multi, setMulti] = useState<string[]>(['villas', 'devices']);
  const [tab, setTab] = useState('foundation');
  const [page, setPage] = useState(1);
  const [modal, setModal] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [toast, setToast] = useState(false);
  const [enabled, setEnabled] = useState(true);

  const showToast = () => { setToast(true); window.setTimeout(() => setToast(false), 3200); };
  const contextRail = <ContextRail title="System context">
    <div className="rounded-[10px] border border-[#FFD8C3] bg-[var(--ch-brand-tint)] p-3"><div className="flex items-center gap-2"><span className="grid size-7 place-items-center rounded-lg bg-[var(--ch-brand-soft)] text-[var(--ch-brand)]"><Sparkles className="size-3.5" /></span><div><strong className="block text-[10px]">Phase 2</strong><span className="text-[8px] text-[var(--ch-text-secondary)]">Design foundation</span></div></div><Progress value={84} label="Coverage" /></div>
    <div><p className="text-[9px] font-semibold uppercase tracking-[0.08em] text-[var(--ch-text-secondary)]">Quick inspection</p><div className="mt-2 space-y-1.5">{['Keyboard focus', 'Disabled states', 'Status semantics', 'Overlay behavior'].map((item) => <div key={item} className="flex items-center justify-between rounded-md py-1 text-[9px]"><span>{item}</span><ShieldCheck className="size-3 text-[var(--ch-success)]" /></div>)}</div></div>
    <div className="border-t border-[var(--ch-border)] pt-4"><p className="text-[9px] font-semibold uppercase tracking-[0.08em] text-[var(--ch-text-secondary)]">Interactive layers</p><div className="mt-2 grid gap-2"><Button size="sm" onClick={() => setDrawer(true)} leadingIcon={<ChevronRight className="size-3" />}>Open drawer</Button><Button size="sm" variant="quiet" onClick={() => setConfirm(true)}>Confirm dialog</Button><Button size="sm" variant="quiet" onClick={showToast}>Show toast</Button></div></div>
    <div className="rounded-[10px] border border-[var(--ch-border)] p-3"><p className="text-[9px] font-semibold">Asset registry</p><p className="mt-1 text-[8px] leading-3.5 text-[var(--ch-text-secondary)]">1 code-native brand asset · 9 screenshot-embedded records reserved for later phases.</p></div>
  </ContextRail>;

  return <AdminShell title="Design System" activeItem="Design system" contextRail={contextRail}>
    <div className="mx-auto max-w-[1180px] space-y-5">
      <PageHeader eyebrow="Foundation · Phase 2" title="CASAHOST interface system" description="Reusable tokens, shell patterns, and accessible primitives for the administrator desktop. This internal route contains no business data or workflow behavior." actions={<><Button size="sm" leadingIcon={<Download className="size-3" />}>Export tokens</Button><Button size="sm" variant="primary" leadingIcon={<Plus className="size-3" />} onClick={() => setModal(true)}>Inspect modal</Button></>} />

      <div className="grid grid-cols-[1.12fr_.88fr] gap-4 max-[1050px]:grid-cols-1">
        <Card>
          <SectionHeader eyebrow="Foundation" title="Color tokens" description="Operational color is purposeful: orange directs action, while status hues communicate system state." actions={<Tooltip label="Copy token values"><IconButton label="Copy token values" className="size-8" onClick={showToast}><Copy className="size-3.5" /></IconButton></Tooltip>} />
          <div className="mt-4 grid grid-cols-5 gap-2 max-[720px]:grid-cols-2">{swatches.map(({ name, value }) => <div key={name}><span className="block h-11 rounded-lg border border-black/5" style={{ background: value }} /><span className="mt-1.5 block text-[9px] font-semibold">{name}</span><span className="font-mono text-[8px] text-[var(--ch-text-secondary)]">{value}</span></div>)}</div>
        </Card>
        <Card>
          <SectionHeader eyebrow="Type scale" title="Compact editorial hierarchy" description="Segoe UI is used for native desktop clarity and cross-platform resilience." />
          <div className="mt-4 grid grid-cols-[84px_1fr] items-baseline gap-x-4 gap-y-3 max-[520px]:grid-cols-1 max-[520px]:gap-y-1"><span className="text-[8px] font-semibold uppercase tracking-wider text-[var(--ch-text-quiet)]">Display / 24</span><span className="text-2xl font-bold tracking-tight">Executive clarity</span><span className="text-[8px] font-semibold uppercase tracking-wider text-[var(--ch-text-quiet)]">Title / 20</span><span className="text-xl font-semibold">Workspace heading</span><span className="text-[8px] font-semibold uppercase tracking-wider text-[var(--ch-text-quiet)]">Body / 12</span><span className="text-xs">Precise operational information at desktop density.</span><span className="text-[8px] font-semibold uppercase tracking-wider text-[var(--ch-text-quiet)]">Meta / 10</span><span className="text-[10px] text-[var(--ch-text-secondary)]">Updated 2 minutes ago · System normal</span></div>
        </Card>
      </div>

      <div className="grid grid-cols-3 gap-4 max-[1050px]:grid-cols-2 max-[720px]:grid-cols-1">
        <Panel title="Actions" description="Hierarchy, sizes, and disabled behavior"><div className="flex flex-wrap gap-2"><Button variant="primary">Primary action</Button><Button>Secondary</Button><Button variant="quiet">Quiet</Button><Button variant="danger">Remove</Button><Button disabled>Disabled</Button><IconButton label="Notification action"><Bell className="size-4" /></IconButton></div></Panel>
        <Panel title="Input controls" description="Labels remain visible above data entry"><div className="grid grid-cols-2 gap-3 max-[520px]:grid-cols-1"><Input label="Property name" placeholder="Enter a name" hint="Use the registered name." /><Input label="Serial number" defaultValue="CH-2048-A" error="Already assigned." /><SearchInput placeholder="Search components..." value={search} onChange={(event) => setSearch(event.target.value)} onClear={() => setSearch('')} className="col-span-2 max-[520px]:col-span-1" /></div></Panel>
        <Panel title="Selection" description="Native semantics with branded focus"><div className="grid grid-cols-2 gap-3 max-[520px]:grid-cols-1"><Select label="Region" defaultValue="casa" options={[{ value: 'casa', label: 'Casablanca' }, { value: 'marrakech', label: 'Marrakech' }]} /><div className="self-end"><MultiSelect label="Domains" options={[{ value: 'villas', label: 'Villas' }, { value: 'devices', label: 'Devices' }, { value: 'users', label: 'Users' }]} selected={multi} onChange={setMulti} /></div><div className="flex flex-col gap-2"><Checkbox label="Remember filters" defaultChecked /><Radio name="density" label="Compact" defaultChecked /><Radio name="density" label="Comfortable" /></div><Switch checked={enabled} onChange={(event) => setEnabled(event.target.checked)} label="Live updates" description={enabled ? 'Enabled' : 'Paused'} /></div></Panel>
      </div>

      <div className="grid grid-cols-[.9fr_1.1fr] gap-4 max-[1050px]:grid-cols-1">
        <Card><SectionHeader eyebrow="Data display" title="Identity and status" /><div className="mt-4 flex flex-wrap items-center gap-2"><Badge>Default</Badge><Badge tone="brand">Casahost</Badge><Badge tone="info">Information</Badge><Badge tone="violet">VIP</Badge><StatusBadge pulse>Online</StatusBadge><StatusBadge tone="warning">Pending</StatusBadge><StatusBadge tone="danger">Offline</StatusBadge></div><div className="mt-5 flex items-center gap-4"><Avatar name="Nadia Amrani" size="lg" status="online" /><Avatar name="Youssef Benkirane" status="away" /><Avatar name="Fatima Zahra" size="sm" /><div><strong className="block text-[10px]">Initials until approved assets are recovered</strong><span className="text-[9px] text-[var(--ch-text-secondary)]">No unrelated stock imagery enters the system.</span></div></div></Card>
        <Card><SectionHeader eyebrow="Structured flow" title="Tabs, progress, and stepper" /><div className="mt-4"><Tabs activeId={tab} onChange={setTab} items={[{ id: 'foundation', label: 'Foundation', content: 'Tokens and core interaction language are stable.' }, { id: 'components', label: 'Components', content: 'Reusable primitives cover application states.' }, { id: 'assets', label: 'Assets', content: 'Business imagery remains explicitly registered for later recovery.' }]} /></div><div className="mt-5 grid grid-cols-[1fr_auto] items-center gap-5 max-[520px]:grid-cols-1"><div className="space-y-3"><Progress value={72} label="Component coverage" /><Stepper activeStep={1} steps={[{ label: 'Tokens' }, { label: 'Primitives' }, { label: 'Screens' }]} /></div><CircularProgress value={84} label="Ready" /></div></Card>
      </div>

      <div className="grid grid-cols-4 gap-3 max-[1050px]:grid-cols-2 max-[520px]:grid-cols-1"><MetricCard label="Token groups" value="8" delta="Fully typed" icon={Box} /><MetricCard label="Core primitives" value="28" delta="Phase target" icon={CircleGauge} /><MetricCard label="Required routes" value="12" delta="Preserved" icon={Home} /><MetricCard label="Missing assets" value="9" delta="Explicitly logged" trend="down" icon={Upload} /></div>

      <Panel title="Representative compact table" description="The shell supports TanStack Table adoption without styling data directly in pages." actions={<DropdownMenu label="View density" items={[{ id: 'compact', label: 'Compact', selected: true }, { id: 'comfortable', label: 'Comfortable' }]} onSelect={showToast} />}><div className="-m-4"><DataTable caption="Design system component readiness" rows={previewRows} columns={previewColumns} getRowKey={(row) => row.id} /><Pagination page={page} pages={3} total={12} onChange={setPage} /></div></Panel>

      <div className="grid grid-cols-3 gap-4 max-[1050px]:grid-cols-1">
        <Panel title="Loading state"><div className="space-y-3"><div className="flex items-center gap-3"><Skeleton className="size-9 rounded-full" /><div className="flex-1 space-y-2"><Skeleton className="h-2.5 w-2/5" /><Skeleton className="h-2 w-4/5" /></div></div><Skeleton className="h-16 w-full" /></div></Panel>
        <Panel title="Empty state"><EmptyState title="Nothing configured" description="Use an explicit next step when a collection has no entries." action={<Button size="sm">Add item</Button>} /></Panel>
        <Panel title="Error state"><ErrorState title="Unable to load" description="Keep the context and offer a safe retry without browser alerts." action={<Button size="sm" onClick={showToast}>Try again</Button>} /></Panel>
      </div>

      <div className="grid grid-cols-[1.1fr_.9fr] gap-4 max-[1050px]:grid-cols-1">
        <Panel title="Safe overlay demonstrations" description="Every trigger has focus treatment and every dialog traps and restores focus."><div className="flex flex-wrap items-center gap-2"><Tooltip label="Short contextual guidance"><Button size="sm">Hover for tooltip</Button></Tooltip><Popover triggerLabel="Open popover" title="Token guidance">Use semantic tokens so status and actions remain consistent across every route.</Popover><DropdownMenu label="Choose density" items={[{ id: 'compact', label: 'Compact', selected: true }, { id: 'comfortable', label: 'Comfortable' }]} onSelect={showToast} /><Button size="sm" onClick={() => setModal(true)}>Open modal</Button><Button size="sm" onClick={() => setDrawer(true)}>Open drawer</Button><Button size="sm" variant="danger" onClick={() => setConfirm(true)}>Confirm action</Button></div></Panel>
        <Panel title="Approved imagery intake" description="Selected treatment is local-only in this preview."><ImageUploader /></Panel>
      </div>
    </div>

    <Modal open={modal} onOpenChange={setModal} title="Design system modal" description="A focused surface for short, consequential tasks. This example changes no business state."><Input label="Example field" placeholder="Focus moves here safely" /></Modal>
    <Drawer open={drawer} onOpenChange={setDrawer} title="Contextual drawer" description="Use for supporting detail that should not replace the active workspace."><div className="space-y-3"><Card><SectionHeader title="Drawer content" description="Dense, connected information belongs here." /></Card><Button variant="primary" className="w-full" onClick={() => setDrawer(false)}>Done</Button></div></Drawer>
    <ConfirmDialog open={confirm} onOpenChange={setConfirm} title="Confirm demonstration" description="This demonstrates a consequential choice without deleting or changing any real data." onConfirm={showToast} />
    <Toast open={toast} title="Interaction complete" description="The component responded without a browser alert or dead action." onClose={() => setToast(false)} />
  </AdminShell>;
}
