'use client';

import { useEffect, useState } from 'react';
import { useHouses } from './useHouses';
import { useAuthStore } from '@/lib/stores/useAuthStore';
import { useCurrentUser } from './useAuth';

const SELECTED_PROPERTY_KEY = 'casahost-selected-property-id';

export function useOwnerProperty() {
  // The Owner layout is the single canonical /api/auth/me bootstrap. Once it
  // has accepted the session, read the same in-memory principal here instead
  // of starting another auth request for every property-aware screen.
  const mirroredUser = useAuthStore((state) => state.user);
  // The store is a rendering hint and can briefly lag the canonical auth
  // query during the first authenticated route mount. Falling back to the
  // already-deduplicated /api/auth/me result prevents the property query from
  // remaining permanently disabled behind an owner-workspace loader.
  const { data: serverUser } = useCurrentUser();
  const user = mirroredUser ?? serverUser;
  const housesQuery = useHouses(user?.id ?? '');
  const [selectedId, setSelectedId] = useState<string>();

  useEffect(() => {
    if (!housesQuery.data) return;
    const remembered = typeof window !== 'undefined' ? localStorage.getItem(SELECTED_PROPERTY_KEY) ?? undefined : undefined;
    const selected = housesQuery.data.find((house) => house.id === remembered) ?? housesQuery.data[0];
    setSelectedId(selected?.id);
    if (selected) localStorage.setItem(SELECTED_PROPERTY_KEY, selected.id);
    else localStorage.removeItem(SELECTED_PROPERTY_KEY);
  }, [housesQuery.data]);

  const setSelectedPropertyId = (id: string) => {
    if (!housesQuery.data?.some((house) => house.id === id)) return;
    setSelectedId(id);
    localStorage.setItem(SELECTED_PROPERTY_KEY, id);
  };

  return { user, houses: housesQuery.data ?? [], selectedProperty: housesQuery.data?.find((house) => house.id === selectedId), selectedPropertyId: selectedId, setSelectedPropertyId, ...housesQuery };
}
