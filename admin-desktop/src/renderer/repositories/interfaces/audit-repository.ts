import type { AuditEvent, HouseId, UserId } from '../../types/domain';
import type { PageResult, PageRequest } from './common';

export type AuditListRequest = PageRequest & {
  readonly userId?: UserId;
  readonly houseId?: HouseId;
};

export interface AuditRepository {
  list(request: AuditListRequest): Promise<PageResult<AuditEvent>>;
}

