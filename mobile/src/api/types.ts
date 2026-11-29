/**
 * CASAHOST Owner Mobile — API & Network Types
 */

export type ApiErrorCode =
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'VALIDATION_ERROR'
  | 'RATE_LIMITED'
  | 'SERVER_ERROR'
  | 'NETWORK_ERROR'
  | 'TIMEOUT'
  | 'UNKNOWN_ERROR';

export interface AppError {
  code: ApiErrorCode;
  message: string;
  statusCode?: number;
  correlationId?: string;
  details?: Record<string, unknown>;
}

export interface ApiResponseEnvelope<T> {
  data: T;
  message?: string;
  status?: string;
  timestamp?: string;
}

