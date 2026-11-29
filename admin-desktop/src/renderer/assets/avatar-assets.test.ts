import { resolveAvatarAsset } from './avatar-assets';

describe('avatar asset resolution', () => {
  it('resolves registered repository IDs and explicitly falls back for unknown IDs', () => {
    expect(resolveAvatarAsset('avatar.owner.youssef')).toMatchObject({ backgroundPosition: '100% center' });
    expect(resolveAvatarAsset('avatar.owner.karim')?.imageUrl).toContain('dashboard-kpis-admin-strip');
    expect(resolveAvatarAsset('avatar.missing')).toBeUndefined();
    expect(resolveAvatarAsset()).toBeUndefined();
  });
});
