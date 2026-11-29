/**
 * Canonical principal-scoped Owner profile contract.
 *
 * This data model is intentionally separate from session and trusted-device
 * state.  The server remains authoritative for every value.
 */
export interface OwnerProfile {
  id: number;
  firstName: string;
  lastName: string;
  displayName: string;
  email: string;
  phone?: string | null;
  address?: string | null;
  photoUrl?: string | null;
  role: string;
  language?: string | null;
  theme?: string | null;
  notificationsEnabled?: boolean;
  createdAt?: string | null;
  updatedAt?: string | null;
}

/** Only fields explicitly supported by the Owner self-service API. */
export interface OwnerProfileUpdate {
  firstName?: string;
  lastName?: string;
  phone?: string;
  language?: string;
}
