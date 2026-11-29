import dashboardAssetStrip from './images/dashboard-kpis-admin-strip.png';
import { assetRegistry } from './registry';

export type ResolvedAvatarAsset = { readonly imageUrl: string; readonly backgroundPosition: string };

const visuals: Readonly<Record<string, ResolvedAvatarAsset>> = {
  'avatar.admin.primary': { imageUrl: dashboardAssetStrip, backgroundPosition: '100% center' },
  'avatar.owner.youssef': { imageUrl: dashboardAssetStrip, backgroundPosition: '100% center' },
  'avatar.owner.karim': { imageUrl: dashboardAssetStrip, backgroundPosition: '100% center' },
};

/** Resolves stable repository asset IDs through the approved asset registry. Unknown IDs deliberately fall back to initials. */
export function resolveAvatarAsset(assetId?: string): ResolvedAvatarAsset | undefined {
  if (!assetId) return undefined;
  const registered = assetRegistry.find((record) => record.id === assetId && record.category === 'avatar');
  return registered ? visuals[registered.id] : undefined;
}
