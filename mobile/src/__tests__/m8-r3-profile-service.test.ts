import { apiClient } from '../api/client';
import { ownerProfileService } from '../profile/profile-service';

jest.mock('../api/client', () => {
  const actual = jest.requireActual('../api/client');
  return {
    ...actual,
    apiClient: {
      get: jest.fn(),
      post: jest.fn(),
      put: jest.fn(),
      patch: jest.fn(),
      delete: jest.fn(),
    },
  };
});

describe('M8-R3 canonical Owner profile data contract', () => {
  const mockGet = apiClient.get as jest.Mock;
  const mockPatch = apiClient.patch as jest.Mock;

  beforeEach(() => jest.clearAllMocks());

  it('reads the principal-scoped profile endpoint without a user id', async () => {
    const profile = {
      id: 41,
      firstName: 'Owner',
      lastName: 'A',
      displayName: 'Owner A',
      email: 'owner@example.test',
      role: 'OWNER',
    };
    mockGet.mockResolvedValueOnce(profile);

    await expect(ownerProfileService.getOwnerProfile()).resolves.toEqual(profile);
    expect(mockGet).toHaveBeenCalledWith('/api/owner/profile');
  });

  it('sends only the explicit safe self-service fields for updates', async () => {
    const profile = {
      id: 41,
      firstName: 'Updated',
      lastName: 'Owner',
      displayName: 'Updated Owner',
      email: 'owner@example.test',
      role: 'OWNER',
    };
    mockPatch.mockResolvedValueOnce(profile);

    await expect(ownerProfileService.updateOwnerProfile({
      firstName: 'Updated',
      lastName: 'Owner',
      phone: '+1 555 0100',
      language: 'en',
    })).resolves.toEqual(profile);
    expect(mockPatch).toHaveBeenCalledWith('/api/owner/profile', {
      firstName: 'Updated',
      lastName: 'Owner',
      phone: '+1 555 0100',
      language: 'en',
    });
  });
});
