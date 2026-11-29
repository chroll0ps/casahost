/**
 * CASAHOST Owner Mobile — Centralized Error Normalization
 * 
 * Transforms raw Axios, network, or Spring Boot HTTP responses into normalized AppError
 * objects suitable for presentation and safe telemetry without leaking backend internals.
 */

import { AxiosError, isAxiosError } from 'axios';
import { ApiErrorCode, AppError } from './types';

export class NormalizedApiError extends Error implements AppError {
  code: ApiErrorCode;
  statusCode?: number;
  correlationId?: string;
  details?: Record<string, unknown>;

  constructor(error: AppError) {
    super(error.message);
    this.name = 'NormalizedApiError';
    this.code = error.code;
    this.statusCode = error.statusCode;
    this.correlationId = error.correlationId;
    this.details = error.details;
  }
}

export function normalizeError(error: unknown): NormalizedApiError {
  if (error instanceof NormalizedApiError) {
    return error;
  }

  if (isAxiosError(error)) {
    const axiosError = error as AxiosError<any>;
    const status = axiosError.response?.status;
    const responseData = axiosError.response?.data;
    const requestUrl = axiosError.config?.url ?? '';
    const correlationId =
      (axiosError.response?.headers?.['x-correlation-id'] as string) ||
      (responseData?.correlationId as string);

    // Timeout failure
    if (axiosError.code === 'ECONNABORTED' || axiosError.message?.includes('timeout')) {
      return new NormalizedApiError({
        code: 'TIMEOUT',
        message: 'The request took too long to complete. Please check your connection and try again.',
        statusCode: 408,
      });
    }

    // Network disconnection / unreachable host
    if (!axiosError.response || axiosError.code === 'ERR_NETWORK') {
      return new NormalizedApiError({
        code: 'NETWORK_ERROR',
        message: 'Unable to reach CASAHOST servers. Please check your internet connection.',
      });
    }

    // HTTP Status mapping
    switch (status) {
      case 401:
        return new NormalizedApiError({
          code: 'UNAUTHENTICATED',
          message: requestUrl.includes('/api/auth/owner/login')
            ? 'Invalid email or PIN. Please try again.'
            : 'Your session has expired. Please sign in again.',
          statusCode: 401,
          correlationId,
        });

      case 403:
        return new NormalizedApiError({
          code: 'FORBIDDEN',
          message: 'You do not have permission to perform this action.',
          statusCode: 403,
          correlationId,
        });

      case 404:
        return new NormalizedApiError({
          code: 'NOT_FOUND',
          message: 'The requested luxury property or device was not found.',
          statusCode: 404,
          correlationId,
        });

      case 409:
        return new NormalizedApiError({
          code: 'CONFLICT',
          message: responseData?.message ?? 'A conflict occurred while processing the request.',
          statusCode: 409,
          correlationId,
        });

      case 422:
        return new NormalizedApiError({
          code: 'VALIDATION_ERROR',
          message: responseData?.message ?? 'The submitted parameters are invalid for this hardware device.',
          statusCode: 422,
          correlationId,
          details: responseData?.errors ?? responseData,
        });

      case 429:
        return new NormalizedApiError({
          code: 'RATE_LIMITED',
          message: 'Too many requests. Please wait a moment before trying again.',
          statusCode: 429,
          correlationId,
        });

      default:
        if (status && status >= 500) {
          return new NormalizedApiError({
            code: 'SERVER_ERROR',
            message: 'CASAHOST service is currently unavailable. Our engineers have been alerted.',
            statusCode: status,
            correlationId,
          });
        }
    }
  }

  // Generic fallback
  return new NormalizedApiError({
    code: 'UNKNOWN_ERROR',
    message: error instanceof Error ? error.message : 'An unexpected error occurred.',
  });
}
