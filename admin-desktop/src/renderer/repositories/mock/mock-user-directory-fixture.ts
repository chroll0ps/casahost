import type {
  CreateDirectoryUserInput,
  UserDirectoryAccountStatus,
  UserDirectoryEnrollment,
  UserDirectoryFilters,
  UserDirectoryMetrics,
  UserDirectoryPropertyOption,
  UserDirectoryRecentActivity,
  UserDirectoryRow,
  UserDirectorySnapshot,
} from '../interfaces/user-directory-repository';
import { RepositoryError } from '../interfaces/common';

export const mockUserDirectoryMetrics: UserDirectoryMetrics = {
  totalUsers: { count: 512, trendPercent: 12.6 },
  vipOwners: { count: 86, trendPercent: 8.3 },
  activeSessions: { count: 132, trendPercent: 14.7 },
  temporaryGuestKeys: { count: 28, trendPercent: 5.1 },
};

export const mockUserDirectoryProperties: readonly UserDirectoryPropertyOption[] = [
  { id: 'villa-noor', name: 'Villa Noor', city: 'Marrakech' },
  { id: 'villa-oceanic', name: 'Villa Oceanic', city: 'Casablanca' },
  { id: 'villa-atlas-view', name: 'Villa Atlas View', city: 'Marrakech' },
  { id: 'villa-palmier', name: 'Villa Palmier', city: 'Rabat' },
  { id: 'villa-azure', name: 'Villa Azure', city: 'Tangier' },
];

export const mockUserDirectoryRecentActivity: readonly UserDirectoryRecentActivity[] = [
  {
    id: 'act-1',
    userName: 'Fatima Zahra',
    userAvatarPosition: 0,
    action: 'Accessed Villa Noor',
    timeAgo: '2 min ago',
    dotColor: 'GREEN',
  },
  {
    id: 'act-2',
    userName: 'Youssef Benkirane',
    userAvatarPosition: 1,
    action: 'Accessed Villa Oceanic',
    timeAgo: '15 min ago',
    dotColor: 'GREEN',
  },
  {
    id: 'act-3',
    userName: 'Amina El Idrissi',
    userAvatarPosition: 2,
    action: 'Updated guest key',
    timeAgo: '28 min ago',
    dotColor: 'GREEN',
  },
  {
    id: 'act-4',
    userName: 'Hicham Abouai',
    userAvatarPosition: 3,
    action: 'Accessed Villa Palmier',
    timeAgo: '1 hr ago',
    dotColor: 'GREEN',
  },
  {
    id: 'act-5',
    userName: 'Sara El Mansouri',
    userAvatarPosition: 5,
    action: 'Requested access',
    timeAgo: '1 day ago',
    dotColor: 'ORANGE',
  },
];

export const mockUserDirectoryEnrollments: readonly UserDirectoryEnrollment[] = [
  {
    id: 'enr-1',
    userName: 'Nadia Cherkaoui',
    initials: 'NC',
    initialsColor: 'PURPLE',
    propertyName: 'Villa Azure',
    enrolledAgo: 'Enrolled 3 hrs ago',
  },
  {
    id: 'enr-2',
    userName: 'Yassine Amrani',
    initials: 'YA',
    initialsColor: 'GREEN',
    propertyName: 'Villa Noor',
    enrolledAgo: 'Enrolled 6 hrs ago',
  },
  {
    id: 'enr-3',
    userName: 'Laila Berrada',
    initials: 'LB',
    initialsColor: 'ORANGE',
    propertyName: 'Villa Oceanic',
    enrolledAgo: 'Enrolled 9 hrs ago',
  },
];

