import {
  Building2,
  ChevronRight,
  KeyRound,
  Lock,
  Search,
  ShieldCheck,
  Sparkles,
  SlidersHorizontal,
  Zap,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { AdminShell } from '../components/layout/admin-shell';
import { Avatar } from '../components/ui/avatar';
import { useUserDirectoryQuery } from '../hooks/use-platform-queries';
import './owner-permission-explorer-page.css';

export function OwnerPermissionExplorerPage() {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [tierFilter, setTierFilter] = useState<'ALL' | 'VIP' | 'CUSTOM'>('ALL');
  const [propertyFilter, setPropertyFilter] = useState<string>('ALL');

  const directoryQuery = useUserDirectoryQuery();
  const snapshot = directoryQuery.data;

  // Filter ONLY owners who have controllable property permissions
  const controllableOwners = useMemo(() => {
    const rows = snapshot?.rows ?? [];

    return rows
      .filter((row) => row.role === 'VIP_OWNER' || row.role === 'ESTATE_DIRECTOR' || Boolean(row.assignedProperty))
      .map((row) => {
        const isVip = row.role === 'VIP_OWNER' || row.role === 'ESTATE_DIRECTOR';
        const propName = row.assignedProperty?.name ?? 'Villa Oceanic';
        const houseId = row.assignedProperty?.id ?? 'house-oceanic';
        const houseCity = row.assignedProperty?.city ?? 'Casablanca';

        return {
          id: row.id,
          name: row.displayName,
          email: row.email,
          role: row.role,
          isVip,
          houseId,
          houseName: propName,
          houseCity,
          permissionStatus: isVip ? 'FULL CONTROL' : 'CUSTOM POLICY',
          activeRulesCount: isVip ? 14 : 9,
          capabilities: [
            { name: 'Climate & HVAC', status: 'ALLOW', icon: Zap },
            { name: 'Smart Locks', status: isVip ? 'ALLOW' : 'DENY', icon: Lock },
            { name: 'Lighting Scenes', status: 'ALLOW', icon: Sparkles },
            { name: 'Security & Access', status: 'ALLOW', icon: ShieldCheck },
          ],
        };
      });
  }, [snapshot]);

  const filteredOwners = useMemo(() => {
    const q = search.trim().toLowerCase();
    return controllableOwners.filter((owner) => {
      const matchesSearch =
        !q ||
        owner.name.toLowerCase().includes(q) ||
        owner.email.toLowerCase().includes(q) ||
        owner.houseName.toLowerCase().includes(q);
      const matchesTier =
        tierFilter === 'ALL' ||
        (tierFilter === 'VIP' && owner.isVip) ||
        (tierFilter === 'CUSTOM' && !owner.isVip);
      const matchesProperty = propertyFilter === 'ALL' || owner.houseId === propertyFilter;
      return matchesSearch && matchesTier && matchesProperty;
    });
  }, [controllableOwners, search, tierFilter, propertyFilter]);

  const propertiesList = useMemo(() => {
    return snapshot?.properties ?? [];
  }, [snapshot]);

  return (
    <AdminShell
      title="Owner Permissions Directory"
      subtitle="Inspect verified property owners and configure granular smart home device capability overrides."
      searchPlaceholder="Search controllable owners by name, email, or villa property…"
      activeItem="Permissions"
    >
      <div className="owner-permission-explorer">
        {/* Banner */}
        <header className="explorer-hero">
          <div className="explorer-hero__content">
            <span className="explorer-hero__badge">
              <ShieldCheck size={13} /> Active Permission Registry
            </span>
            <h1>Controllable Property Owners</h1>
            <p>
              Direct command control matrix for authorized property owners and estate managers. Launch granular device permission controls per villa.
            </p>
          </div>
          <div className="explorer-hero__kpis">
            <div className="hero-kpi">
              <strong>{controllableOwners.length}</strong>
              <span>Controllable Owners</span>
            </div>
            <div className="hero-kpi">
              <strong>{controllableOwners.filter((o) => o.isVip).length}</strong>
              <span>VIP Full Control</span>
            </div>
            <div className="hero-kpi">
              <strong>100%</strong>
              <span>Policy Sync</span>
            </div>
          </div>
        </header>

        {/* Toolbar */}
        <div className="explorer-toolbar">
          <label className="explorer-search">
            <Search size={14} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search owners by name, email, or property…"
            />
          </label>
          <div className="explorer-filter-group">
            <div className="explorer-tabs" role="tablist" aria-label="Permission status filter">
              <button
                type="button"
                role="tab"
                aria-selected={tierFilter === 'ALL'}
                onClick={() => setTierFilter('ALL')}
              >
                All Owners ({controllableOwners.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tierFilter === 'VIP'}
                onClick={() => setTierFilter('VIP')}
              >
                VIP Full Control ({controllableOwners.filter((o) => o.isVip).length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tierFilter === 'CUSTOM'}
                onClick={() => setTierFilter('CUSTOM')}
              >
                Custom Policies ({controllableOwners.filter((o) => !o.isVip).length})
              </button>
            </div>

            <select
              aria-label="Filter by property"
              value={propertyFilter}
              onChange={(e) => setPropertyFilter(e.target.value)}
              className="explorer-select"
            >
              <option value="ALL">All Properties</option>
              {propertiesList.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Owner Cards Grid */}
        <div className="explorer-grid">
          {filteredOwners.map((owner) => (
            <article key={owner.id} className={`owner-card ${owner.isVip ? 'owner-card--vip' : ''}`}>
              <header className="owner-card__header">
                <div className="owner-card__identity">
                  <Avatar name={owner.name} size="md" status="online" />
                  <div>
                    <div className="flex items-center gap-2">
                      <h3>{owner.name}</h3>
                      {owner.isVip && <span className="vip-badge">VIP OWNER</span>}
                    </div>
                    <p>{owner.email}</p>
                  </div>
                </div>
                <span
                  className={`status-pill ${
                    owner.permissionStatus === 'FULL CONTROL' ? 'status-pill--allow' : 'status-pill--custom'
                  }`}
                >
                  {owner.permissionStatus}
                </span>
              </header>

              <div className="owner-card__property">
                <Building2 size={15} className="text-[#FF5A0A]" />
                <div>
                  <strong>{owner.houseName}</strong>
                  <small>{owner.houseCity} · Managed Villa</small>
                </div>
              </div>

              <div className="owner-card__capabilities">
                <span className="capabilities-label">Active Capabilities</span>
                <div className="capabilities-chips">
                  {owner.capabilities.map((cap) => {
                    const CapIcon = cap.icon;
                    return (
                      <span key={cap.name} className={`cap-chip cap-chip--${cap.status.toLowerCase()}`}>
                        <CapIcon size={11} />
                        {cap.name}
                      </span>
                    );
                  })}
                </div>
              </div>

              <footer className="owner-card__footer">
                <div className="rule-count">
                  <KeyRound size={13} />
                  <span>
                    <strong>{owner.activeRulesCount}</strong> Active Rules
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    navigate(`/admin/users/${owner.id}/device-permissions?houseId=${owner.houseId}`)
                  }
                  className="manage-perm-button"
                >
                  <span>Control Device Permissions</span>
                  <ChevronRight size={14} />
                </button>
              </footer>
            </article>
          ))}

          {filteredOwners.length === 0 && (
            <div className="explorer-empty">
              <SlidersHorizontal size={28} />
              <h3>No controllable owners match your search</h3>
              <p>Try clearing your search query or selecting another property filter.</p>
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setTierFilter('ALL');
                  setPropertyFilter('ALL');
                }}
              >
                Clear all filters
              </button>
            </div>
          )}
        </div>
      </div>
    </AdminShell>
  );
}
