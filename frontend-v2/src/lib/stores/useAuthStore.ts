import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { OwnerAuthorizationContext } from '@/types/permissions';
import { clearRouterState } from '@/lib/realtime/realtime-event-router';
import { apiFetch, clearLegacyAuthStorage, clearOwnerSessionStorage } from '@/lib/api/client';
import { User } from '@/types/domain';

export type AuthenticatedUser = User & { id: string };

export interface AuthSessionInput {
  user: AuthenticatedUser;
  context?: OwnerAuthorizationContext;
}

const EMPTY_CONTEXT: OwnerAuthorizationContext = {
  userId: '',
  tenantId: '',
  memberships: [],
  permissions: [],
};

interface AuthState {
  isAuthenticated: boolean;
  user?: AuthenticatedUser;
  context: OwnerAuthorizationContext;
  login: (session: AuthSessionInput) => void;
  syncFromServer: (user: AuthenticatedUser) => void;
  logout: () => Promise<void>;
  setContext: (context: OwnerAuthorizationContext) => void;
}

export function contextFromUser(user: AuthenticatedUser): OwnerAuthorizationContext {
  const tenants = user.tenants ?? [];
  const tenantId = user.tenantId ?? tenants.find((tenant) => tenant.status === 'ACTIVE')?.id ?? tenants[0]?.id ?? '';
  const membershipType = user.role === 'property_manager' ? 'PROPERTY_MANAGER' : user.role === 'authorized_member' ? 'AUTHORIZED_MEMBER' : 'TENANT_OWNER';
  return {
    userId: user.id,
    tenantId,
    memberships: tenantId ? [{ tenantId, membershipType, propertyIds: [] }] : [],
    permissions: [],
  };
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      isAuthenticated: false,
      user: undefined,
      context: EMPTY_CONTEXT,
      login: ({ user, context }) => {
        // Remove credentials written by pre-convergence builds. The browser
        // session is established by the HttpOnly cookie and confirmed by
        // /api/auth/me; this store only mirrors UI state.
        clearOwnerSessionStorage();
        set({ isAuthenticated: true, user, context: context ?? contextFromUser(user) });
      },
      syncFromServer: (user) => {
        set({ isAuthenticated: true, user, context: contextFromUser(user) });
      },
      logout: async () => {
        // Revoke the server-side cookie session before clearing local UI state.
        // The request is best-effort so logout remains usable if the network is
        // unavailable, while the local session is always cleared.
        try {
          await apiFetch('/api/auth/logout', { method: 'POST' });
        } catch {
          // The server may already be unavailable or the session may be gone.
        } finally {
          clearRouterState();
          clearOwnerSessionStorage();
          set({ isAuthenticated: false, user: undefined, context: EMPTY_CONTEXT });
        }
      },
      setContext: (context) => set({ context }),
    }),
    {
      // This is a non-secret UI hint only. It intentionally contains no
      // bearer credential and never grants access without /api/auth/me.
      name: 'casahost-owner-ui-state',
      version: 2,
      migrate: (persistedState) => {
        clearLegacyAuthStorage();
        const state = persistedState as Partial<AuthState> | undefined;
        return {
          isAuthenticated: Boolean(state?.isAuthenticated),
          user: state?.user,
          context: state?.context ?? EMPTY_CONTEXT,
        };
      },
      onRehydrateStorage: () => {
        // Hydration is the earliest reliable client-side migration hook.
        clearLegacyAuthStorage();
      },
      partialize: (state) => ({ isAuthenticated: state.isAuthenticated, user: state.user, context: state.context }),
    },
  ),
);