export const initialMockUserDirectoryRows: readonly UserDirectoryRow[] = [
  {
    id: 'user-fatima-zahra',
    displayName: 'Fatima Zahra',
    email: 'fatima.zahra@example.com',
    phone: '+212 6 11 22 33 44',
    avatarPosition: 0,
    role: 'VIP_OWNER',
    assignedProperty: {
      id: 'villa-noor',
      name: 'Villa Noor',
      city: 'Marrakech',
      imagePosition: 1,
    },
    mobileActivation: {
      status: 'ACTIVATED',
      date: 'Mar 12, 2025',
    },
    activeDevices: 3,
    lastActive: {
      timestamp: '2026-08-19T14:20:00Z',
      label: '2 min ago',
      state: 'ONLINE',
    },
    status: 'ACTIVE',
  },
  {
    id: 'user-youssef-benkirane',
    displayName: 'Youssef Benkirane',
    email: 'y.benkirane@example.com',
    phone: '+212 6 12 34 56 78',
    avatarPosition: 1,
    role: 'ESTATE_DIRECTOR',
    assignedProperty: {
      id: 'villa-oceanic',
      name: 'Villa Oceanic',
      city: 'Casablanca',
      imagePosition: 0,
    },
    mobileActivation: {
      status: 'ACTIVATED',
      date: 'Feb 28, 2025',
    },
    activeDevices: 2,
    lastActive: {
      timestamp: '2026-08-19T14:05:00Z',
      label: '15 min ago',
      state: 'ONLINE',
    },
    status: 'ACTIVE',
  },
  {
    id: 'user-amina-elidrissi',
    displayName: 'Amina El Idrissi',
    email: 'amina.elidrissi@example.com',
    phone: '+212 6 33 44 55 66',
    avatarPosition: 2,
    role: 'HOST_MANAGER',
    assignedProperty: {
      id: 'villa-atlas-view',
      name: 'Villa Atlas View',
      city: 'Marrakech',
      imagePosition: 2,
    },
    mobileActivation: {
      status: 'ACTIVATED',
      date: 'Mar 03, 2025',
    },
    activeDevices: 4,
    lastActive: {
      timestamp: '2026-08-19T13:52:00Z',
      label: '28 min ago',
      state: 'ONLINE',
    },
    status: 'ACTIVE',
  },
  {
    id: 'user-hicham-abouai',
    displayName: 'Hicham Abouai',
    email: 'hicham.abouai@example.com',
    phone: '+212 6 44 55 66 77',
    avatarPosition: 3,
    role: 'TECHNICIAN',
    assignedProperty: {
      id: 'villa-palmier',
      name: 'Villa Palmier',
      city: 'Rabat',
      imagePosition: 3,
    },
    mobileActivation: {
      status: 'ACTIVATED',
      date: 'Feb 17, 2025',
    },
    activeDevices: 1,
    lastActive: {
      timestamp: '2026-08-19T13:20:00Z',
      label: '1 hr ago',
      state: 'ONLINE',
    },
    status: 'ACTIVE',
  },
  {
    id: 'user-karim-bennani',
    displayName: 'Karim Bennani',
    email: 'k.bennani@example.com',
    phone: '+212 6 55 66 77 88',
    avatarPosition: 4,
    role: 'VIP_OWNER',
    assignedProperty: {
      id: 'villa-azure',
      name: 'Villa Azure',
      city: 'Tangier',
      imagePosition: 4,
    },
    mobileActivation: {
      status: 'ACTIVATED',
      date: 'Mar 01, 2025',
    },
    activeDevices: 5,
    lastActive: {
      timestamp: '2026-08-19T12:20:00Z',
      label: '2 hrs ago',
      state: 'ONLINE',
    },
    status: 'ACTIVE',
  },
  {
    id: 'user-sara-elmansouri',
    displayName: 'Sara El Mansouri',
    email: 'sara.mansouri@example.com',
    phone: '+212 6 66 77 88 99',
    avatarPosition: 5,
    role: 'GUEST',
    assignedProperty: {
      id: 'villa-noor',
      name: 'Villa Noor',
      city: 'Marrakech',
      imagePosition: 1,
    },
    mobileActivation: {
      status: 'PENDING',
      date: 'Mar 07, 2025',
    },
    activeDevices: 0,
    lastActive: {
      timestamp: '2026-08-18T14:20:00Z',
      label: '1 day ago',
      state: 'IDLE',
    },
    status: 'PENDING',
  },
  {
    id: 'user-mehdi-talbi',
    displayName: 'Mehdi Talbi',
    email: 'mehdi.talbi@example.com',
    phone: '+212 6 77 88 99 00',
    avatarPosition: 6,
    role: 'ESTATE_DIRECTOR',
    assignedProperty: {
      id: 'villa-palmier',
      name: 'Villa Palmier',
      city: 'Rabat',
      imagePosition: 3,
    },
    mobileActivation: {
      status: 'ACTIVATED',
      date: 'Feb 23, 2025',
    },
    activeDevices: 3,
    lastActive: {
      timestamp: '2026-08-17T14:20:00Z',
      label: '2 days ago',
      state: 'IDLE',
    },
    status: 'ACTIVE',
  },
  {
    id: 'user-omar-elfassi',
    displayName: 'Omar El Fassi',
    email: 'omar.elfassi@example.com',
    phone: '+212 6 88 99 00 11',
    avatarPosition: 7,
    role: 'TECHNICIAN',
    assignedProperty: {
      id: 'villa-atlas-view',
      name: 'Villa Atlas View',
      city: 'Marrakech',
      imagePosition: 2,
    },
    mobileActivation: {
      status: 'REVOKED',
      date: 'Feb 10, 2025',
    },
    activeDevices: 0,
    lastActive: {
      timestamp: '2026-08-12T14:20:00Z',
      label: '1 week ago',
      state: 'INACTIVE',
    },
    status: 'REVOKED',
  },
  {
    id: 'user-nadia-cherkaoui',
    displayName: 'Nadia Cherkaoui',
    email: 'nadia.cherkaoui@example.com',
    phone: '+212 6 99 00 11 22',
    avatarPosition: 2,
    role: 'VIP_OWNER',
    assignedProperty: {
      id: 'villa-azure',
      name: 'Villa Azure',
      city: 'Tangier',
      imagePosition: 4,
    },
    mobileActivation: {
      status: 'ACTIVATED',
      date: 'Mar 15, 2025',
    },
    activeDevices: 4,
    lastActive: {
      timestamp: '2026-08-19T11:20:00Z',
      label: '3 hrs ago',
      state: 'ONLINE',
    },
    status: 'ACTIVE',
  },
  {
    id: 'user-yassine-amrani',
    displayName: 'Yassine Amrani',
    email: 'yassine.amrani@example.com',
    phone: '+212 6 12 99 88 77',
    avatarPosition: 3,
    role: 'ESTATE_DIRECTOR',
    assignedProperty: {
      id: 'villa-noor',
      name: 'Villa Noor',
      city: 'Marrakech',
      imagePosition: 1,
    },
    mobileActivation: {
      status: 'ACTIVATED',
      date: 'Mar 14, 2025',
    },
    activeDevices: 3,
    lastActive: {
      timestamp: '2026-08-19T08:20:00Z',
      label: '6 hrs ago',
      state: 'ONLINE',
    },
    status: 'ACTIVE',
  },
  {
    id: 'user-laila-berrada',
    displayName: 'Laila Berrada',
    email: 'laila.berrada@example.com',
    phone: '+212 6 34 56 78 90',
    avatarPosition: 0,
    role: 'VIP_OWNER',
    assignedProperty: {
      id: 'villa-oceanic',
      name: 'Villa Oceanic',
      city: 'Casablanca',
      imagePosition: 0,
    },
    mobileActivation: {
      status: 'ACTIVATED',
      date: 'Mar 10, 2025',
    },
    activeDevices: 5,
    lastActive: {
      timestamp: '2026-08-19T05:20:00Z',
      label: '9 hrs ago',
      state: 'ONLINE',
    },
    status: 'ACTIVE',
  },
];

