import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Building2, Check, CheckCircle2, ChevronDown, ChevronRight, HardDrive, Lightbulb, Lock, Minus, PanelTop, RefreshCw, RotateCcw, Save, ShieldCheck, Siren, Snowflake, X, type LucideIcon } from 'lucide-react';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useBlocker, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { resolveAvatarAsset } from '../assets/avatar-assets';
import { AdminShell } from '../components/layout/admin-shell';
import { ConfirmDialog } from '../components/ui/confirm-dialog';
import { queryKeys } from '../app/query-keys';
import { useOwnerDeviceAccessQuery } from '../hooks/use-platform-queries';
import { useApplicationPlatform } from '../hooks/use-application-platform';
import type { OwnerDeviceAccessSnapshot } from '../repositories/interfaces';
import { resolveOwnerDevicePermission, type OwnerPolicyRule, type PermissionDecision, type PermissionScope } from '../types/domain';
import './dashboard-page.css';
import './owner-device-permissions-page.css';

const asScope = (value: Record<string, unknown>) => value as PermissionScope;
const ruleKey = (scope: PermissionScope) => scope.kind === 'PROPERTY' ? `property-${scope.houseId}` : scope.kind === 'ROOM' ? `room-${scope.roomId}` : scope.kind === 'DEVICE' ? `device-${scope.deviceInstanceId}` : `command-${scope.deviceInstanceId}-${scope.command}`;
const decisionFor = (rules: readonly OwnerPolicyRule[], scope: PermissionScope) => rules.find((rule) => ruleKey(rule.scope) === ruleKey(scope))?.decision ?? 'INHERIT';
const samePolicyRules = (left: readonly OwnerPolicyRule[], right: readonly OwnerPolicyRule[]) => {
  if (left.length !== right.length) return false;
  const decisions = (rules: readonly OwnerPolicyRule[]) => new Map(rules.map((rule) => [ruleKey(rule.scope), rule.decision]));
  const leftDecisions = decisions(left);
  const rightDecisions = decisions(right);
  if (leftDecisions.size !== rightDecisions.size) return false;
  return [...leftDecisions].every(([key, decision]) => rightDecisions.get(key) === decision);
};
const deviceIconFor = (category: string): LucideIcon => {
  const normalized = category.toUpperCase();
  if (normalized.includes('LIGHT')) return Lightbulb;
  if (normalized.includes('CLIMATE')) return Snowflake;
  if (normalized.includes('SECURITY')) return Lock;
  if (normalized.includes('COMFORT')) return PanelTop;
  return HardDrive;
};

