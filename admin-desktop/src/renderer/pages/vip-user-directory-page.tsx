import { zodResolver } from '@hookform/resolvers/zod';
import * as Dialog from '@radix-ui/react-dialog';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit,
  Eye,
  KeyRound,
  PauseCircle,
  Plus,
  Radio,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { ConfirmDialog } from '../components/ui/confirm-dialog';

import villaStrip from '../assets/images/dashboard-villas-strip.png';
import dashboardAssetStrip from '../assets/images/dashboard-kpis-admin-strip.png';
import { AdminShell } from '../components/layout/admin-shell';
import { ActionsDropdown } from '../components/ui/actions-dropdown';
import { useApplicationPlatform } from '../hooks/use-application-platform';
import { useUserDirectoryQuery } from '../hooks/use-platform-queries';
import {
  type UserDirectoryAccountStatus,
  type UserDirectoryActivationStatus,
  type UserDirectoryRole,
  type UserDirectoryRow,
  type UserDirectorySnapshot,
} from '../repositories/interfaces';
import './vip-user-directory-page.css';

const roleDisplayLabels: Record<UserDirectoryRole, string> = {
  VIP_OWNER: 'VIP Owner',
  ESTATE_DIRECTOR: 'Estate Director',
  HOST_MANAGER: 'Host Manager',
  TECHNICIAN: 'Technician',
  GUEST: 'Guest',
};

const roleTabOptions: Array<{ readonly id: 'ALL' | UserDirectoryRole; readonly label: string }> = [
  { id: 'ALL', label: 'All Users' },
  { id: 'VIP_OWNER', label: 'VIP Owners' },
  { id: 'ESTATE_DIRECTOR', label: 'Estate Directors' },
  { id: 'HOST_MANAGER', label: 'Host Managers' },
  { id: 'TECHNICIAN', label: 'Technicians' },
  { id: 'GUEST', label: 'Guests' },
];

function VillaThumbnail({ position = 0, className = '' }: { readonly position?: number | undefined; readonly className?: string | undefined }) {
  return (
    <span
      aria-hidden="true"
      className={`property-thumb ${className}`}
      style={{
        backgroundImage: `url(${villaStrip})`,
        backgroundPosition: `${(position % 5) * 25}% center`,
      }}
    />
  );
}

function UserAvatar({
  name,
  position,
  className = '',
}: {
  readonly name: string;
  readonly position?: number | undefined;
  readonly className?: string | undefined;
}) {
  const initials = name
    .split(' ')
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();

  if (position !== undefined && position >= 0) {
    return (
      <span
        aria-hidden="true"
        className={`user-avatar user-avatar--photo ${className}`}
        style={{
          backgroundImage: `url(${dashboardAssetStrip})`,
          backgroundPosition: `${(position % 8) * 14.28}% center`,
        }}
      />
    );
  }

  return (
    <span aria-hidden="true" className={`user-avatar ${className}`}>
      {initials}
    </span>
  );
}

const createUserSchema = z.object({
  displayName: z.string().trim().min(2, 'Name must be at least 2 characters.').max(64),
  email: z.string().trim().email('Enter a valid email address.'),
  phone: z.string().trim().optional(),
  role: z.enum(['VIP_OWNER', 'ESTATE_DIRECTOR', 'HOST_MANAGER', 'TECHNICIAN', 'GUEST']),
  clientAccountMode: z.enum(['NEW_CLIENT', 'EXISTING_CLIENT']),
  clientAccountName: z.string().trim().optional(),
  targetTenantId: z.string().trim().optional(),
});

type CreateUserFormValues = z.infer<typeof createUserSchema>;

