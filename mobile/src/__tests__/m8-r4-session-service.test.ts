import { apiClient } from '../api/client';
import { securitySessionService } from '../services/security-session-service';

jest.mock('../api/client', () => ({
  apiClient: {
    get: jest.fn(),
    delete: jest.fn(),
    post: jest.fn(),
  },
}));

const mockGet = apiClient.get as jest.Mock;
const mockDelete = apiClient.delete as jest.Mock;
const mockPost = apiClient.post as jest.Mock;

describe('M8-R4 canonical security-session service', () => {
  beforeEach(() => jest.clearAllMocks());

  it('lists server-owned sessions without a caller user id', async () => {
    mockGet.mockResolvedValueOnce([]);
    await securitySessionService.listSessions();
    expect(mockGet).toHaveBeenCalledWith('/api/owner/security/sessions');
  });

  it('uses the canonical revoke and revoke-others routes', async () => {
    mockDelete.mockResolvedValueOnce(undefined);
    mockPost.mockResolvedValueOnce({ revokedCount: 2 });
    await securitySessionService.revokeSession(42);
    await securitySessionService.revokeOtherSessions();
    expect(mockDelete).toHaveBeenCalledWith('/api/owner/security/sessions/42');
    expect(mockPost).toHaveBeenCalledWith('/api/owner/security/sessions/revoke-others', {});
  });
});
