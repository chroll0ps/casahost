import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { NavigationContainer } from '@react-navigation/native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ProfileScreen, roleLabel } from '../screens/profile/ProfileScreen';
import { SecuritySessionsScreen } from '../screens/profile/SecuritySessionsScreen';
import { ownerProfileService } from '../profile/profile-service';
import { securitySessionService } from '../services/security-session-service';
import { OwnerProfile } from '../profile/types';
import { OwnerSecuritySession } from '../types/security-session';

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  const ReactNative = jest.requireActual<typeof React>('react');
  return {
    ...actual,
    useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn() }),
    useFocusEffect: (callback: () => void) => ReactNative.useEffect(callback, []),
  };
});

jest.mock('../profile/profile-service', () => ({
  ownerProfileService: { getOwnerProfile: jest.fn(), updateOwnerProfile: jest.fn() },
}));

jest.mock('../services/security-session-service', () => ({
  securitySessionService: { listSessions: jest.fn(), getSession: jest.fn(), revokeSession: jest.fn(), revokeOtherSessions: jest.fn() },
}));

const profile: OwnerProfile = {
  id: 14,
  firstName: 'Nadia',
  lastName: 'El Amrani',
  displayName: 'Nadia El Amrani',
  email: 'nadia@example.com',
  phone: null,
  address: null,
  photoUrl: null,
  role: 'VIP_OWNER',
  language: 'fr',
  theme: 'light',
  notificationsEnabled: true,
  createdAt: '2026-08-01T10:00:00Z',
  updatedAt: '2026-08-01T10:00:00Z',
};

const sessions: OwnerSecuritySession[] = [
  { id: 41, clientType: 'MOBILE', platform: 'IOS', status: 'ACTIVE', trustedDeviceId: 9, currentSession: true, createdAt: '2026-08-01T10:00:00Z', lastSeenAt: '2026-08-07T10:00:00Z' },
  { id: 42, clientType: 'WEB', platform: 'WINDOWS', status: 'ACTIVE', trustedDeviceId: null, currentSession: false, createdAt: '2026-08-02T10:00:00Z', lastSeenAt: '2026-08-06T10:00:00Z' },
];

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
const wrapper = (children: React.ReactNode, queryClient = client()) => <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }}><QueryClientProvider client={queryClient}><NavigationContainer>{children}</NavigationContainer></QueryClientProvider></SafeAreaProvider>;

