import type { AccountStatus, User, UserId } from '../../types/domain';
import type { PageResult, SearchRequest } from './common';

export type UserListRequest = SearchRequest & {
  readonly status?: AccountStatus;
};

export type CreateUserInput = Pick<User, 'displayName' | 'email'> &
  Partial<Pick<User, 'phone' | 'avatarAssetId'>>;
export type UpdateUserInput = Partial<CreateUserInput> & Pick<Partial<User>, 'status'>;

export interface UserRepository {
  list(request: UserListRequest): Promise<PageResult<User>>;
  getById(userId: UserId): Promise<User>;
  create(input: CreateUserInput): Promise<User>;
  update(userId: UserId, input: UpdateUserInput): Promise<User>;
}

