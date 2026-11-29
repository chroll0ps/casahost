/** Shared TanStack Query keys for every Owner device surface. */
export const deviceKeys = {
  all: ['owner', 'devices'] as const,
  detail: (deviceId: number) => ['owner', 'devices', deviceId] as const,
  byProperty: (propertyId: number) => ['owner', 'properties', propertyId, 'devices'] as const,
  byRoom: (roomId: number) => ['owner', 'rooms', roomId, 'devices'] as const,
};
