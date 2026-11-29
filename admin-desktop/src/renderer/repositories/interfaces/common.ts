export type PageRequest = {
  readonly page: number;
  readonly pageSize: number;
};

export type PageResult<TItem> = {
  readonly items: readonly TItem[];
  readonly page: number;
  readonly pageSize: number;
  readonly totalItems: number;
  readonly totalPages: number;
};

export type SearchRequest = PageRequest & {
  readonly search?: string;
};

export type RepositoryErrorCode =
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'VALIDATION'
  | 'UNAUTHORIZED'
  | 'UNAVAILABLE'
  | 'NOT_CONFIGURED';

export class RepositoryError extends Error {
  constructor(
    readonly code: RepositoryErrorCode,
    message: string,
    override readonly cause?: unknown,
    readonly status?: number,
    readonly domainCode?: string,
  ) {
    super(message);
    this.name = 'RepositoryError';
  }
}

export function paginate<TItem>(items: readonly TItem[], request: PageRequest): PageResult<TItem> {
  const page = Math.max(1, request.page);
  const pageSize = Math.max(1, request.pageSize);
  const start = (page - 1) * pageSize;
  return {
    items: items.slice(start, start + pageSize),
    page,
    pageSize,
    totalItems: items.length,
    totalPages: Math.ceil(items.length / pageSize),
  };
}