function AddUserModal({
  open,
  onOpenChange,
  onUserCreated,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onUserCreated: (snapshot: UserDirectorySnapshot) => void;
}) {
  const { services } = useApplicationPlatform();
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<string | null>(null);
  const [tenantOptions, setTenantOptions] = useState<Array<{ id: string; name: string; code: string; ownerName: string; propertyCount: number }>>([]);

  const form = useForm<CreateUserFormValues>({
    resolver: zodResolver(createUserSchema),
    defaultValues: {
      displayName: '',
      email: '',
      phone: '',
      role: 'VIP_OWNER',
      clientAccountMode: 'NEW_CLIENT',
      clientAccountName: '',
      targetTenantId: '',
    },
  });

  const selectedRole = useWatch({ control: form.control, name: 'role' });
  const clientAccountMode = useWatch({ control: form.control, name: 'clientAccountMode' });
  const displayNameWatch = useWatch({ control: form.control, name: 'displayName' });
  const clientAccountNameWatch = useWatch({ control: form.control, name: 'clientAccountName' });
  const targetTenantWatch = useWatch({ control: form.control, name: 'targetTenantId' });

  useEffect(() => {
    if (!open) return;
    services.userDirectory.listClientAccounts()
      .then((data) => setTenantOptions([...data]))
      .catch(() => setTenantOptions([]));
  }, [open, services.userDirectory]);

  useEffect(() => {
    if (clientAccountMode === 'NEW_CLIENT' && displayNameWatch && !form.formState.dirtyFields.clientAccountName) {
      form.setValue('clientAccountName', `${displayNameWatch.trim()} Account`);
    }
  }, [clientAccountMode, displayNameWatch, form]);

  const mutation = useMutation({
    mutationFn: (values: CreateUserFormValues) =>
      services.userDirectory.createUser({
        displayName: values.displayName,
        email: values.email,
        phone: values.phone || undefined,
        role: values.role,
        clientAccountMode: values.clientAccountMode,
        clientAccountName: values.clientAccountName || undefined,
        targetTenantId: values.targetTenantId || undefined,
      }),
    onSuccess: (updatedSnapshot) => {
      queryClient.setQueryData(['user-directory'], updatedSnapshot);
      onUserCreated(updatedSnapshot);
      form.reset();
      setServerError(null);
      onOpenChange(false);
    },
    onError: (err: Error) => {
      setServerError(err.message || 'Failed to create user.');
    },
  });

  const onSubmit = form.handleSubmit((values) => {
    setServerError(null);
    mutation.mutate(values);
  });

  return (
    <Dialog.Root open={open} onOpenChange={(val) => { onOpenChange(val); if (!val) { form.reset(); setServerError(null); } }}>
      <Dialog.Portal>
        <Dialog.Overlay className="add-user-overlay" />
        <Dialog.Content className="add-user-drawer" aria-describedby="add-user-description">
          <header className="add-user-drawer-header">
            <div className="add-user-drawer-title-group">
              <Dialog.Title className="add-user-drawer-title">Add New Directory User</Dialog.Title>
              <Dialog.Description id="add-user-description" className="add-user-drawer-description">
                Provision a Casahost user and specify their role and client account context.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button type="button" className="add-user-drawer-close" aria-label="Close Add User dialog">
                <X size={18} />
              </button>
            </Dialog.Close>
          </header>

          <form className="add-user-form" onSubmit={(e) => void onSubmit(e)}>
            <div className="add-user-form-body">
              {serverError && (
                <div className="form-error-banner" role="alert">
                  {serverError}
                </div>
              )}

              <div className="add-user-field">
                <label htmlFor="user-name-input">Full Name</label>
                <input
                  id="user-name-input"
                  placeholder="e.g. Leila Bennani"
                  autoFocus
                  {...form.register('displayName')}
                />
                {form.formState.errors.displayName && (
                  <span className="form-field-error">{form.formState.errors.displayName.message}</span>
                )}
              </div>

              <div className="add-user-field">
                <label htmlFor="user-email-input">Email Address</label>
                <input
                  id="user-email-input"
                  type="email"
                  placeholder="e.g. l.bennani@example.com"
                  {...form.register('email')}
                />
                {form.formState.errors.email && (
                  <span className="form-field-error">{form.formState.errors.email.message}</span>
                )}
              </div>

              <div className="add-user-field">
                <label htmlFor="user-phone-input">Phone Number (Optional)</label>
                <input
                  id="user-phone-input"
                  type="tel"
                  placeholder="e.g. +212 6 00 00 00 00"
                  {...form.register('phone')}
                />
              </div>

              <div className="add-user-field">
                <label htmlFor="user-role-select">Assigned Role</label>
                <select id="user-role-select" {...form.register('role')}>
                  <option value="VIP_OWNER">VIP Owner</option>
                  <option value="ESTATE_DIRECTOR">Estate Director</option>
                  <option value="HOST_MANAGER">Host Manager</option>
                  <option value="TECHNICIAN">Technician</option>
                  <option value="GUEST">Guest</option>
                </select>
              </div>

              {selectedRole === 'VIP_OWNER' && (
                <div style={{ marginTop: 12, padding: 14, border: '1px solid #e6e8ec', borderRadius: 8, background: '#fcfcfd' }}>
                  <label style={{ fontWeight: 700, fontSize: 12, color: '#17191d', marginBottom: 10, display: 'block' }}>
                    CLIENT ACCOUNT
                  </label>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 12 }}>
                    <div
                      onClick={() => form.setValue('clientAccountMode', 'NEW_CLIENT', { shouldDirty: true })}
                      style={{
                        padding: '10px 12px',
                        border: clientAccountMode === 'NEW_CLIENT' ? '2px solid #ff5a0a' : '1px solid #e6e8ec',
                        borderRadius: 8,
                        background: clientAccountMode === 'NEW_CLIENT' ? '#fff4ed' : '#ffffff',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <div>
                        <strong style={{ fontSize: 12, color: '#17191d', display: 'block' }}>+ Create New Client Account</strong>
                        <small style={{ fontSize: 11, color: '#717784' }}>Create an independent CASAHOST customer account for this Owner.</small>
                      </div>
                      <input type="radio" value="NEW_CLIENT" checked={clientAccountMode === 'NEW_CLIENT'} onChange={() => {}} style={{ accentColor: '#ff5a0a' }} />
                    </div>

                    <div
                      onClick={() => form.setValue('clientAccountMode', 'EXISTING_CLIENT', { shouldDirty: true })}
                      style={{
                        padding: '10px 12px',
                        border: clientAccountMode === 'EXISTING_CLIENT' ? '2px solid #ff5a0a' : '1px solid #e6e8ec',
                        borderRadius: 8,
                        background: clientAccountMode === 'EXISTING_CLIENT' ? '#fff4ed' : '#ffffff',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <div>
                        <strong style={{ fontSize: 12, color: '#17191d', display: 'block' }}>Add to Existing Client Account</strong>
                        <small style={{ fontSize: 11, color: '#717784' }}>Add this Owner to an existing CASAHOST customer account.</small>
                      </div>
                      <input type="radio" value="EXISTING_CLIENT" checked={clientAccountMode === 'EXISTING_CLIENT'} onChange={() => {}} style={{ accentColor: '#ff5a0a' }} />
                    </div>
                  </div>

                  {clientAccountMode === 'NEW_CLIENT' ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <label style={{ fontSize: 11, fontWeight: 600, color: '#17191d' }}>Account Name *</label>
                      <input
                        placeholder="e.g. Anas Ennadif Account"
                        style={{ fontSize: 12, padding: '7px 10px', borderRadius: 6, border: '1px solid #d1d5db', width: '100%', outline: 'none' }}
                        {...form.register('clientAccountName')}
                      />
                      <small style={{ fontSize: 10.5, color: '#717784', marginTop: 2 }}>
                        Groups the Owner, Properties and future guest access under one secure CASAHOST customer account.
                      </small>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <label style={{ fontSize: 11, fontWeight: 600, color: '#17191d' }}>Select Existing Account *</label>
                      <select
                        style={{ fontSize: 12, padding: '7px 10px', borderRadius: 6, border: '1px solid #d1d5db', width: '100%' }}
                        {...form.register('targetTenantId')}
                      >
                        <option value="">Choose an active Client Account</option>
                        {tenantOptions.map((tenant) => (
                          <option key={tenant.id} value={tenant.id}>
                            {tenant.name} ({tenant.ownerName} · {tenant.propertyCount} Properties)
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div style={{ marginTop: 14, padding: 10, background: '#f4f5f7', borderRadius: 6, border: '1px solid #e6e8ec', fontSize: 11 }}>
                    <div style={{ fontWeight: 700, textTransform: 'uppercase', fontSize: 10, letterSpacing: '0.5px', color: '#717784', marginBottom: 6 }}>
                      CLIENT ACCOUNT SUMMARY
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                      <div>
                        <span style={{ color: '#717784' }}>Account: </span>
                        <strong style={{ color: '#17191d' }}>
                          {clientAccountMode === 'NEW_CLIENT'
                            ? (clientAccountNameWatch || (displayNameWatch ? `${displayNameWatch} Account` : 'New Account'))
                            : (tenantOptions.find((t) => t.id === targetTenantWatch)?.name || 'Selected Account')}
                        </strong>
                      </div>
                      <div>
                        <span style={{ color: '#717784' }}>Primary Owner: </span>
                        <strong style={{ color: '#17191d' }}>{displayNameWatch || 'Pending'}</strong>
                      </div>
                      <div>
                        <span style={{ color: '#717784' }}>Initial Properties: </span>
                        <strong style={{ color: '#17191d' }}>0</strong>
                      </div>
                      <div>
                        <span style={{ color: '#717784' }}>User Role: </span>
                        <strong style={{ color: '#20b15a' }}>Owner</strong>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <footer className="add-user-drawer-footer">
              <button
                type="button"
                className="add-user-btn-cancel"
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="add-user-btn-primary"
                disabled={mutation.isPending}
              >
                {mutation.isPending ? 'Creating…' : 'Create User'}
              </button>
            </footer>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ActivationIcon({ status }: { readonly status: UserDirectoryActivationStatus }) {
  switch (status) {
    case 'ACTIVATED':
      return <CheckCircle2 size={13} className="activation--activated" />;
    case 'PENDING':
      return <Clock size={13} className="activation--pending" />;
    case 'REVOKED':
    case 'EXPIRED':
      return <XCircle size={13} className="activation--revoked" />;
    default:
      return <Clock size={13} className="activation--pending" />;
  }
}

function ActivationLabel({ status }: { readonly status: UserDirectoryActivationStatus }) {
  switch (status) {
    case 'ACTIVATED':
      return <strong className="activation--activated">Activated</strong>;
    case 'PENDING':
      return <strong className="activation--pending">Pending</strong>;
    case 'REVOKED':
      return <strong className="activation--revoked">Revoked</strong>;
    default:
      return <strong>{status}</strong>;
  }
}

function StatusPill({ status }: { readonly status: UserDirectoryAccountStatus }) {
  const label = status === 'ACTIVE' ? 'Active' : status === 'PENDING' ? 'Pending' : status === 'REVOKED' ? 'Revoked' : 'Suspended';
  const cls = status === 'ACTIVE' ? 'status-pill--active' : status === 'PENDING' ? 'status-pill--pending' : 'status-pill--revoked';
  return <span className={`status-pill ${cls}`}>{label}</span>;
}

function RoleBadge({ role }: { readonly role: UserDirectoryRole }) {
  const cls = `role-badge--${role.toLowerCase()}`;
  return <span className={`role-badge ${cls}`}>{roleDisplayLabels[role]}</span>;
}

function UserDirectoryRowActions({
  row,
  onStatusChange,
  onDeleteUser,
}: {
  readonly row: UserDirectoryRow;
  readonly onStatusChange: (userId: string, newStatus: UserDirectoryAccountStatus) => void;
  readonly onDeleteUser: (userId: string) => void;
}) {
  const navigate = useNavigate();

  return (
    <ActionsDropdown
      ariaLabel={`Actions menu for ${row.displayName}`}
      items={[
        {
          label: 'View details',
          icon: Eye,
          onClick: () => void navigate(`/admin/users/${row.id}`),
        },
        {
          label: 'Edit user',
          icon: Edit,
          onClick: () => void navigate(`/admin/users/${row.id}`),
        },
        {
          label: row.status === 'ACTIVE' ? 'Deactivate' : 'Activate',
          icon: row.status === 'ACTIVE' ? PauseCircle : CheckCircle,
          onClick: () => onStatusChange(row.id, row.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE'),
        },
        {
          label: 'Delete user',
          icon: Trash2,
          danger: true,
          onClick: () => onDeleteUser(row.id),
        },
      ]}
    />
  );
}

function UserDirectoryContent({
  snapshot,
  selectedRole,
  onRoleChange,
  searchQuery,
  onSearchChange,
  page,
  onPageChange,
  pageSize,
  onPageSizeChange,
}: {
  readonly snapshot: UserDirectorySnapshot;
  readonly selectedRole: 'ALL' | UserDirectoryRole;
  readonly onRoleChange: (role: 'ALL' | UserDirectoryRole) => void;
  readonly searchQuery: string;
  readonly onSearchChange: (query: string) => void;
  readonly page: number;
  readonly onPageChange: (page: number) => void;
  readonly pageSize: number;
  readonly onPageSizeChange: (size: number) => void;
}) {
  const { services } = useApplicationPlatform();
  const queryClient = useQueryClient();
  const [selectedProperty, setSelectedProperty] = useState<string>('ALL');
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [deleteTargetUser, setDeleteTargetUser] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const announce = (msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => setToastMessage(null), 4000);
  };

  const statusMutation = useMutation({
    mutationFn: ({ userId, status }: { userId: string; status: UserDirectoryAccountStatus }) =>
      services.userDirectory.updateUserStatus(userId, status),
    onSuccess: (updatedSnapshot) => {
      queryClient.setQueryData(['user-directory'], updatedSnapshot);
      announce('User status updated successfully.');
    },
    onError: (err: Error) => {
      announce(err.message || 'Failed to update user status.');
    },
  });

  const deleteUserMutation = useMutation({
    mutationFn: (userId: string) => services.userDirectory.deleteUser(userId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['user-directory'] }),
        queryClient.invalidateQueries({ queryKey: ['housings-portfolio'] }),
        queryClient.invalidateQueries({ queryKey: ['properties'] }),
        queryClient.invalidateQueries({ queryKey: ['houses'] }),
      ]);
      announce('User and assigned property deleted successfully.');
    },
    onError: (err: Error) => {
      announce(err.message || 'Failed to delete user.');
    },
  });

  const handleStatusChange = (userId: string, newStatus: UserDirectoryAccountStatus) => {
    statusMutation.mutate({ userId, status: newStatus });
  };

  const filteredRows = useMemo(() => {
    return snapshot.rows.filter((row) => {
      if (selectedProperty !== 'ALL' && row.assignedProperty?.id !== selectedProperty) return false;
      return true;
    });
  }, [snapshot.rows, selectedProperty]);

  const totalPages = Math.max(1, Math.ceil(snapshot.totalCount / pageSize));
  const startItem = snapshot.totalCount > 0 ? (page - 1) * pageSize + 1 : 0;
  const endItem = Math.min(snapshot.totalCount, page * pageSize);

  return (
    <AdminShell
      title="VIP User Directory"
      searchPlaceholder="Search villas, clients, devices…"
      activeItem="Clients"
    >
      <div className="vip-user-directory-layout">
        <div className="directory-main-column">
          <section className="directory-kpi-grid" aria-label="Directory key performance indicators">
            <article className="directory-kpi-card">
              <div className="directory-kpi-icon">
                <Users size={18} />
              </div>
              <div className="directory-kpi-content">
                <span className="directory-kpi-label">Total Users</span>
                <strong className="directory-kpi-value">{snapshot.metrics.totalUsers.count}</strong>
                <span className="directory-kpi-trend">
                  <ArrowUpRight size={10} /> +{snapshot.metrics.totalUsers.trendPercent}% vs last month
                </span>
              </div>
            </article>

            <article className="directory-kpi-card">
              <div className="directory-kpi-icon">
                <ShieldCheck size={18} />
              </div>
              <div className="directory-kpi-content">
                <span className="directory-kpi-label">VIP Owners</span>
                <strong className="directory-kpi-value">{snapshot.metrics.vipOwners.count}</strong>
                <span className="directory-kpi-trend">
                  <ArrowUpRight size={10} /> +{snapshot.metrics.vipOwners.trendPercent}% vs last month
                </span>
              </div>
            </article>

            <article className="directory-kpi-card">
              <div className="directory-kpi-icon">
                <Radio size={18} />
              </div>
              <div className="directory-kpi-content">
                <span className="directory-kpi-label">Active Sessions</span>
                <strong className="directory-kpi-value">{snapshot.metrics.activeSessions.count}</strong>
                <span className="directory-kpi-trend">
                  <ArrowUpRight size={10} /> +{snapshot.metrics.activeSessions.trendPercent}% vs last month
                </span>
              </div>
            </article>

            <article className="directory-kpi-card">
              <div className="directory-kpi-icon">
                <KeyRound size={18} />
              </div>
              <div className="directory-kpi-content">
                <span className="directory-kpi-label">Temporary Guest Keys</span>
                <strong className="directory-kpi-value">{snapshot.metrics.temporaryGuestKeys.count}</strong>
                <span className="directory-kpi-trend">
                  <ArrowUpRight size={10} /> +{snapshot.metrics.temporaryGuestKeys.trendPercent}% vs last month
                </span>
              </div>
            </article>
          </section>

          <section className="directory-card">
            <header className="directory-toolbar">
              <nav className="directory-role-tabs" aria-label="Role filters">
                {roleTabOptions.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={selectedRole === tab.id}
                    className="directory-role-tab"
                    onClick={() => onRoleChange(tab.id)}
                  >
                    {tab.label}
                  </button>
                ))}
              </nav>

              <div className="directory-controls">
                <select
                  aria-label="Filter by assigned property"
                  className="directory-property-select"
                  value={selectedProperty}
                  onChange={(e) => setSelectedProperty(e.target.value)}
                >
                  <option value="ALL">All Properties</option>
                  {snapshot.properties.map((prop) => (
                    <option key={prop.id} value={prop.id}>
                      {prop.name}
                    </option>
                  ))}
                </select>

                <label className="directory-search">
                  <Search size={13} />
                  <input
                    aria-label="Search users"
                    placeholder="Search users..."
                    value={searchQuery}
                    onChange={(e) => onSearchChange(e.target.value)}
                  />
                </label>

                <button
                  type="button"
                  className="directory-filter-btn"
                  aria-label="Filter options"
                  onClick={() => announce('Additional filters are active.')}
                >
                  <SlidersHorizontal size={13} />
                </button>
              </div>
            </header>

            <div className="directory-table-wrap" role="region" aria-label="VIP users directory table" tabIndex={0}>
              <table className="directory-table">
                <thead>
                  <tr>
                    <th>User</th>
                    <th>Role</th>
                    <th>Assigned Property</th>
                    <th>Mobile Activation</th>
                    <th>Active Devices</th>
                    <th>Last Active</th>
                    <th>Status</th>
                    <th style={{ width: 40, textAlign: 'center' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <div className="user-cell">
                          <UserAvatar name={row.displayName} position={row.avatarPosition} />
                          <div className="user-details">
                            <strong>{row.displayName}</strong>
                            <small>{row.email}</small>
                          </div>
                        </div>
                      </td>

                      <td>
                        <RoleBadge role={row.role} />
                      </td>

                      <td>
                        {row.assignedProperty ? (
                          <div className="property-cell">
                            <VillaThumbnail position={row.assignedProperty.imagePosition} />
                            <div className="property-info">
                              <strong>{row.assignedProperty.name}</strong>
                              <small>{row.assignedProperty.city}</small>
                            </div>
                          </div>
                        ) : (
                          <span style={{ fontSize: 11, color: '#717784' }}>No property assigned</span>
                        )}
                      </td>

                      <td>
                        <div className="activation-cell">
                          <ActivationIcon status={row.mobileActivation.status} />
                          <div>
                            <ActivationLabel status={row.mobileActivation.status} />
                            <small>{row.mobileActivation.date}</small>
                          </div>
                        </div>
                      </td>

                      <td>
                        <div className="devices-cell">
                          <Smartphone size={13} style={{ color: '#717784' }} />
                          <span>
                            <strong>{row.activeDevices}</strong>
                            <small>{row.activeDevices === 1 ? 'Device' : 'Devices'}</small>
                          </span>
                        </div>
                      </td>

                      <td>
                        <div className="last-active-cell">
                          <i
                            className={`status-dot status-dot--${row.lastActive.state.toLowerCase()}`}
                          />
                          <span>{row.lastActive.label}</span>
                        </div>
                      </td>

                      <td>
                        <StatusPill status={row.status} />
                      </td>

                      <td style={{ textAlign: 'center' }}>
                        <UserDirectoryRowActions row={row} onStatusChange={handleStatusChange} onDeleteUser={(id) => setDeleteTargetUser(id)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {filteredRows.length === 0 && (
                <div className="directory-state-empty">
                  <Search size={24} style={{ color: '#9ca3af' }} />
                  <strong>No users match your criteria</strong>
                  <p>Try clearing filters or searching for another name or property.</p>
                </div>
              )}
            </div>

            <footer className="directory-footer">
              <span>
                Showing {startItem} to {endItem} of {snapshot.totalCount} users
              </span>

              <div className="pagination-controls" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button
                  type="button"
                  className="page-btn"
                  aria-label="Previous page"
                  disabled={page <= 1}
                  onClick={() => onPageChange(Math.max(1, page - 1))}
                >
                  <ChevronLeft size={12} />
                </button>

                <span style={{ fontSize: 11, fontWeight: 600, padding: '0 4px', color: '#17191d' }}>
                  Page {page} of {totalPages}
                </span>

                <button
                  type="button"
                  className="page-btn"
                  aria-label="Next page"
                  disabled={page >= totalPages}
                  onClick={() => onPageChange(page + 1)}
                >
                  <ChevronRight size={12} />
                </button>

                <select
                  aria-label="Rows per page"
                  className="page-size-select"
                  value={String(pageSize)}
                  onChange={(e) => onPageSizeChange(Number(e.target.value))}
                >
                  <option value="10">10 / page</option>
                  <option value="20">20 / page</option>
                  <option value="50">50 / page</option>
                </select>
              </div>
            </footer>
          </section>
        </div>

        <aside className="user-directory-rail" aria-label="Operational user context">
          <section className="rail-card">
            <header className="rail-card-header">
              <h2>Recent Access Activity</h2>
              <button type="button" onClick={() => announce('Viewing full audit log.')}>
                Audit Log
              </button>
            </header>
            <ul className="activity-list">
              {snapshot.recentActivity.map((activity) => (
                <li key={activity.id} className="activity-item">
                  <UserAvatar
                    name={activity.userName}
                    position={activity.userAvatarPosition}
                    className="activity-avatar"
                  />
                  <div className="activity-details">
                    <strong>{activity.userName}</strong>
                    <span>{activity.action}</span>
                    <small>
                      <Clock size={9} />
                      {activity.timeAgo}
                    </small>
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <section className="rail-card">
            <header className="rail-card-header">
              <h2>New Client Enrollments</h2>
              <a href="#view-all" onClick={(e) => { e.preventDefault(); announce('Viewing all pending client enrollments.'); }}>
                View All
              </a>
            </header>
            <ul className="enrollment-list">
              {snapshot.newEnrollments.map((enrolment) => (
                <li key={enrolment.id} className="enrollment-item">
                  <span
                    aria-hidden="true"
                    className={`initials-avatar initials--${enrolment.initialsColor.toLowerCase()}`}
                  >
                    {enrolment.initials}
                  </span>
                  <div className="enrollment-details">
                    <strong>{enrolment.userName}</strong>
                    <span>{enrolment.propertyName}</span>
                    <small>{enrolment.enrolledAgo}</small>
                  </div>
                </li>
              ))}
            </ul>

            <button
              type="button"
              className="add-user-rail-btn"
              onClick={() => setAddModalOpen(true)}
              style={{ marginTop: 14 }}
            >
              <Plus size={14} /> Add New User
            </button>
          </section>
        </aside>

        <AddUserModal
          open={addModalOpen}
          onOpenChange={setAddModalOpen}
          onUserCreated={() => {
            announce('New directory user provisioned successfully.');
            void queryClient.invalidateQueries({ queryKey: ['user-directory'] });
          }}
        />
        <ConfirmDialog
          open={Boolean(deleteTargetUser)}
          onOpenChange={(op) => { if (!op) setDeleteTargetUser(null); }}
          title="Delete User Account?"
          description="This will permanently delete this user account and clean up associated access memberships. This action cannot be undone."
          onConfirm={() => {
            const id = deleteTargetUser;
            setDeleteTargetUser(null);
            if (id) deleteUserMutation.mutate(id);
          }}
        />
      </div>

      {toastMessage && (
        <div className="dashboard-toast dashboard-toast--visible" role="status" aria-live="polite">
          {toastMessage}
        </div>
      )}
    </AdminShell>
  );
}

export function VIPUserDirectoryPage() {
  const [selectedRole, setSelectedRole] = useState<'ALL' | UserDirectoryRole>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(10);

  const query = useUserDirectoryQuery({
    role: selectedRole,
    search: searchQuery || undefined,
    page,
    pageSize,
  });

  if (query.isPending) {
    return (
      <AdminShell title="VIP User Directory" activeItem="Clients">
        <div
          className="directory-state-empty"
          aria-label="Loading VIP user directory"
          style={{ minHeight: '60vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}
        >
          <RefreshCw size={28} style={{ animation: 'spin 1s linear infinite', color: '#ff5a0a' }} />
          <h1 style={{ fontSize: 14, fontWeight: 700, margin: '12px 0 4px' }}>Loading VIP User Directory</h1>
          <p style={{ fontSize: 11, color: '#6b7280' }}>Fetching directory records and access policies…</p>
        </div>
      </AdminShell>
    );
  }

  if (query.isError) {
    return (
      <AdminShell title="VIP User Directory" activeItem="Clients">
        <div
          className="directory-state-empty"
          role="alert"
          style={{ minHeight: '60vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}
        >
          <AlertTriangle size={32} style={{ color: '#ef4444' }} />
          <h1 style={{ fontSize: 14, fontWeight: 700, margin: '12px 0 4px' }}>User Directory Unavailable</h1>
          <p style={{ fontSize: 11, color: '#6b7280' }}>
            {query.error instanceof Error ? query.error.message : 'Could not fetch user directory from the platform repository.'}
          </p>
          <button
            type="button"
            onClick={() => void query.refetch()}
            style={{
              marginTop: 12,
              padding: '6px 14px',
              borderRadius: 6,
              background: '#ff5a0a',
              color: 'white',
              border: 0,
              fontSize: 11,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Retry directory
          </button>
        </div>
      </AdminShell>
    );
  }

  return (
    <UserDirectoryContent
      snapshot={query.data}
      selectedRole={selectedRole}
      onRoleChange={(role) => { setSelectedRole(role); setPage(1); }}
      searchQuery={searchQuery}
      onSearchChange={(search) => { setSearchQuery(search); setPage(1); }}
      page={page}
      onPageChange={setPage}
      pageSize={pageSize}
      onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
    />
  );
}