function StatePage({ error, retry }: { error?: Error; retry?: () => void }) {
  return (
    <AdminShell
      title="Owner Device Permissions"
      subtitle="Manage which devices and actions this owner can access and control."
      searchPlaceholder="Search villas, clients, devices…"
      activeItem="Clients"
    >
      <div
        className="permission-state-loading"
        aria-label={error ? 'Owner permissions error' : 'Loading owner device permissions'}
        style={{ minHeight: '60vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}
        role={error ? 'alert' : 'status'}
      >
        {error ? (
          <Siren size={28} style={{ color: '#ef4444' }} />
        ) : (
          <RefreshCw size={28} style={{ animation: 'spin 1s linear infinite', color: '#ff5a0a' }} />
        )}
        <h2 style={{ fontSize: 14, fontWeight: 700, margin: '12px 0 4px', color: '#17191d' }}>
          {error
            ? error.message.includes('not found')
              ? 'Owner not found'
              : error.message.includes('membership')
              ? 'No property membership'
              : 'Permissions unavailable'
            : 'Loading Owner Device Permissions'}
        </h2>
        <p style={{ fontSize: 11, color: '#6b7280', margin: 0 }}>
          {error?.message ?? 'Fetching membership, installed devices and access policies…'}
        </p>
        {retry && (
          <button
            type="button"
            onClick={retry}
            style={{
              marginTop: 16,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '6px 12px',
              borderRadius: 6,
              border: '1px solid #e6e8ec',
              background: '#ffffff',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <RefreshCw size={13} /> Retry
          </button>
        )}
      </div>
    </AdminShell>
  );
}

function Workspace({ snapshot }: { snapshot: OwnerDeviceAccessSnapshot }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { services } = useApplicationPlatform();
  const queryClient = useQueryClient();

  const [rules, setRules] = useState<OwnerPolicyRule[]>(() => structuredClone([...snapshot.rules]));
  // Keep a separate committed baseline. The query snapshot can lag one render
  // behind a successful mutation, which used to leave the page permanently
  // dirty and trigger the discard-changes guard after Save completed.
  const [baselineRules, setBaselineRules] = useState<OwnerPolicyRule[]>(() => structuredClone([...snapshot.rules]));
  const [committedRevision, setCommittedRevision] = useState(snapshot.revision);
  const linkedRoom = params.get('roomId');
  const initialRoom = linkedRoom && snapshot.rooms.some((item) => item.id === linkedRoom) ? linkedRoom : 'ALL';
  const [room, setRoom] = useState(initialRoom);
  const [viewBy, setViewBy] = useState('Room');
  const [allExpanded, setAllExpanded] = useState(true);
  const [expandedRooms, setExpandedRooms] = useState<Set<string>>(() => new Set(snapshot.rooms.map((r) => r.id)));

  const [message, setMessage] = useState('');
  const [pendingRoom, setPendingRoom] = useState<string | null>(null);
  const [conflict, setConflict] = useState<{ message: string; latest: OwnerDeviceAccessSnapshot; reviewing: boolean } | null>(null);

  const conflictPanel = useRef<HTMLElement>(null);
  const conflictClose = useRef<HTMLButtonElement>(null);
  const conflictOpener = useRef<HTMLElement | null>(null);
  const bypassNextRoomNavigation = useRef(false);

  const dirty = !samePolicyRules(rules, baselineRules);
  const blocker = useBlocker(() => dirty && !bypassNextRoomNavigation.current);

  const announce = useCallback((text: string) => {
    setMessage(text);
    window.setTimeout(() => setMessage(''), 5000);
  }, []);

  const setRule = (scope: PermissionScope, decision: PermissionDecision) => setRules((current) => {
    const id = `rule-${ruleKey(scope)}`;
    const existing = current.findIndex((item) => ruleKey(item.scope) === ruleKey(scope));
    const next = { id, scope, decision };
    return existing < 0 ? [...current, next] : current.map((item, index) => index === existing ? next : item);
  });

  const restoreConflictFocus = useCallback(() => window.setTimeout(() => {
    const opener = conflictOpener.current;
    if (opener && !(opener instanceof HTMLButtonElement && opener.disabled)) opener.focus();
  }, 0), []);

  const keepEditing = useCallback(() => {
    setConflict(null);
    restoreConflictFocus();
  }, [restoreConflictFocus]);

  const save = useMutation({
    mutationFn: async (revision?: number) => {
      const expectedRevision = revision ?? committedRevision;
      try {
        return await services.ownerDeviceAccess.savePolicy(snapshot.user.id, snapshot.property.houseId, {
          expectedRevision,
          rules,
          actorName: 'CASAHOST Administrator',
        });
      } catch (error) {
        // A backend revision can legitimately advance while the workspace is open
        // (for example after an admin refresh). If the policy itself is unchanged,
        // refresh the revision once and retry so a normal save does not require a
        // route change. A real policy conflict still reaches the review dialog.
        if (!(error instanceof Error) || !error.message.toLowerCase().includes('stale')) throw error;
        const latest = await services.ownerDeviceAccess.getWorkspace(snapshot.user.id, snapshot.property.houseId);
        // If the backend already contains this exact draft (for example when a
        // duplicate submit raced the first request), adopt it as the successful
        // result instead of surfacing a false conflict.
        if (samePolicyRules(latest.rules, rules)) return latest;
        if (!samePolicyRules(latest.rules, baselineRules) || latest.revision === expectedRevision) throw error;
        return services.ownerDeviceAccess.savePolicy(snapshot.user.id, snapshot.property.houseId, {
          expectedRevision: latest.revision,
          rules,
          actorName: 'CASAHOST Administrator',
        });
      }
    },
    onSuccess: (data) => {
      setCommittedRevision(data.revision);
      queryClient.setQueryData(queryKeys.ownerDeviceAccess(snapshot.user.id, snapshot.property.houseId), data);
      const committedRules = structuredClone([...data.rules]);
      setBaselineRules(committedRules);
      setRules(structuredClone(committedRules));
      setConflict(null);
      restoreConflictFocus();
      announce(`Owner permissions saved successfully.`);
    },
    onError: async (error: Error) => {
      if (error.message.toLowerCase().includes('stale')) {
        const latest = await services.ownerDeviceAccess.getWorkspace(snapshot.user.id, snapshot.property.houseId);
        setConflict({ message: error.message, latest, reviewing: false });
      } else announce(error.message);
    },
  });

  const trap = (event: KeyboardEvent<HTMLElement>, panel: HTMLElement | null) => {
    if (event.key !== 'Tab' || !panel) return;
    const items = [...panel.querySelectorAll<HTMLElement>('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')];
    const first = items[0], last = items.at(-1);
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  useEffect(() => {
    if (!conflict) return;
    conflictClose.current?.focus();
    const handler = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        keepEditing();
      }
    };
    document.addEventListener('keydown', handler, true);
    return () => document.removeEventListener('keydown', handler, true);
  }, [conflict, keepEditing]);

  useEffect(() => {
    const handler = (event: BeforeUnloadEvent) => {
      if (dirty) event.preventDefault();
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  const switchProperty = (houseId: string) => setParams({ houseId });
  const applyRoomContext = (roomId: string) => {
    setRoom(roomId);
    const next = new URLSearchParams(params);
    if (roomId === 'ALL') next.delete('roomId');
    else next.set('roomId', roomId);
    next.delete('deviceId');
    bypassNextRoomNavigation.current = true;
    setParams(next, { replace: true });
    window.setTimeout(() => { bypassNextRoomNavigation.current = false; }, 0);
  };
  const chooseRoom = (roomId: string) => dirty ? setPendingRoom(roomId) : applyRoomContext(roomId);

  const toggleRoomExpand = (roomId: string) => {
    setExpandedRooms((prev) => {
      const next = new Set(prev);
      if (next.has(roomId)) next.delete(roomId);
      else next.add(roomId);
      return next;
    });
  };

  const toggleAllExpand = () => {
    if (allExpanded) {
      setExpandedRooms(new Set());
      setAllExpanded(false);
    } else {
      setExpandedRooms(new Set(snapshot.rooms.map((r) => r.id)));
      setAllExpanded(true);
    }
  };

  const avatar = resolveAvatarAsset(snapshot.user.avatarAssetId);
  const initials = snapshot.user.name.split(' ').slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  const filteredDevices = useMemo(() => {
    if (room === 'ALL') return snapshot.devices;
    return snapshot.devices.filter((d) => d.roomId === room);
  }, [room, snapshot.devices]);

  const matrixGroups = useMemo(() => {
    if (viewBy === 'Room') {
      return snapshot.rooms
        .map((item) => ({ id: item.id, label: item.name, devices: filteredDevices.filter((device) => device.roomId === item.id) }))
        .filter((group) => group.devices.length > 0);
    }
    const groups = new Map<string, OwnerDeviceAccessSnapshot['devices'][number][]>();
    for (const device of filteredDevices) {
      const key = device.category;
      groups.set(key, [...(groups.get(key) ?? []), device]);
    }
    return [...groups.entries()].map(([category, devices]) => ({ id: `category-${category}`, label: category, devices }));
  }, [filteredDevices, snapshot.rooms, viewBy]);

  // Compute dynamic Capability Columns for the Matrix Table
  const uniqueCapabilityCodes = useMemo(() => {
    const codes = new Set<string>();
    for (const device of snapshot.devices) {
      for (const cmd of device.commands) {
        codes.add(cmd.code);
      }
    }
    const standardOrder = ['TURN_ON', 'TURN_OFF', 'SET_BRIGHTNESS', 'SET_TEMPERATURE', 'SET_MODE', 'OPEN', 'CLOSE', 'LOCK', 'UNLOCK'];
    const sorted = Array.from(codes).sort((a, b) => {
      const idxA = standardOrder.indexOf(a);
      const idxB = standardOrder.indexOf(b);
      if (idxA >= 0 && idxB >= 0) return idxA - idxB;
      if (idxA >= 0) return -1;
      if (idxB >= 0) return 1;
      return a.localeCompare(b);
    });
    return sorted.length > 0 ? sorted : standardOrder;
  }, [snapshot.devices]);

  // Compute stats for Right Summary Donut
  const summaryStats = useMemo(() => {
    let allowedCount = 0;
    let deniedCount = 0;
    let unsupportedCount = 0;

    for (const device of snapshot.devices) {
      for (const code of uniqueCapabilityCodes) {
        const cmd = device.commands.find((c) => c.code === code);
        if (!cmd) {
          unsupportedCount++;
        } else if (cmd.systemLocked) {
          deniedCount++;
        } else {
          const commandScope = asScope({ kind: 'CAPABILITY', houseId: snapshot.property.houseId, deviceInstanceId: device.instanceId, capabilityId: cmd.capabilityId, command: cmd.code });
          const decision = decisionFor(rules, commandScope);
          if (decision === 'ALLOW') allowedCount++;
          else if (decision === 'DENY') deniedCount++;
          else {
            const eff = resolveOwnerDevicePermission({
              userIsPropertyMember: true,
              houseId: snapshot.property.houseId,
              roomId: device.roomId,
              deviceInstanceId: device.instanceId,
              capabilityId: cmd.capabilityId,
              command: cmd.code,
              supportedCommands: device.commands.map((item) => item.code),
              safetyDeniedCommands: device.commands.filter((item) => item.systemLocked).map((item) => item.code),
              rules,
              planDefault: snapshot.planDefault,
              roleDefault: snapshot.roleDefault,
            });
            if (eff.decision === 'ALLOW') allowedCount++;
            else deniedCount++;
          }
        }
      }
    }

    const totalActions = allowedCount + deniedCount + unsupportedCount;
    const allowedPct = totalActions > 0 ? Math.round((allowedCount / totalActions) * 100) : 0;
    const deniedPct = totalActions > 0 ? Math.round((deniedCount / totalActions) * 100) : 0;
    const unsupportedPct = totalActions > 0 ? Math.round((unsupportedCount / totalActions) * 100) : 0;

    return { totalActions, allowedCount, deniedCount, unsupportedCount, allowedPct, deniedPct, unsupportedPct };
  }, [rules, snapshot, uniqueCapabilityCodes]);

  const sensitiveRestrictedCount = useMemo(() => {
    return snapshot.devices.flatMap((d) => d.commands).filter((c) => c.systemLocked || c.risk === 'SENSITIVE').length;
  }, [snapshot.devices]);

  return (
    <AdminShell
      title="Owner Device Permissions"
      subtitle="Manage which devices and actions this owner can access and control."
      searchPlaceholder="Search villas, clients, devices…"
      activeItem="Clients"
      shellClassName="permission-admin-shell"
      mainClassName="permission-main owner-permission-page"
      footer={(
        <footer className="dashboard-footer permission-footer">
          <span>© 2025 Casahost. All rights reserved.</span>
          <span>Casahost Admin v2.4.0</span>
        </footer>
      )}
      >

      <>
      <div className="permission-workspace">
        {/* Breadcrumb Row */}
        <div className="policy-breadcrumb" style={{ marginBottom: 12 }}>
          <button type="button" onClick={() => void navigate('/admin/users')}>Users</button>
          <ChevronRight size={10} />
          <button type="button" onClick={() => void navigate('/admin/users')}>Owners</button>
          <ChevronRight size={10} />
          <button type="button" onClick={() => void navigate(`/admin/users/${snapshot.user.id}`)}>{snapshot.user.name}</button>
          <ChevronRight size={10} />
          <strong>Device Permissions</strong>
        </div>
        {/* Top Selector Cards Row */}
        <div className="permission-top-cards">
          <div className="permission-cards-left">
            {/* Owner Card */}
            <div className="selector-card">
              <span className={`owner-avatar ${avatar ? 'owner-avatar--photo' : ''}`} style={avatar ? { backgroundImage: `url(${avatar.imageUrl})`, backgroundPosition: avatar.backgroundPosition } : undefined}>
                {avatar ? null : initials}
              </span>
              <div className="selector-card-content">
                <span className="selector-card-label">Owner</span>
                <span className="selector-card-title">{snapshot.user.name}</span>
                <span className="selector-card-subtitle">Primary Owner <ChevronDown size={12} /></span>
              </div>
              <select aria-label="Select owner" value={snapshot.user.id} onChange={(e) => void navigate(`/admin/users/${e.target.value}/device-permissions`)}>
                <option value={snapshot.user.id}>{snapshot.user.name}</option>
              </select>
            </div>

            {/* Property Card */}
            <div className="selector-card">
              <div className="device-icon-box" style={{ background: '#fff4ed', color: '#ff5a0a' }}>
                <Building2 size={16} />
              </div>
              <div className="selector-card-content">
                <span className="selector-card-label">Property</span>
                <button type="button" className="selector-card-title selector-card-button" onClick={() => void navigate(`/admin/housings/${snapshot.property.houseId}`)}>{snapshot.property.houseName}</button>
                <span className="selector-card-subtitle"><i className="runtime" style={{ display: 'inline-flex' }}><i />Active</i> <ChevronDown size={12} /></span>
              </div>
              <select aria-label="Select property" value={snapshot.property.houseId} onChange={(e) => switchProperty(e.target.value)}>
                {snapshot.memberships.map((item) => (
                  <option key={item.houseId} value={item.houseId}>{item.houseName}</option>
                ))}
              </select>
            </div>

            {/* View By Card */}
            <div className="selector-card" style={{ minWidth: '150px' }}>
              <div className="selector-card-content">
                <span className="selector-card-label">View by</span>
                <span className="selector-card-title" style={{ fontSize: '12px' }}>{viewBy}</span>
              </div>
              <select aria-label="View by selector" value={viewBy} onChange={(e) => setViewBy(e.target.value)}>
                <option value="Room">Room</option>
                <option value="Device Category">Device Category</option>
              </select>
            </div>
          </div>

          {/* Top Right Action Buttons */}
          <div className="permission-cards-right">
            <button type="button" className="btn-reset" onClick={() => { const committedRules = structuredClone([...snapshot.rules]); setBaselineRules(committedRules); setRules(structuredClone(committedRules)); announce('Unsaved policy changes discarded.'); }}>
              <RotateCcw size={14} /> Reset Changes
            </button>
            <button type="button" className="primary btn-save-primary" disabled={!dirty || save.isPending} aria-label="Save policy" onClick={() => { conflictOpener.current = document.activeElement as HTMLElement; save.mutate(undefined); }}>
              <Save size={14} /> {save.isPending ? 'Saving…' : 'Save Permissions'}
            </button>
          </div>
        </div>

        {/* 3-Column Content Layout */}
        <div className="permission-grid-container">
          {/* Column 1: Left Panel — Rooms & Devices */}
          <div className="rooms-devices-panel">
            <div className="panel-header-row">
              <h2 className="panel-header-title">Rooms &amp; Devices</h2>
              <span className="badge-device-count">{snapshot.devices.length} devices</span>
            </div>

            <div className="policy-directory" style={{ border: 0, padding: 0, background: 'transparent' }}>
              <button type="button" className={`room-accordion-header ${room === 'ALL' ? 'active' : ''}`} style={{ width: '100%', textAlign: 'left', marginBottom: '8px' }} onClick={() => chooseRoom('ALL')}>
                All Rooms ({snapshot.rooms.length})
              </button>

              {snapshot.rooms.map((r) => {
                const roomDevs = snapshot.devices.filter((d) => d.roomId === r.id);
                const isSelected = room === r.id;
                const isExpanded = expandedRooms.has(r.id);
                return (
                  <div key={r.id} className="room-accordion-group" style={{ marginBottom: '8px' }}>
                    <button className={`room-accordion-header ${isSelected ? 'active' : ''}`} type="button" onClick={() => { chooseRoom(r.id); toggleRoomExpand(r.id); }}>
                      <span className="room-accordion-title">
                        {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />} {r.name}
                      </span>
                      <span className="room-accordion-count">{roomDevs.length} devices</span>
                    </button>

                    {isExpanded && (
                      <div className="room-devices-list">
                        {roomDevs.map((dev) => (
                          <div key={dev.instanceId} className="room-device-item">
                            <div className={`device-icon-box category-${dev.category.toLowerCase()}`}>
                              {(() => { const Icon = deviceIconFor(dev.category); return <Icon size={14} />; })()}
                            </div>
                            <div className="device-info-col">
                              <span className="device-info-name">{dev.displayName}</span>
                              <span className="device-info-type">{dev.deviceType ?? dev.modelCode}</span>
                            </div>
                            {dev.runtimeStatus === 'ONLINE' && <span className="status-dot-online" />}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <button type="button" className="btn-expand-all" onClick={toggleAllExpand}>
              {allExpanded ? 'Collapse All Rooms' : 'Expand All Rooms'}
            </button>
          </div>

          {/* Column 2: Center Panel — Capabilities Matrix */}
          <div className="capabilities-matrix-panel" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div className="matrix-legend-row">
              <h2 className="matrix-title">
                <ShieldCheck size={16} style={{ display: 'inline', marginRight: '6px', color: '#ff5a0a' }} />
                Device Capabilities
              </h2>
              <div className="matrix-legend">
                <span className="legend-item"><CheckCircle2 size={13} className="icon-allowed" /> Allowed</span>
                <span className="legend-item"><X size={13} className="icon-denied" /> Denied</span>
                <span className="legend-item"><Minus size={13} className="icon-unsupported" /> Not Supported</span>
              </div>
            </div>

            <div className="matrix-table-wrapper">
              <table className="matrix-table">
                <thead>
                  <tr>
                    <th style={{ minWidth: '180px' }}>Device / Capability</th>
                    {uniqueCapabilityCodes.map((code) => (
                      <th key={code} style={{ textTransform: 'uppercase', textAlign: 'center' }}>{code}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {matrixGroups.map((group) => {
                    const roomDevs = group.devices;
                    return (
                      <Fragment key={group.id}>
                        <tr className="matrix-room-row">
                          <td colSpan={uniqueCapabilityCodes.length + 1}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <Building2 size={14} /> {viewBy === 'Room' ? 'Room' : 'Category'}: {group.label}
                            </div>
                          </td>
                        </tr>
                        {roomDevs.map((dev) => (
                          <tr key={dev.instanceId}>
                            <td>
                              <div className="matrix-device-cell">
                                <div className={`device-icon-box category-${dev.category.toLowerCase()}`} style={{ width: '24px', height: '24px' }}>
                                  {(() => { const Icon = deviceIconFor(dev.category); return <Icon size={12} />; })()}
                                </div>
                                <div>
                                  <div style={{ fontWeight: 600, fontSize: '11px' }}>{dev.displayName}</div>
                                  <div style={{ fontSize: '9px', color: '#717784' }}>{dev.deviceType ?? dev.modelCode}</div>
                                </div>
                              </div>
                            </td>
                            {uniqueCapabilityCodes.map((code) => {
                              const cmd = dev.commands.find((c) => c.code === code);
                              if (!cmd) {
                                return (
                                  <td key={code} style={{ textAlign: 'center' }}>
                                    <span className="matrix-cell-btn state-unsupported"><Minus size={14} /></span>
                                  </td>
                                );
                              }
                              if (cmd.systemLocked) {
                                return (
                                  <td key={code} style={{ textAlign: 'center' }}>
                                    <span className="matrix-cell-btn state-locked" title="System safety locked"><Lock size={12} /></span>
                                  </td>
                                );
                              }
                              const commandScope = asScope({ kind: 'CAPABILITY', houseId: snapshot.property.houseId, deviceInstanceId: dev.instanceId, capabilityId: cmd.capabilityId, command: cmd.code });
                              const currentDecision = decisionFor(rules, commandScope);
                              const eff = resolveOwnerDevicePermission({
                                userIsPropertyMember: true,
                                houseId: snapshot.property.houseId,
                                roomId: dev.roomId,
                                deviceInstanceId: dev.instanceId,
                                capabilityId: cmd.capabilityId,
                                command: cmd.code,
                                supportedCommands: dev.commands.map((item) => item.code),
                                safetyDeniedCommands: dev.commands.filter((item) => item.systemLocked).map((item) => item.code),
                                rules,
                                planDefault: snapshot.planDefault,
                                roleDefault: snapshot.roleDefault,
                              });
                              const isAllowed = currentDecision === 'ALLOW' || (currentDecision === 'INHERIT' && eff.decision === 'ALLOW');
                              return (
                                <td key={code} style={{ textAlign: 'center' }}>
                                  <button
                                    type="button"
                                    className={`matrix-cell-btn ${isAllowed ? 'state-allowed' : 'state-denied'}`}
                                    aria-label={`${dev.displayName} ${cmd.code} command rule`}
                                    onClick={() => setRule(commandScope, isAllowed ? 'DENY' : 'ALLOW')}
                                  >
                                    {isAllowed ? <Check size={14} /> : <X size={14} />}
                                  </button>
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Column 3: Right Rail — Permission Summary & Context */}
          <div className="permission-summary-rail">
            {/* Card 1: Permission Summary */}
            <div className="summary-card">
              <h2 className="card-title">Permission Summary</h2>
              <div className="donut-chart-container">
                <svg className="donut-svg" viewBox="0 0 36 36">
                  <path d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" fill="none" stroke="#e2e8f0" strokeWidth="3.8" />
                  <path d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" fill="none" stroke="#20b15a" strokeWidth="3.8" strokeDasharray={`${summaryStats.allowedPct} ${100 - summaryStats.allowedPct}`} strokeDashoffset="25" />
                  <path d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" fill="none" stroke="#f3a7a4" strokeWidth="3.8" strokeDasharray={`${summaryStats.deniedPct} ${100 - summaryStats.deniedPct}`} strokeDashoffset={`${25 - summaryStats.allowedPct}`} />
                  <path d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" fill="none" stroke="#d9dde2" strokeWidth="3.8" strokeDasharray={`${summaryStats.unsupportedPct} ${100 - summaryStats.unsupportedPct}`} strokeDashoffset={`${25 - summaryStats.allowedPct - summaryStats.deniedPct}`} />
                  <text x="18" y="16" className="donut-center-text">{summaryStats.totalActions}</text>
                  <text x="18" y="24" className="donut-subtext">Total Actions</text>
                </svg>
                <div className="donut-stats-list">
                  <div className="donut-stat-row">
                    <span className="donut-stat-label"><span className="dot-indicator dot-allowed" /> Allowed</span>
                    <span className="donut-stat-value">{summaryStats.allowedCount} ({summaryStats.allowedPct}%)</span>
                  </div>
                  <div className="donut-stat-row">
                    <span className="donut-stat-label"><span className="dot-indicator dot-denied" /> Denied</span>
                    <span className="donut-stat-value">{summaryStats.deniedCount} ({summaryStats.deniedPct}%)</span>
                  </div>
                  <div className="donut-stat-row">
                    <span className="donut-stat-label"><span className="dot-indicator dot-unsupported" /> Not Supported</span>
                    <span className="donut-stat-value">{summaryStats.unsupportedCount} ({summaryStats.unsupportedPct}%)</span>
                  </div>
                </div>
              </div>

              <div className="summary-metrics-list">
                <div className="metric-row"><span>Rooms</span> <span className="metric-row-bold">{snapshot.rooms.length}</span></div>
                <div className="metric-row"><span>Devices</span> <span className="metric-row-bold">{snapshot.devices.length}</span></div>
                <div className="metric-row"><span>Allowed Actions</span> <span className="metric-row-bold">{summaryStats.allowedCount}</span></div>
                <div className="metric-row"><span>Denied Actions</span> <span className="metric-row-bold">{summaryStats.deniedCount}</span></div>
                <div className="metric-row"><span>Not Supported</span> <span className="metric-row-bold">{summaryStats.unsupportedCount}</span></div>
              </div>
            </div>

            {/* Card 2: Security & Safety */}
            <div className="summary-card">
              <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <ShieldCheck size={16} style={{ color: '#ff5a0a' }} /> Security &amp; Safety
              </h2>
              <div className="security-alert-box">
                <div className="security-alert-header">
                  <span>Sensitive Actions</span>
                  <span className="badge-restricted">{sensitiveRestrictedCount} actions restricted</span>
                </div>
                <p className="security-alert-desc">Review sensitive door lock permissions carefully to maintain security.</p>
              </div>
            </div>

            {/* Card 3: Recent Changes */}
            <div className="summary-card">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <h2 className="card-title">Recent Changes</h2>
              </div>
              <div className="audit-events-list">
                {snapshot.audits.length > 0 ? (
                  snapshot.audits.slice(0, 3).map((a) => (
                    <div key={a.id} className="audit-event-item">
                      <CheckCircle2 size={14} className="audit-event-icon" />
                      <div className="audit-event-text">
                        <span className="audit-event-title">{a.target}</span>
                        <span className="audit-event-time">{a.timestamp}</span>
                      </div>
                    </div>
                  ))
                ) : (
                  <div style={{ fontSize: '11px', color: '#717784', fontStyle: 'italic' }}>No recent permission changes.</div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Unsaved Banner */}
        {dirty && (
          <div className="bottom-dirty-banner">
            <AlertTriangle size={16} />
            <span>Changes are not saved yet. Click "Save Permissions" to apply all modifications.</span>
          </div>
        )}
      </div>

      <div className={`dashboard-toast ${message ? 'dashboard-toast--visible' : ''}`} role="status" aria-live="polite">{message}</div>
      <ConfirmDialog open={Boolean(pendingRoom)} onOpenChange={(open) => { if (!open) setPendingRoom(null); }} title="Switch room context with unsaved changes?" description="Your current authorization draft will be discarded before the selected room context is opened." onConfirm={() => { const target = pendingRoom; setPendingRoom(null); const committedRules = structuredClone([...snapshot.rules]); setBaselineRules(committedRules); setRules(structuredClone(committedRules)); if (target) applyRoomContext(target); }} />
      <ConfirmDialog open={blocker.state === 'blocked'} onOpenChange={(open) => { if (!open && blocker.state === 'blocked') blocker.reset(); }} title="Leave owner permissions with unsaved changes?" description="This route or context change would discard the current security-policy draft. Cancel to keep editing." onConfirm={() => { const committedRules = structuredClone([...snapshot.rules]); setBaselineRules(committedRules); setRules(structuredClone(committedRules)); if (blocker.state === 'blocked') blocker.proceed(); }} />

      {conflict && (
        <div className="policy-conflict-backdrop">
          <section ref={conflictPanel} className="policy-conflict" role="dialog" aria-modal="true" aria-labelledby="policy-conflict-title" aria-describedby="policy-conflict-description" onKeyDown={(event) => trap(event, conflictPanel.current)}>
            <ShieldCheck size={24} />
            <h2 id="policy-conflict-title">Policy revision conflict</h2>
            <p id="policy-conflict-description">{conflict.message}</p>
            <dl>
              <div><dt>Local base</dt><dd>Revision {committedRevision}</dd></div>
              <div><dt>Latest repository</dt><dd>Revision {conflict.latest.revision}</dd></div>
              <div><dt>Local draft rules</dt><dd>{rules.length}</dd></div>
              <div><dt>Latest rules</dt><dd>{conflict.latest.rules.length}</dd></div>
            </dl>
            {conflict.reviewing && (
              <section className="policy-conflict-review" aria-label="Local draft and latest policy comparison">
                <h3>Changed policy rules</h3>
                {[...new Set([...rules.map((rule) => ruleKey(rule.scope)), ...conflict.latest.rules.map((rule) => ruleKey(rule.scope))])].filter((key) => rules.find((rule) => ruleKey(rule.scope) === key)?.decision !== conflict.latest.rules.find((rule) => ruleKey(rule.scope) === key)?.decision).map((key) => (
                  <p key={key}>
                    <code>{key}</code>
                    <span>{conflict.latest.rules.find((rule) => ruleKey(rule.scope) === key)?.decision ?? 'INHERIT'} → {rules.find((rule) => ruleKey(rule.scope) === key)?.decision ?? 'INHERIT'}</span>
                  </p>
                ))}
              </section>
            )}
            <div>
              <button ref={conflictClose} type="button" onClick={keepEditing}>Keep editing</button>
              <button type="button" aria-expanded={conflict.reviewing} onClick={() => setConflict((current) => current ? { ...current, reviewing: !current.reviewing } : null)}>{conflict.reviewing ? 'Hide review' : 'Review latest'}</button>
              <button type="button" onClick={() => { setCommittedRevision(conflict.latest.revision); queryClient.setQueryData(queryKeys.ownerDeviceAccess(snapshot.user.id, snapshot.property.houseId), conflict.latest); const committedRules = structuredClone([...conflict.latest.rules]); setBaselineRules(committedRules); setRules(structuredClone(committedRules)); setConflict(null); restoreConflictFocus(); announce('Local draft discarded; latest policy revision loaded.'); }}>Refresh and discard local</button>
              <button className="primary" type="button" onClick={() => save.mutate(conflict.latest.revision)}>Reapply draft to latest</button>
            </div>
          </section>
        </div>
      )}
      </>
    </AdminShell>
  );
}

export function OwnerDevicePermissionsPage() {
  const { userId = '' } = useParams();
  const [params] = useSearchParams();
  const houseId = params.get('houseId') ?? undefined;
  const query = useOwnerDeviceAccessQuery(userId, houseId);
  if (query.isPending) return <StatePage />;
  if (query.isError) return <StatePage error={query.error instanceof Error ? query.error : new Error('Unable to load permissions.')} retry={() => void query.refetch()} />;
  return <Workspace key={`${query.data.user.id}-${query.data.property.houseId}`} snapshot={query.data} />;
}
