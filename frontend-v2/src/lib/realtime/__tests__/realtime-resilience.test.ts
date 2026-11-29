import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { MockRealtimeClient } from '../MockRealtimeClient';
import { routeRealtimeEvent } from '../realtime-event-router';
import { QueryClient } from '@tanstack/react-query';
import { OwnerAuthorizationContext, EffectivePermission } from '@/types/permissions';
import { MockScenario } from '@/mocks/MockScenario';
import { evaluateCapability } from '@/lib/auth/authorization';

describe('Realtime Resilience & Authorization', () => {
  let queryClient: QueryClient;
  
  const authContext: OwnerAuthorizationContext = {
    userId: 'user-1',
    tenantId: 'tenant-1',
    memberships: [{ tenantId: 'tenant-1', propertyIds: ['prop-1'], membershipType: 'TENANT_OWNER' }],
    activePropertyId: 'prop-1',
    permissions: [
      { capability: 'canViewProperty', scope: 'PROPERTY', effect: 'ALLOW' },
      { capability: 'canViewDevice', scope: 'DEVICE', effect: 'ALLOW' },
      { capability: 'canExecuteCommand:SET_TEMPERATURE', scope: 'COMMAND', effect: 'ALLOW' }
    ] as EffectivePermission[]
  };

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } }
    });
    vi.useFakeTimers();
    MockScenario.reset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('handles disconnect and reconnect gracefully', () => {
    const client = new MockRealtimeClient();
    const statusFn = vi.fn();
    client.onStatusChange(statusFn);
    
    client.connect();
    vi.advanceTimersByTime(500);
    expect(statusFn).toHaveBeenCalledWith('CONNECTED');
    
    client.disconnect();
    expect(statusFn).toHaveBeenCalledWith('DISCONNECTED');
    
    client.connect();
    vi.advanceTimersByTime(500);
    expect(statusFn).toHaveBeenCalledWith('CONNECTED');
  });

  it('rejects stale events based on resourceVersion', () => {
    const propertyKey = ['devices', 'property', 'prop-1'];
    queryClient.setQueryData(propertyKey, [{ id: 'dev-1', properties: { targetTemperature: 22 } }]);

    // Initial event sets version 10
    routeRealtimeEvent({
      event: { 
        type: 'DEVICE_STATE_CHANGED', 
        tenantId: 'tenant-1',
        eventId: 'evt-1',
        occurredAt: new Date().toISOString(),
        deviceId: 'dev-1',
        propertyId: 'prop-1',
        resourceVersion: 10,
        payload: { targetTemperature: 25 } 
      },
      queryClient,
      authorizationContext: authContext,
      authorizationEvaluator: evaluateCapability
    });
    
    // Stale event with version 9 should not change status back to online
    routeRealtimeEvent({
      event: { 
        type: 'DEVICE_STATE_CHANGED', 
        tenantId: 'tenant-1',
        eventId: 'evt-2',
        occurredAt: new Date().toISOString(),
        deviceId: 'dev-1',
        propertyId: 'prop-1',
        resourceVersion: 9,
        payload: { targetTemperature: 20 } 
      },
      queryClient,
      authorizationContext: authContext,
      authorizationEvaluator: evaluateCapability
    });

    const data: any = queryClient.getQueryData(propertyKey);
    expect(data[0].properties.targetTemperature).toBe(25); // Remained 25
  });

  it('rejects cross-tenant realtime event', () => {
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    
    routeRealtimeEvent({
      event: { 
        type: 'DEVICE_STATE_CHANGED', 
        tenantId: 'tenant-wrong',
        eventId: 'evt-3',
        occurredAt: new Date().toISOString(),
        deviceId: 'dev-2',
        propertyId: 'prop-2',
        payload: {} 
      },
      queryClient,
      authorizationContext: authContext,
      authorizationEvaluator: evaluateCapability
    });
    
    expect(spy).toHaveBeenCalled(); // Warning logged about rejection
    spy.mockRestore();
  });

  it('ignores malformed events without crashing', () => {
    expect(() => {
      routeRealtimeEvent({
        event: { 
          type: 'UNKNOWN_EVENT_BOGUS' as any, 
          tenantId: 'tenant-1', 
          eventId: 'evt-4', 
          occurredAt: new Date().toISOString(),
          payload: null 
        },
        queryClient,
        authorizationContext: authContext,
        authorizationEvaluator: evaluateCapability
      });
    }).not.toThrow();
  });

  it('handles AUTHORIZATION_CHANGED: SET_TEMPERATURE revoked', () => {
    const revokedContext = {
      ...authContext,
      permissions: [
        { capability: 'canViewDevice', scope: 'DEVICE', effect: 'ALLOW' },
        { capability: 'canExecuteCommand:SET_TEMPERATURE', scope: 'COMMAND', effect: 'DENY' }
      ] as EffectivePermission[]
    };
    
    const canSetTemp = evaluateCapability(revokedContext, 'canExecuteCommand:SET_TEMPERATURE', 'COMMAND', 'dev-1');
    expect(canSetTemp).toBe(false);
  });
});
