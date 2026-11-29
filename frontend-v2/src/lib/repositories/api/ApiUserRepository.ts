import { apiFetch, extractApiData } from '@/lib/api/client';
import { User } from '@/types/domain';
import { IUserRepository } from '../interfaces';

type BackendUser = {
  id: number | string;
  email: string;
  firstName?: string | null;
  lastName?: string | null;
  role?: string | null;
  photoUrl?: string | null;
  phone?: string | null;
  tenants?: Array<{ id?: string; name?: string; role?: string; status?: string }>;
};

function toRole(role: string | null | undefined): User['role'] {
  switch ((role ?? '').toUpperCase()) {
    case 'ADMIN':
    case 'SUPER_ADMIN':
    case 'TENANT_ADMIN':
      return 'admin';
    case 'PROPERTY_MANAGER':
      return 'property_manager';
    case 'AUTHORIZED_MEMBER':
    case 'GUEST':
      return 'authorized_member';
    default:
      return 'owner';
  }
}

export function mapBackendUser(dto: BackendUser): User {
  const name = [dto.firstName, dto.lastName].filter(Boolean).join(' ').trim() || dto.email;
  const activeTenant = dto.tenants?.find((tenant) => tenant.status === 'ACTIVE') ?? dto.tenants?.[0];
  return {
    id: String(dto.id),
    name,
    email: dto.email,
    ...(dto.phone ? { phone: dto.phone } : {}),
    role: toRole(dto.role),
    ...(dto.photoUrl ? { avatarUrl: dto.photoUrl } : {}),
    ...(activeTenant?.id ? { tenantId: activeTenant.id } : {}),
    ...(activeTenant?.name ? { tenantName: activeTenant.name } : {}),
    tenants: dto.tenants ?? [],
  };
}

export class ApiUserRepository implements IUserRepository {
  async getCurrentUser(): Promise<User> {
    const body = await apiFetch<BackendUser>('/api/auth/me');
    return mapBackendUser(extractApiData<BackendUser>(body));
  }

  async getUserById(id: string): Promise<User> {
    const currentUser = await this.getCurrentUser();
    if (currentUser.id !== id) throw new Error('Authenticated user mismatch.');
    return currentUser;
  }
}