describe('M8-R4 Owner Profile and Security Sessions UI', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (ownerProfileService.getOwnerProfile as jest.Mock).mockResolvedValue(profile);
    (ownerProfileService.updateOwnerProfile as jest.Mock).mockResolvedValue({ ...profile, language: 'en' });
    (securitySessionService.listSessions as jest.Mock).mockResolvedValue(sessions);
    (securitySessionService.revokeSession as jest.Mock).mockResolvedValue(undefined);
    (securitySessionService.revokeOtherSessions as jest.Mock).mockResolvedValue({ revokedCount: 1 });
  });

  it('loads real profile data and humanizes the VIP owner role', async () => {
    await render(wrapper(<ProfileScreen />));
    await waitFor(() => expect(screen.getByTestId('profile-summary')).toBeTruthy());
    expect(screen.getByText('Nadia El Amrani')).toBeTruthy();
    expect(screen.getByText('VIP Owner')).toBeTruthy();
    expect(screen.queryByText('Not added')).toBeFalsy();
    expect(screen.queryByText('passwordHash')).toBeNull();
  });

  it('humanizes the standard Owner role without inventing role variants', () => {
    expect(roleLabel('OWNER')).toBe('Owner');
  });

  it('shows loading and error states without fabricating profile values', async () => {
    let resolve: (value: OwnerProfile) => void = () => undefined;
    (ownerProfileService.getOwnerProfile as jest.Mock).mockImplementation(() => new Promise<OwnerProfile>((r) => { resolve = r; }));
    await render(wrapper(<ProfileScreen />));
    expect(screen.getByTestId('profile-loading')).toBeTruthy();
    resolve(profile);
    await waitFor(() => expect(screen.getByTestId('profile-summary')).toBeTruthy());

    (ownerProfileService.getOwnerProfile as jest.Mock).mockRejectedValueOnce(new Error('network'));
    await render(wrapper(<ProfileScreen />));
    await waitFor(() => expect(screen.getByText('Your profile couldn’t be loaded.')).toBeTruthy());
  });

  it('edits only safe fields and adopts the authoritative response', async () => {
    render(wrapper(<ProfileScreen />));
    await waitFor(() => expect(screen.getByTestId('profile-summary')).toBeTruthy());
    fireEvent.press(screen.getByTestId('profile-personal-information'));
    await waitFor(() => expect(screen.getByTestId('profile-save')).toBeTruthy());
    fireEvent.press(screen.getByTestId('profile-save'));
    await waitFor(() => expect(ownerProfileService.updateOwnerProfile).toHaveBeenCalledWith({ firstName: 'Nadia', lastName: 'El Amrani', phone: '', language: 'fr' }));
    expect(screen.getByText('Profile updated')).toBeTruthy();
  });

  it('keeps the profile error state when an update fails', async () => {
    (ownerProfileService.updateOwnerProfile as jest.Mock).mockRejectedValueOnce(new Error('offline'));
    render(wrapper(<ProfileScreen />));
    await waitFor(() => expect(screen.getByTestId('profile-summary')).toBeTruthy());
    fireEvent.press(screen.getByTestId('profile-personal-information'));
    await waitFor(() => expect(screen.getByTestId('profile-save')).toBeTruthy());
    fireEvent.press(screen.getByTestId('profile-save'));
    await waitFor(() => expect(screen.getByText(/Couldn’t update your profile/)).toBeTruthy());
    expect(screen.getByTestId('profile-summary')).toBeTruthy();
  });

  it('renders sessions from the server and uses currentSession for This device', async () => {
    const navigation = { goBack: jest.fn(), navigate: jest.fn() } as never;
    await render(wrapper(<SecuritySessionsScreen navigation={navigation} route={{ key: 'security', name: 'SecuritySessions' }} />));
    await waitFor(() => expect(screen.getByTestId('sessions-list')).toBeTruthy());
    expect(screen.getByText('iPhone')).toBeTruthy();
    expect(screen.getByText('Web on Windows')).toBeTruthy();
    expect(screen.getAllByText('This device').length).toBeGreaterThan(0);
    expect(screen.queryByText('42')).toBeNull();
    expect(screen.queryByText('192.168.1.1')).toBeNull();
  });

  it('does not expose unsupported security controls or placeholder flows', async () => {
    const navigation = { goBack: jest.fn(), navigate: jest.fn() } as never;
    await render(wrapper(<SecuritySessionsScreen navigation={navigation} route={{ key: 'security', name: 'SecuritySessions' }} />));
    await waitFor(() => expect(screen.getByTestId('sessions-list')).toBeTruthy());
    expect(screen.queryByText('Change Password')).toBeNull();
    expect(screen.queryByText('Two-Factor Authentication')).toBeNull();
    expect(screen.queryByText('Trusted Devices')).toBeNull();
    expect(screen.queryByText(/coming soon/i)).toBeNull();
    expect(screen.getByText('Trusted')).toBeTruthy();
  });

  it('confirms and revokes one other session', async () => {
    const navigation = { goBack: jest.fn(), navigate: jest.fn() } as never;
    await render(wrapper(<SecuritySessionsScreen navigation={navigation} route={{ key: 'security', name: 'SecuritySessions' }} />));
    await waitFor(() => expect(screen.getByTestId('sessions-list')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('revoke-session'));
    await fireEvent.press(screen.getByText('Sign out device'));
    await waitFor(() => expect(securitySessionService.revokeSession).toHaveBeenCalledWith(42));
  });

  it('confirms revoke-others while preserving current-session semantics', async () => {
    const navigation = { goBack: jest.fn(), navigate: jest.fn() } as never;
    await render(wrapper(<SecuritySessionsScreen navigation={navigation} route={{ key: 'security', name: 'SecuritySessions' }} />));
    await waitFor(() => expect(screen.getByTestId('sessions-list')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('revoke-other-sessions'));
    await fireEvent.press(screen.getByText('Sign out others'));
    await waitFor(() => expect(securitySessionService.revokeOtherSessions).toHaveBeenCalledTimes(1));
    expect(screen.getByText('This device stays signed in')).toBeTruthy();
  });

  it('keeps a session visible when revocation fails', async () => {
    (securitySessionService.revokeSession as jest.Mock).mockRejectedValueOnce(new Error('offline'));
    const navigation = { goBack: jest.fn(), navigate: jest.fn() } as never;
    render(wrapper(<SecuritySessionsScreen navigation={navigation} route={{ key: 'security', name: 'SecuritySessions' }} />));
    await waitFor(() => expect(screen.getByTestId('sessions-list')).toBeTruthy());
    fireEvent.press(screen.getByTestId('revoke-session'));
    await waitFor(() => expect(screen.getByText('Sign out device')).toBeTruthy());
    fireEvent.press(screen.getByText('Sign out device'));
    await waitFor(() => expect(screen.getByText('Couldn’t sign out that device')).toBeTruthy());
    expect(screen.getByText('Web on Windows')).toBeTruthy();
  });
});
