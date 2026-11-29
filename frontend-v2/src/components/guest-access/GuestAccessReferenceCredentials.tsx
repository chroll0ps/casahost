'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity, AlertTriangle, CalendarDays, Check, CheckCircle2, Clock3, Copy,
  FileClock, Fingerprint, History, Home, KeyRound, Loader2, LockKeyhole,
  QrCode, RefreshCw, RotateCw, Shield, ShieldAlert, Trash2, UserRound,
} from 'lucide-react';
import { useOwnerProperty } from '@/hooks/useOwnerProperty';
import { notifyOwner } from '@/components/owner/OwnerNotifications';
import {
  type AccessCredential, type AccessPass, formatDate, formatRange, guestAccessApi,
} from '@/lib/guest-access/api';
import {
  Avatar, CredentialBadge, DangerButton, DataTable, EmptyPanel, InfoLine, inputClass,
  Modal, Notice, OwnerCard, OwnerState, PageHeader, Pagination, PanelTitle,
  PrimaryButton, SecondaryButton, StatusBadge, TableRow, Tabs,
} from './GuestAccessPrimitives';
import { StatusDonut } from './GuestAccessCharts';
import { QrSecretPreview } from './QrSecretPreview';

type SecretState = { type: 'PIN' | 'QR'; value: string; credential: AccessCredential; rotated: boolean };
type ConfirmState = { kind: 'rotate' | 'revoke'; credential: AccessCredential };

function errorText(error: unknown) {
  return error instanceof Error ? error.message : 'The credential operation could not be completed.';
}

function ContextHero({ pass, propertyName }: { pass: AccessPass; propertyName: string }) {
  return <OwnerCard className="mb-4 rounded-[12px] p-5">
    <div className="flex flex-wrap items-center gap-4">
      <Avatar name={pass.guest.displayName} size="lg" />
      <div className="min-w-[235px] flex-1">
        <div className="flex flex-wrap items-center gap-2"><h2 className="text-[17px] font-semibold text-[#161A34]">{pass.guest.displayName}</h2><StatusBadge status={pass.effectiveStatus} /></div>
        <p className="mt-1 text-[10px] text-[#777E98]">{pass.guest.email ?? 'Email not provided'} · {pass.guest.phone ?? 'Phone not provided'}</p>
        <p className="mt-1 truncate text-[9px] text-[#8A90A6]">{pass.guest.notes ?? `Access Pass #${pass.id}`}</p>
      </div>
      <div className="grid min-w-[480px] flex-[1.25] grid-cols-3 gap-3 max-md:min-w-0 max-md:grid-cols-1">
        <HeroDatum icon={CalendarDays} label="Validity period" value={formatRange(pass.validFrom, pass.validUntil)} />
        <HeroDatum icon={Home} label="Access points" value={`${pass.accessPoints?.length ?? pass.accessPointCount ?? 0} allowed`} />
        <HeroDatum icon={Activity} label="Usage" value={`${pass.usesConsumed} / ${pass.maxUses ?? 'Unlimited'}`} />
      </div>
    </div>
  </OwnerCard>;
}

function HeroDatum({ icon: Icon, label, value }: { icon: React.ComponentType<{ className?: string }>; label: string; value: React.ReactNode }) {
  return <div className="rounded-[9px] bg-[#F8F8FC] px-3 py-3"><p className="flex items-center gap-1.5 text-[9px] text-[#80869D]"><Icon className="h-3.5 w-3.5 text-[#5D56DE]" />{label}</p><p className="mt-1 truncate text-[10px] font-semibold text-[#292E48]">{value}</p></div>;
}

function SecurityCallout({ type }: { type: 'PIN' | 'QR' }) {
  return <div className="mt-4 rounded-[9px] border border-[#E2E0FA] bg-[#F8F7FF] p-3 text-[10px] leading-4 text-[#615C85]">
    <Shield className="mr-2 inline h-3.5 w-3.5 text-[#5148EF]" />
    {type === 'PIN' ? 'The PIN is never recoverable. Rotate this credential if the guest loses it.' : 'The QR presentation is stored as a digest only and cannot be recovered after creation.'}
  </div>;
}

