import { describe, expect, it } from 'vitest';
import {
  isProtectedOwnerPath,
  OWNER_LAST_AUTH_ROUTE_COOKIE,
  OWNER_LAST_AUTH_ROUTE_STORAGE_KEY,
  readLastOwnerRoute,
  rememberLastOwnerRoute,
  safeOwnerReturnPath,
} from './route-guard';

describe('Owner route policy', () => {
  it('classifies protected Owner paths without treating public paths as protected', () => {
    expect(isProtectedOwnerPath('/devices/1')).toBe(true);
    expect(isProtectedOwnerPath('/dashboard')).toBe(true);
    expect(isProtectedOwnerPath('/login')).toBe(false);
  });

  it('accepts only internal return paths and rejects open redirects', () => {
    expect(safeOwnerReturnPath('/devices/1')).toBe('/devices/1');
    expect(safeOwnerReturnPath('/devices/1?tab=activity')).toBe('/devices/1?tab=activity');
    expect(safeOwnerReturnPath('https://example.com')).toBeNull();
    expect(safeOwnerReturnPath('//example.com/devices/1')).toBeNull();
    expect(safeOwnerReturnPath('/login')).toBeNull();
  });

  it('stores only a safe internal authenticated route for direct login recovery', () => {
    sessionStorage.clear();
    rememberLastOwnerRoute('/devices/1', '?tab=activity', '#status');
    expect(sessionStorage.getItem(OWNER_LAST_AUTH_ROUTE_STORAGE_KEY)).toBe('/devices/1?tab=activity#status');
    expect(readLastOwnerRoute()).toBe('/devices/1?tab=activity#status');

    rememberLastOwnerRoute('/login');
    expect(readLastOwnerRoute()).toBe('/devices/1?tab=activity#status');
    sessionStorage.clear();
    expect(readLastOwnerRoute()).toBe('/devices/1?tab=activity#status');
    document.cookie = `${OWNER_LAST_AUTH_ROUTE_COOKIE}=; Max-Age=0; Path=/`;
    sessionStorage.clear();
  });
});
