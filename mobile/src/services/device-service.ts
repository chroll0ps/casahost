/**
 * CASAHOST Owner Mobile — Device API Service
 * 
 * Direct typed client for Spring Boot OwnerDeviceController and OwnerDeviceCommandController.
 * Strict endpoints:
 * - GET /api/owner/devices
 * - GET /api/owner/devices/{deviceId}
 * - GET /api/owner/properties/{propertyId}/devices
 * - GET /api/owner/rooms/{roomId}/devices
 * - POST /api/owner/devices/{deviceId}/commands
 */

import { apiClient } from '../api/client';
import type { DevTrace } from '../performance/dev-trace';
import { startDevTrace } from '../performance/dev-trace';
import { OwnerDeviceDto } from '../types/device';
import { queryClient } from '../state/query-client';
import { recordDeviceCommandActivity } from '../state/activity-cache';

export interface CommandExecutionResponse {
  commandId?: number;
  requestId: string;
  status: 'PENDING' | 'SENT' | 'SUCCESS' | 'FAILED' | 'REJECTED' | 'TIMEOUT' | string;
  error?: string;
  message?: string;
}

export interface CommandStatusResponse {
  commandId: number;
  requestId: string;
  status: string;
  failureCode?: string | null;
  completedAt?: string | null;
}

export class DeviceService {
  async getAllOwnerDevices(): Promise<OwnerDeviceDto[]> {
    return await apiClient.get<OwnerDeviceDto[]>('/api/owner/devices');
  }

  async getOwnerDeviceDetail(deviceId: number, signal?: AbortSignal): Promise<OwnerDeviceDto> {
    const path = `/api/owner/devices/${deviceId}`;
    return signal
      ? apiClient.get<OwnerDeviceDto>(path, { signal })
      : apiClient.get<OwnerDeviceDto>(path);
  }

  async getDevicesForProperty(propertyId: number): Promise<OwnerDeviceDto[]> {
    return await apiClient.get<OwnerDeviceDto[]>(`/api/owner/properties/${propertyId}/devices`);
  }

  async getDevicesForRoom(roomId: number): Promise<OwnerDeviceDto[]> {
    return await apiClient.get<OwnerDeviceDto[]>(`/api/owner/rooms/${roomId}/devices`);
  }

  async executeCommand(
    deviceId: number,
    command: string,
    parameters?: Record<string, unknown>,
    devTrace?: DevTrace,
  ): Promise<CommandExecutionResponse> {
    // Keep the public three-argument command contract used by every control
    // surface. The service owns the transport trace so UI hooks do not need
    // to pass an extra argument (and can dispatch before React work).
    const transportTrace = devTrace ?? startDevTrace(`device-command.http.${command}`);
    transportTrace.mark('T0-tap-callback');
    transportTrace.mark('T1-useDeviceCommand-entered');
    try {
      const commandUrl = `/api/owner/devices/${deviceId}/commands`;
      const commandBody = {
        command,
        parameters: parameters ? JSON.stringify(parameters) : '{}',
      };
      transportTrace.mark('T2-payload-ready');
      transportTrace.mark('T3-api-client-entered');
      // Preserve the long-standing two-argument ApiClient contract for
      // callers/tests. The timestamp is marked immediately before invoking
      // the native request; an optional parent trace is still supported for
      // advanced callers that need a single correlated log line.
      transportTrace.mark('T4-http-invoked');
      const result = devTrace
        ? await apiClient.post<CommandExecutionResponse>(commandUrl, commandBody, { devTrace: transportTrace })
        : await apiClient.post<CommandExecutionResponse>(commandUrl, commandBody);
      transportTrace.mark('T5-mobile-http-response');
      transportTrace.finish('success');
      // Activity is session-only secondary UI state. Defer its cache work so
      // it cannot hold up the command hook's terminal-event reconciliation.
      setTimeout(() => {
        recordDeviceCommandActivity(queryClient, deviceId, result.requestId, result.status, command, parameters);
      }, 0);
      return result;
    } catch (error) {
      transportTrace.finish('failure');
      throw error;
    }
  }

  async getCommandStatus(
    deviceId: number,
    requestId: string,
    signal?: AbortSignal,
  ): Promise<CommandStatusResponse> {
    const path = `/api/owner/devices/${deviceId}/commands/${encodeURIComponent(requestId)}`;
    return signal
      ? apiClient.get<CommandStatusResponse>(path, { signal })
      : apiClient.get<CommandStatusResponse>(path);
  }
}

export const deviceService = new DeviceService();