function CredentialPanel({ type, credential, eligible, busy, onCreate, onRotate, onRevoke }: {
  type: 'PIN' | 'QR'; credential?: AccessCredential; eligible: boolean; busy: boolean;
  onCreate: () => void; onRotate: (credential: AccessCredential) => void; onRevoke: (credential: AccessCredential) => void;
}) {
  return <OwnerCard className="min-h-[326px] rounded-[12px] p-5">
    <div className="flex items-start justify-between gap-3"><CredentialBadge type={type} status={credential?.status ?? 'REVOKED'} />{credential ? <StatusBadge status={credential.status} /> : <span className="rounded-[6px] bg-[#F1F2F6] px-2.5 py-1 text-[9px] font-semibold uppercase text-[#7D839A]">Not created</span>}</div>
    <div className="mt-5 rounded-[10px] border border-[#E8EAF2] bg-[#FCFCFE] p-4">
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-[10px] bg-[#EFEDFF] text-[#5148EF]">{type === 'PIN' ? <LockKeyhole className="h-5 w-5" /> : <QrCode className="h-5 w-5" />}</span>
        <div className="min-w-0 flex-1"><p className="text-[9px] uppercase tracking-[.12em] text-[#9297AA]">Credential presentation</p><p className="mt-1 truncate font-mono text-[13px] font-semibold tracking-[.12em] text-[#242941]">{credential ? (type === 'PIN' ? '•••• ••••' : 'One-time QR only') : 'Not generated'}</p></div>
      </div>
      {credential ? <div className="mt-3 grid grid-cols-2 gap-3 border-t border-[#E9EAF1] pt-3"><div><p className="text-[9px] text-[#8B90A6]">Public identifier</p><p className="mt-1 truncate font-mono text-[10px] text-[#3F455F]">{credential.publicIdentifier}</p></div><div><p className="text-[9px] text-[#8B90A6]">Created</p><p className="mt-1 text-[10px] font-medium text-[#3F455F]">{formatDate(credential.createdAt, true)}</p></div></div> : <p className="mt-3 border-t border-[#E9EAF1] pt-3 text-[10px] leading-4 text-[#7A8097]">Create a secure server-generated {type} credential for this access pass.</p>}
    </div>
    {credential?.status === 'ACTIVE' ? <div className="mt-4 flex gap-2"><SecondaryButton className="flex-1" onClick={() => onRotate(credential)} disabled={!eligible || busy}><RotateCw className="h-3.5 w-3.5" />Rotate</SecondaryButton><DangerButton className="flex-1" onClick={() => onRevoke(credential)} disabled={busy}><Trash2 className="h-3.5 w-3.5" />Revoke</DangerButton></div> : <PrimaryButton className="mt-4 w-full" onClick={onCreate} disabled={!eligible || busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : type === 'PIN' ? <KeyRound className="h-4 w-4" /> : <QrCode className="h-4 w-4" />}Create {type}</PrimaryButton>}
    <SecurityCallout type={type} />
  </OwnerCard>;
}

function RecentActivity({ credentials }: { credentials: AccessCredential[] }) {
  const rows = [...credentials].sort((a, b) => new Date(b.revokedAt ?? b.createdAt ?? 0).getTime() - new Date(a.revokedAt ?? a.createdAt ?? 0).getTime()).slice(0, 4);
  return <OwnerCard className="rounded-[12px] p-4"><PanelTitle title="Recent Credential Activity" description="Latest lifecycle events" />{rows.length ? <div className="space-y-3">{rows.map((credential) => <div key={credential.id} className="flex gap-3"><span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[#F0EFFF] text-[#5148EF]">{credential.status === 'REVOKED' ? <Trash2 className="h-3.5 w-3.5" /> : credential.type === 'PIN' ? <KeyRound className="h-3.5 w-3.5" /> : <QrCode className="h-3.5 w-3.5" />}</span><div className="min-w-0"><p className="text-[10px] font-semibold text-[#343951]">{credential.type} credential {credential.status === 'ACTIVE' ? 'created' : 'revoked'}</p><p className="mt-0.5 text-[9px] text-[#888EA5]">{formatDate(credential.status === 'REVOKED' ? credential.revokedAt : credential.createdAt, true)}</p></div></div>)}</div> : <p className="py-4 text-[10px] text-[#8A8FA6]">No credential activity yet.</p>}</OwnerCard>;
}

function ManagementRail({ credentials, onCreatePin, onCreateQr, eligible, activePin, activeQr }: { credentials: AccessCredential[]; onCreatePin: () => void; onCreateQr: () => void; eligible: boolean; activePin?: AccessCredential; activeQr?: AccessCredential }) {
  const active = credentials.filter((credential) => credential.status === 'ACTIVE').length;
  const revoked = credentials.filter((credential) => credential.status === 'REVOKED').length;
  return <aside className="space-y-3"><OwnerCard className="rounded-[12px] p-4"><PanelTitle title="Credential Overview" /><div className="grid grid-cols-2 gap-2"><MiniMetric icon={Shield} label="Active" value={active} tone="green" /><MiniMetric icon={History} label="Historical" value={revoked} tone="purple" /></div></OwnerCard><RecentActivity credentials={credentials} /><OwnerCard className="rounded-[12px] p-4"><PanelTitle title="Quick Actions" /><div className="space-y-2"><button type="button" onClick={onCreatePin} disabled={!eligible || Boolean(activePin)} className="flex w-full items-center gap-3 rounded-[9px] border border-[#E6E7F0] px-3 py-3 text-left text-[10px] font-semibold text-[#41475F] hover:border-[#C4C0F7] disabled:opacity-45"><KeyRound className="h-4 w-4 text-[#5148EF]" />Create PIN Credential</button><button type="button" onClick={onCreateQr} disabled={!eligible || Boolean(activeQr)} className="flex w-full items-center gap-3 rounded-[9px] border border-[#E6E7F0] px-3 py-3 text-left text-[10px] font-semibold text-[#41475F] hover:border-[#C4C0F7] disabled:opacity-45"><QrCode className="h-4 w-4 text-[#5148EF]" />Generate QR Credential</button><Link href="/access-history" className="flex items-center gap-3 rounded-[9px] border border-[#E6E7F0] px-3 py-3 text-[10px] font-semibold text-[#41475F]"><FileClock className="h-4 w-4 text-[#5148EF]" />View Access History</Link></div></OwnerCard></aside>;
}

function MiniMetric({ icon: Icon, label, value, tone }: { icon: React.ComponentType<{ className?: string }>; label: string; value: React.ReactNode; tone: 'green' | 'purple' }) {
  return <div className="rounded-[9px] border border-[#E8EAF1] p-3"><span className={`flex h-7 w-7 items-center justify-center rounded-[8px] ${tone === 'green' ? 'bg-[#E7F9EF] text-[#0AA65E]' : 'bg-[#EFEDFF] text-[#5148EF]'}`}><Icon className="h-3.5 w-3.5" /></span><p className="mt-2 text-[18px] font-semibold text-[#191D36]">{value}</p><p className="text-[9px] text-[#80869D]">{label}</p></div>;
}

function ManagementInsights({ credentials }: { credentials: AccessCredential[] }) {
  const active = credentials.filter((credential) => credential.status === 'ACTIVE').length;
  const revoked = credentials.filter((credential) => credential.status === 'REVOKED').length;
  return <OwnerCard className="rounded-[12px] p-5"><PanelTitle title="Management Insights" description="Credential policy, health and security checks for this access pass." /><div className="grid gap-5 xl:grid-cols-3"><div className="rounded-[10px] border border-[#E8EAF1] p-4"><h3 className="text-[11px] font-semibold text-[#262B45]">Credential Policy</h3><InfoLine label="Active PINs" value="Maximum 1" /><InfoLine label="Active QR codes" value="Maximum 1" /><InfoLine label="Secret recovery" value="Not available" /><InfoLine label="Rotation" value="Revoke and replace" /></div><div className="rounded-[10px] border border-[#E8EAF1] p-4"><h3 className="text-[11px] font-semibold text-[#262B45]">Credential Status</h3><StatusDonut center={credentials.length} label="Credentials" items={[{ name: 'Active', value: active, color: '#5148EF' }, { name: 'Revoked', value: revoked, color: '#FF8292' }]} /></div><div className="rounded-[10px] border border-[#E8EAF1] p-4"><h3 className="text-[11px] font-semibold text-[#262B45]">Security Checklist</h3><div className="mt-3 space-y-3"><CheckLine text="Secrets shown only once" /><CheckLine text="Historical rows retained" /><CheckLine text="Credentials stay pass-scoped" /><CheckLine text="Authorization remains server-side" /></div></div></div></OwnerCard>;
}

function CheckLine({ text }: { text: string }) { return <div className="flex items-center gap-2 text-[10px] text-[#555C75]"><span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#E6F9EE] text-[#0DAE62]"><Check className="h-3 w-3" /></span>{text}</div>; }

function SecretDialog({ secret, pass, propertyName, onClose }: { secret: SecretState; pass: AccessPass; propertyName: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(secret.value); setCopied(true); window.setTimeout(() => setCopied(false), 1500); } catch { /* Clipboard can be unavailable in a locked-down browser. */ } };
  const title = secret.rotated ? `${secret.type} credential rotated` : `${secret.type} credential created`;
  return <Modal wide={secret.type === 'PIN'} headerAlign="center" title={title} description="Save this credential now. It cannot be viewed again after this dialog is closed." onClose={onClose} icon={secret.type === 'PIN' ? <KeyRound className="h-7 w-7" /> : <QrCode className="h-7 w-7" />}>
    {secret.type === 'PIN' ? <div className="rounded-[12px] border border-[#E0DDFC] bg-[#F8F7FF] p-5 text-center"><p className="text-[9px] font-semibold uppercase tracking-[.17em] text-[#858AA1]">One-time access PIN</p><div className="mt-4 flex items-center justify-center gap-3"><p className="select-all font-mono text-[34px] font-semibold tracking-[.28em] text-[#252A43]">{secret.value.split('').join(' ')}</p><button type="button" onClick={copy} aria-label="Copy one-time PIN" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] border border-[#D8D5F9] bg-white text-[#5148EF]"><Copy className="h-4 w-4" /></button></div></div> : <div className="text-center"><QrSecretPreview value={secret.value} /></div>}
    <div className="mt-4"><Notice tone="warning"><AlertTriangle className="mr-2 inline h-4 w-4" />This is the only time the {secret.type === 'PIN' ? 'PIN' : 'QR presentation'} will be displayed. Store and share it securely.</Notice></div>
    <div className="mt-4 rounded-[10px] border border-[#E7E9F0] px-4"><InfoLine label="Guest" value={pass.guest.displayName} icon={UserRound} /><InfoLine label="Access pass" value={`#${pass.id}`} icon={Fingerprint} /><InfoLine label="Property" value={propertyName} icon={Home} /><InfoLine label="Created" value={formatDate(secret.credential.createdAt, true)} icon={Clock3} /><InfoLine label="Public identifier" value={<span className="font-mono">{secret.credential.publicIdentifier}</span>} /></div>
    {secret.type === 'QR' ? <div className="mt-4 flex items-center gap-2 rounded-[9px] border border-[#E3E4ED] bg-[#FBFBFD] p-2.5"><span className="min-w-0 flex-1 truncate font-mono text-[9px] text-[#5F657E]">{secret.value}</span><SecondaryButton className="min-h-8 px-3" onClick={copy}>{copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}{copied ? 'Copied' : 'Copy'}</SecondaryButton></div> : null}
    <div className="mt-5 grid grid-cols-3 gap-2 border-t border-[#E8EAF1] pt-5"><SecondaryButton onClick={copy}>{copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}{copied ? 'Copied' : 'Copy'}</SecondaryButton><SecondaryButton disabled title="Secure sharing is not available in this Owner workspace">Share securely</SecondaryButton><PrimaryButton onClick={onClose}>I’ve saved it</PrimaryButton></div>
    <p className="mt-4 text-center text-[9px] text-[#8A8FA5]">Lost this credential? Rotate it from Credential Management to issue a replacement.</p>
  </Modal>;
}

function ConfirmationDialog({ confirm, pass, reason, setReason, busy, error, onClose, onConfirm }: { confirm: ConfirmState; pass: AccessPass; reason: string; setReason: (value: string) => void; busy: boolean; error?: string; onClose: () => void; onConfirm: () => void }) {
  const rotate = confirm.kind === 'rotate';
  return <Modal placement={rotate ? 'left' : 'right'} title={rotate ? `Rotate ${confirm.credential.type} Credential` : `Revoke ${confirm.credential.type} Credential`} description={rotate ? 'Replace the active credential with a new one-time secret.' : 'Permanently stop this credential from resolving the access pass.'} onClose={onClose} icon={rotate ? <RotateCw className="h-5 w-5" /> : <ShieldAlert className="h-5 w-5 text-[#F1233D]" />}>
    <div className="rounded-[10px] border border-[#E7E9F0] p-4"><div className="flex items-center gap-3"><CredentialBadge type={confirm.credential.type} status={confirm.credential.status} /><span className="ml-auto"><StatusBadge status={confirm.credential.status} /></span></div><div className="mt-3"><InfoLine label="Guest" value={pass.guest.displayName} /><InfoLine label="Access pass" value={`#${pass.id}`} /><InfoLine label="Public identifier" value={<span className="font-mono">{confirm.credential.publicIdentifier}</span>} /></div></div>
    {rotate ? <><div className="mt-3"><Notice tone="warning"><AlertTriangle className="mr-2 inline h-4 w-4" />The existing credential will stop working immediately after rotation.</Notice></div><div className="mt-3"><Notice tone="info"><KeyRound className="mr-2 inline h-4 w-4" />The replacement secret will be displayed once and cannot be recovered.</Notice></div></> : <><div className="mt-3"><Notice><ShieldAlert className="mr-2 inline h-4 w-4" />Revocation is permanent. The credential’s historical record remains retained.</Notice></div><label className="mt-4 block"><span className="mb-2 flex justify-between text-[11px] font-semibold text-[#3E435B]"><span>Reason for revocation <em className="font-normal text-[#858BA2]">(optional)</em></span><span className="text-[9px] font-normal text-[#858BA2]">{reason.length}/500</span></span><textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} rows={3} className={inputClass} placeholder="Add a reason for the credential history…" /></label><div className="mt-3"><Notice tone="info">Credential history is preserved for security review. No secret material is retained.</Notice></div></>}
    {error ? <div className="mt-3"><Notice>{error}</Notice></div> : null}
    <div className="mt-5 flex justify-end gap-2 border-t border-[#E8EAF1] pt-5"><SecondaryButton onClick={onClose}>Cancel</SecondaryButton>{rotate ? <PrimaryButton onClick={onConfirm} disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCw className="h-4 w-4" />}Rotate Credential</PrimaryButton> : <DangerButton className="bg-[#F1233D] text-white hover:bg-[#D91E35]" onClick={onConfirm} disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}Revoke Credential</DangerButton>}</div>
  </Modal>;
}

function CredentialHistory({ rows, page, totalPages, setPage }: { rows: AccessCredential[]; page: number; totalPages: number; setPage: (page: number) => void }) {
  const [search, setSearch] = useState(''); const [type, setType] = useState(''); const [status, setStatus] = useState(''); const [dates, setDates] = useState('');
  const [today] = useState(() => Date.now());
  const cutoff = dates ? today - Number(dates) * 86_400_000 : 0;
  const filtered = rows.filter((row) => (!search || row.publicIdentifier.toLowerCase().includes(search.toLowerCase())) && (!type || row.type === type) && (!status || row.status === status) && (!cutoff || new Date(row.createdAt ?? 0).getTime() >= cutoff));
  return <div className="space-y-3"><OwnerCard className="rounded-[12px] p-4"><div className="grid gap-2 md:grid-cols-[minmax(180px,1fr)_125px_125px_125px]"><label className="flex h-10 items-center gap-2 rounded-[8px] border border-[#E1E3EC] px-3"><Fingerprint className="h-4 w-4 text-[#5C6380]"/><input aria-label="Search credential identifier" value={search} onChange={(event)=>setSearch(event.target.value)} placeholder="Search by identifier…" className="w-full bg-transparent text-[10px] outline-none"/></label><select aria-label="Credential type" value={type} onChange={(event) => setType(event.target.value)} className="h-10 min-w-0 rounded-[8px] border border-[#E1E3EC] bg-white px-2 text-[10px]"><option value="">All Types</option><option>PIN</option><option>QR</option></select><select aria-label="Credential status" value={status} onChange={(event) => setStatus(event.target.value)} className="h-10 min-w-0 rounded-[8px] border border-[#E1E3EC] bg-white px-2 text-[10px]"><option value="">All Status</option><option>ACTIVE</option><option>REVOKED</option></select><select aria-label="Credential date range" value={dates} onChange={(event)=>setDates(event.target.value)} className="h-10 min-w-0 rounded-[8px] border border-[#E1E3EC] bg-white px-2 text-[10px]"><option value="">All Dates</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option></select></div></OwnerCard><OwnerCard className="rounded-[12px] p-4"><PanelTitle title="Credential History" description="Complete lifecycle history for this access pass. Secrets are never returned." />{filtered.length ? <DataTable minWidth={790} template="1fr .7fr 1.15fr .85fr .85fr 1fr .65fr .35fr" headers={['Credential Type', 'Status', 'Public Identifier', 'Created At', 'Revoked At', 'Revocation Reason', 'Replaced By', 'Actions']}><>{filtered.map((credential) => <TableRow key={credential.id} columns={8} template="1fr .7fr 1.15fr .85fr .85fr 1fr .65fr .35fr"><CredentialBadge type={credential.type} status={credential.status} /><StatusBadge status={credential.status} /><span className="truncate font-mono text-[9px] text-[#515871]">{credential.publicIdentifier}</span><span className="text-[9px] text-[#697087]">{formatDate(credential.createdAt, true)}</span><span className="text-[9px] text-[#697087]">{formatDate(credential.revokedAt, true)}</span><span className="truncate text-[9px] text-[#697087]">{credential.revocationReason ?? '—'}</span><span className="text-[10px] text-[#9095A8]">—</span><span className="text-[13px] text-[#777D94]">•••</span></TableRow>)}</></DataTable> : <EmptyPanel icon={History} title="No credential records" message="No records match the selected history filters." />}<Pagination page={page} totalPages={totalPages} onChange={setPage} /></OwnerCard></div>;
}

function HistoryRail({ rows }: { rows: AccessCredential[] }) {
  const active = rows.filter((row) => row.status === 'ACTIVE').length;
  const revoked = rows.filter((row) => row.status === 'REVOKED').length;
  return <aside className="space-y-3"><OwnerCard className="rounded-[12px] p-4"><PanelTitle title="History Overview" /><StatusDonut center={rows.length} label="Total" items={[{ name: 'Active', value: active, color: '#5148EF' }, { name: 'Revoked', value: revoked, color: '#FF8292' }]} /></OwnerCard><OwnerCard className="rounded-[12px] p-4"><PanelTitle title="Key Metrics" /><InfoLine label="Total credentials" value={rows.length} icon={Fingerprint} /><InfoLine label="Active" value={active} icon={CheckCircle2} /><InfoLine label="Revoked" value={revoked} icon={Trash2} /><InfoLine label="Last rotation" value="—" icon={RefreshCw} /></OwnerCard><RecentActivity credentials={rows} /></aside>;
}

export function CredentialManagementReference({ passId, historyOnly = false }: { passId: string; historyOnly?: boolean }) {
  const { selectedPropertyId: propertyId, selectedProperty } = useOwnerProperty();
  const [page, setPage] = useState(0); const [secret, setSecret] = useState<SecretState>(); const [confirm, setConfirm] = useState<ConfirmState>(); const [reason, setReason] = useState(''); const [busy, setBusy] = useState(false); const [mutationError, setMutationError] = useState<string>();
  const queryClient = useQueryClient();
  const passQuery = useQuery({ queryKey: ['guest-access', 'pass', propertyId, passId], queryFn: () => guestAccessApi.pass(propertyId!, passId), enabled: Boolean(propertyId && passId) });
  const credentialsQuery = useQuery({ queryKey: ['guest-access', 'credentials', propertyId, passId, page], queryFn: () => guestAccessApi.credentials(propertyId!, passId, page, 25), enabled: Boolean(propertyId && passId) });
  if (!propertyId) return <OwnerState type="empty" title="No property selected" message="Select an accessible property to manage credentials." />;
  if (passQuery.isLoading || credentialsQuery.isLoading) return <OwnerState type="loading" title="Loading credentials" />;
  if (passQuery.error || credentialsQuery.error || !passQuery.data) return <OwnerState type="error" title="Credentials unavailable" message={errorText(passQuery.error ?? credentialsQuery.error)} />;
  const pass = passQuery.data; const rows = credentialsQuery.data?.content ?? []; const activePin = rows.find((credential) => credential.type === 'PIN' && credential.status === 'ACTIVE'); const activeQr = rows.find((credential) => credential.type === 'QR' && credential.status === 'ACTIVE'); const eligible = ['ACTIVE', 'SCHEDULED'].includes(pass.effectiveStatus) && pass.guest.status === 'ACTIVE'; const propertyName = selectedProperty?.name ?? `Property ${propertyId}`;
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['guest-access', 'credentials', propertyId, passId] });
  const create = async (type: 'PIN' | 'QR') => { setBusy(true); setMutationError(undefined); try { if (type === 'PIN') { const result = await guestAccessApi.createPin(propertyId, passId); setSecret({ type, value: result.oneTimePin, credential: result, rotated: false }); notifyOwner({ tone: 'success', title: 'PIN credential created', message: 'Save the one-time PIN before closing the secure dialog.' }); } else { const result = await guestAccessApi.createQr(propertyId, passId); setSecret({ type, value: result.qrPresentation, credential: result, rotated: false }); notifyOwner({ tone: 'success', title: 'QR credential created', message: 'Save the one-time QR presentation before closing the secure dialog.' }); } await refresh(); } catch (error) { setMutationError(errorText(error)); } finally { setBusy(false); } };
  const confirmOperation = async () => { if (!confirm) return; setBusy(true); setMutationError(undefined); try { if (confirm.kind === 'revoke') { await guestAccessApi.revokeCredential(propertyId, passId, String(confirm.credential.id), reason); setConfirm(undefined); setReason(''); notifyOwner({ tone: 'success', title: 'Credential revoked', message: 'The credential is now inactive and its history was retained.' }); } else { const result = await guestAccessApi.rotateCredential(propertyId, passId, String(confirm.credential.id)); const value = result.oneTimePin ?? result.qrPresentation; if (value) setSecret({ type: result.type, value, credential: result, rotated: true }); setConfirm(undefined); notifyOwner({ tone: 'success', title: `${result.type} credential rotated`, message: 'The previous credential was revoked and a one-time replacement was issued.' }); } await refresh(); } catch (error) { setMutationError(errorText(error)); } finally { setBusy(false); } };
  const heading = <><PageHeader title={historyOnly ? 'Credential History' : 'Credential Management'} description={historyOnly ? 'Review every credential lifecycle event for this Access Pass.' : 'Create, rotate, and revoke secure guest credentials.'} backHref={`/access-passes/${passId}`} action={!historyOnly ? <><PrimaryButton onClick={() => create('PIN')} disabled={!eligible || Boolean(activePin) || busy}><KeyRound className="h-4 w-4" />Create PIN</PrimaryButton><SecondaryButton onClick={() => create('QR')} disabled={!eligible || Boolean(activeQr) || busy}><QrCode className="h-4 w-4" />Generate QR</SecondaryButton></> : null} /><ContextHero pass={pass} propertyName={propertyName} /><Tabs active={historyOnly ? 2 : 1} items={[{ label: 'Overview', href: `/access-passes/${passId}` }, { label: 'Credentials Management', href: `/access-passes/${passId}/credentials` }, { label: 'Credential History', href: `/access-passes/${passId}/credentials/history` }]} />{mutationError && !confirm ? <div className="mb-4"><Notice>{mutationError}</Notice></div> : null}</>;
  return <div className="pb-8"><div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_300px]"><main className="min-w-0">{heading}{!eligible && !historyOnly ? <div className="mb-4"><Notice tone="info">Creating or rotating credentials requires an active guest and an active or scheduled pass. Existing credentials and history remain visible.</Notice></div> : null}{historyOnly ? <CredentialHistory rows={rows} page={credentialsQuery.data?.number ?? page} totalPages={credentialsQuery.data?.totalPages ?? 1} setPage={setPage} /> : <><div className="grid gap-4 md:grid-cols-2"><CredentialPanel type="PIN" credential={activePin} eligible={eligible} busy={busy} onCreate={() => create('PIN')} onRotate={(credential) => setConfirm({ kind: 'rotate', credential })} onRevoke={(credential) => setConfirm({ kind: 'revoke', credential })} /><CredentialPanel type="QR" credential={activeQr} eligible={eligible} busy={busy} onCreate={() => create('QR')} onRotate={(credential) => setConfirm({ kind: 'rotate', credential })} onRevoke={(credential) => setConfirm({ kind: 'revoke', credential })} /></div><div className="mt-4"><ManagementInsights credentials={rows} /></div></>}</main>{historyOnly ? <HistoryRail rows={rows} /> : <ManagementRail credentials={rows} eligible={eligible} activePin={activePin} activeQr={activeQr} onCreatePin={() => create('PIN')} onCreateQr={() => create('QR')} />}</div>{secret ? <SecretDialog secret={secret} pass={pass} propertyName={propertyName} onClose={() => setSecret(undefined)} /> : null}{confirm ? <ConfirmationDialog confirm={confirm} pass={pass} reason={reason} setReason={setReason} busy={busy} error={mutationError} onClose={() => { setConfirm(undefined); setReason(''); setMutationError(undefined); }} onConfirm={confirmOperation} /> : null}</div>;
}
