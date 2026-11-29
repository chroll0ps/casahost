import type {
  CreateDirectoryUserInput,
  UserDirectoryAccountStatus,
  UserDirectoryFilters,
  UserDirectoryRepository,
  UserDirectorySnapshot,
  ClientAccountOption,
} from '../repositories/interfaces';

export class UserDirectoryService {
  constructor(private readonly repository: UserDirectoryRepository) {}

  public getSnapshot = async (filters?: UserDirectoryFilters): Promise<UserDirectorySnapshot> => {
    return this.repository.getSnapshot(filters);
  };

  public createUser = async (input: CreateDirectoryUserInput): Promise<UserDirectorySnapshot> => {
    return this.repository.createUser(input);
  };

  public listClientAccounts = async (): Promise<readonly ClientAccountOption[]> => this.repository.listClientAccounts();

  public updateUserStatus = async (
    userId: string,
    status: UserDirectoryAccountStatus,
  ): Promise<UserDirectorySnapshot> => {
    return this.repository.updateUserStatus(userId, status);
  };

  public deleteUser = async (userId: string): Promise<UserDirectorySnapshot> => {
    return this.repository.deleteUser(userId);
  };
}
