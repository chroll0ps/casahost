import { describe, expect, it } from 'vitest';
import { classifyAssistantError } from './client';

describe('Assistant API error classification', () => {
  it('maps provider throttling and circuit-open responses to a safe temporary state', () => {
    expect(classifyAssistantError(429, 'LLM_RATE_LIMITED')).toBe('ASSISTANT_TEMPORARILY_UNAVAILABLE');
    expect(classifyAssistantError(503, 'CIRCUIT_OPEN')).toBe('ASSISTANT_TEMPORARILY_UNAVAILABLE');
  });

  it('keeps structured-output failures fail-closed and owner-safe', () => {
    expect(classifyAssistantError(502, 'LLM_INVALID_RESPONSE')).toBe('ASSISTANT_INVALID_RESPONSE');
    expect(classifyAssistantError(422, 'VALIDATION_ERROR')).toBe('ASSISTANT_VALIDATION_ERROR');
  });

  it('preserves authentication, context, and unexpected-error distinctions', () => {
    expect(classifyAssistantError(401, 'UNAUTHORIZED')).toBe('ASSISTANT_AUTH_REQUIRED');
    expect(classifyAssistantError(401, 'ASSISTANT_CONTEXT_EXPIRED')).toBe('ASSISTANT_CONTEXT_EXPIRED');
    expect(classifyAssistantError(403, 'FORBIDDEN')).toBe('ASSISTANT_FORBIDDEN');
    expect(classifyAssistantError(500, 'INTERNAL_SERVER_ERROR')).toBe('ASSISTANT_INTERNAL_ERROR');
  });
});