export const mockUserDirectorySnapshot: UserDirectorySnapshot = {
  metrics: mockUserDirectoryMetrics,
  rows: initialMockUserDirectoryRows.slice(0, 8),
  totalCount: 512,
  page: 1,
  pageSize: 10,
  totalPages: 64,
  properties: mockUserDirectoryProperties,
  recentActivity: mockUserDirectoryRecentActivity,
  newEnrollments: mockUserDirectoryEnrollments,
  updatedAt: '2026-08-19T14:20:00Z',
};

const normalize = (value: string) => value.trim().toLocaleLowerCase();

export function createMockUserDirectoryStore() {
  let rows: UserDirectoryRow[] = [...initialMockUserDirectoryRows];
  let enrollments: UserDirectoryEnrollment[] = [...mockUserDirectoryEnrollments];

  const getSnapshot = (filters?: UserDirectoryFilters): UserDirectorySnapshot => {
    const roleFilter = filters?.role ?? 'ALL';
    const propertyId = filters?.propertyId ?? 'ALL';
    const activationStatus = filters?.activationStatus ?? 'ALL';
    const accountStatus = filters?.accountStatus ?? 'ALL';
    const query = normalize(filters?.search ?? '');
    const page = filters?.page ?? 1;
    const pageSize = filters?.pageSize ?? 10;

    const filtered = rows.filter((row) => {
      if (roleFilter !== 'ALL' && row.role !== roleFilter) return false;
      if (propertyId !== 'ALL' && row.assignedProperty?.id !== propertyId) return false;
      if (activationStatus !== 'ALL' && row.mobileActivation.status !== activationStatus) return false;
      if (accountStatus !== 'ALL' && row.status !== accountStatus) return false;
      if (query) {
        const text = `${row.displayName} ${row.email} ${row.phone ?? ''} ${row.assignedProperty?.name ?? ''} ${row.assignedProperty?.city ?? ''} ${row.id}`.toLocaleLowerCase();
        if (!text.includes(query)) return false;
      }
      return true;
    });

    const vipCount = rows.filter((r) => r.role === 'VIP_OWNER').length;
    const guestKeys = rows.filter((r) => r.role === 'GUEST' && r.status === 'ACTIVE').length;

    const totalCount = 512 + (rows.length - initialMockUserDirectoryRows.length);
    const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
    const start = (page - 1) * pageSize;
    const paginatedRows = filtered.slice(start, start + pageSize);

    return {
      metrics: {
        totalUsers: { count: totalCount, trendPercent: 12.6 },
        vipOwners: { count: 86 + (vipCount - 4), trendPercent: 8.3 },
        activeSessions: { count: 132, trendPercent: 14.7 },
        temporaryGuestKeys: { count: 28 + guestKeys, trendPercent: 5.1 },
      },
      rows: paginatedRows,
      totalCount: filtered.length,
      page,
      pageSize,
      totalPages,
      properties: mockUserDirectoryProperties,
      recentActivity: mockUserDirectoryRecentActivity,
      newEnrollments: enrollments,
      updatedAt: new Date().toISOString(),
    };
  };

  const createUser = (input: CreateDirectoryUserInput): UserDirectorySnapshot => {
    const existing = rows.find((r) => normalize(r.email) === normalize(input.email));
    if (existing) {
      throw new RepositoryError('CONFLICT', 'A user with this email address already exists.');
    }

    const prop = mockUserDirectoryProperties.find((p) => p.id === input.propertyId) ?? mockUserDirectoryProperties[0]!;
    const initials = input.displayName
      .split(' ')
      .map((part) => part[0])
      .join('')
      .toUpperCase()
      .slice(0, 2);

    const defaultDevices: Record<string, number> = {
      VIP_OWNER: 4,
      ESTATE_DIRECTOR: 3,
      HOST_MANAGER: 2,
      TECHNICIAN: 1,
      GUEST: 0,
    };

    const newId = `user-${input.displayName.toLowerCase().replace(/[^a-z0-9]/g, '-')}-${Date.now().toString().slice(-4)}`;

    const newRow: UserDirectoryRow = {
      id: newId,
      displayName: input.displayName,
      email: input.email,
      phone: input.phone || '+212 6 00 00 00 00',
      avatarPosition: (rows.length % 8),
      role: input.role,
      assignedProperty: {
        id: prop.id,
        name: prop.name,
        city: prop.city,
        imagePosition: 0,
      },
      mobileActivation: {
        status: 'PENDING',
        date: 'Just now',
      },
      activeDevices: defaultDevices[input.role] ?? 0,
      lastActive: {
        timestamp: new Date().toISOString(),
        label: 'Just now',
        state: 'ONLINE',
      },
      status: 'ACTIVE',
    };

    rows = [newRow, ...rows];

    const newEnrollment: UserDirectoryEnrollment = {
      id: `enr-${Date.now()}`,
      userName: input.displayName,
      initials,
      initialsColor: input.role === 'VIP_OWNER' ? 'ORANGE' : input.role === 'ESTATE_DIRECTOR' ? 'PURPLE' : 'GREEN',
      propertyName: prop.name,
      enrolledAgo: 'Enrolled just now',
    };

    enrollments = [newEnrollment, ...enrollments];

    return getSnapshot();
  };

  const updateUserStatus = (userId: string, status: UserDirectoryAccountStatus): UserDirectorySnapshot => {
    const index = rows.findIndex((r) => r.id === userId);
    if (index < 0) {
      throw new RepositoryError('NOT_FOUND', 'User was not found.');
    }

    const current = rows[index]!;
    const updated: UserDirectoryRow = {
      ...current,
      status,
      mobileActivation: status === 'REVOKED' ? { status: 'REVOKED', date: 'Just now' } : current.mobileActivation,
      activeDevices: status === 'REVOKED' || status === 'SUSPENDED' ? 0 : current.activeDevices,
    };

    rows[index] = updated;
    return getSnapshot();
  };

  const deleteUser = (userId: string): UserDirectorySnapshot => {
    rows = rows.filter((r) => r.id !== userId);
    return getSnapshot();
  };

  return {
    getSnapshot,
    createUser,
    updateUserStatus,
    deleteUser,
  };
}
