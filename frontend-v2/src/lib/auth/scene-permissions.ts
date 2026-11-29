import { OwnerAuthorizationContext } from '@/types/permissions';
import { canManageScene } from './authorization';

/**
 * UI guard for scene management. A missing scene-management claim means the
 * backend remains the authority (and keeps existing owner sessions usable).
 * Explicit scene-management claims, including DENY, are respected locally.
 */
export function canManageSceneInUi(context: OwnerAuthorizationContext, sceneId: string): boolean {
  const claims = context.permissions.filter((permission) => permission.capability === 'canManageScene');
  return claims.length === 0 ? true : canManageScene(context, sceneId);
}

export function canCreateSceneInUi(context: OwnerAuthorizationContext): boolean {
  const claims = context.permissions.filter((permission) => permission.capability === 'canManageScene');
  if (claims.length === 0) return true;
  let allowed = false;
  for (const claim of claims) {
    if (claim.resourceId !== undefined) continue;
    if (claim.effect === 'DENY') return false;
    if (claim.effect === 'ALLOW') allowed = true;
  }
  return allowed;
}
