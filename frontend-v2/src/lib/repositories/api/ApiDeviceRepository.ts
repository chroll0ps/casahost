import { extractApiArray, extractApiData, apiFetch } from '@/lib/api/client';
import { Device } from '@/types/domain';
import { IDeviceRepository } from '../interfaces';

type OwnerDeviceDto = {
  id: number | string;
  deviceKey?: string | null;
  displayName: string;
  deviceType?: string | null;
  propertyId: number | string;
  propertyName?: string | null;
  roomId?: number | string | null;
  roomName?: string | null;
  configurationStatus?: string | null;
  operationalState?: string | null;
  technicalCapabilities?: string[] | null;
  canView?: boolean | null;
  canControl?: boolean | null;
  allowedCommands?: string[] | null;
  statePayload?: string | null;
  latestTelemetry?: string | Record<string, unknown> | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parsePropertyPayload(value: unknown): Record<string, unknown> {
  let parsed: unknown = value;

  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed) as unknown;
    } catch {
      return {};
    }
  }

  if (!isRecord(parsed)) return {};
  if (isRecord(parsed.state)) return parsed.state;
  if (isRecord(parsed.telemetry)) return parsed.telemetry;
  return parsed;
}

function normalizeDeviceType(rawType: string | null | undefined): Device['type'] {
  const value = (rawType ?? '').toLowerCase();
  if (value.includes('lock')) return 'smart_lock';
  if (value.includes('air') || value.includes('hvac') || value.includes('ac')) return 'hvac';
  if (value.includes('light')) return 'lighting';
  if (value.includes('curtain')) return 'curtain';
  if (value.includes('gateway') || value.includes('box')) return 'gateway';
  return 'sensor';
}

function normalizeStatus(rawStatus: string | null | undefined): Device['status'] {
  const value = (rawStatus ?? '').toUpperCase();
  if (value === 'READY' || value === 'ONLINE' || value === 'ACTIVE' || value === 'CONFIGURED') return 'online';
  if (value === 'ERROR' || value === 'FAILED') return 'error';
  return 'offline';
}

function toDevice(dto: OwnerDeviceDto): Device {
  const capabilities = [...new Set([...(dto.technicalCapabilities ?? []), ...(dto.allowedCommands ?? [])])];
  const properties: Record<string, unknown> = {
    ...parsePropertyPayload(dto.statePayload),
    ...parsePropertyPayload(dto.latestTelemetry),
  };

  return {
    id: String(dto.id),
    ...(dto.deviceKey ? { deviceKey: dto.deviceKey } : {}),
    propertyId: String(dto.propertyId),
    ...(dto.propertyName ? { propertyName: dto.propertyName } : {}),
    roomId: dto.roomId == null ? 'unassigned' : String(dto.roomId),
    ...(dto.roomName ? { roomName: dto.roomName } : {}),
    ...(dto.configurationStatus ? { configurationStatus: dto.configurationStatus } : {}),
    name: dto.displayName,
    type: normalizeDeviceType(dto.deviceType),
    status: normalizeStatus(dto.operationalState),
    properties,
    capabilities,
    permissions: { canView: dto.canView === true, canControl: dto.canControl === true, allowedCommands: dto.allowedCommands ?? [] },
  };
}

export class ApiDeviceRepository implements IDeviceRepository {
  async getDevicesByHouseId(propertyId: string): Promise<Device[]> {
    return extractApiArray<OwnerDeviceDto>(await apiFetch(`/api/owner/properties/${encodeURIComponent(propertyId)}/devices`)).map(toDevice);
  }

  async getDevicesByRoomId(roomId: string): Promise<Device[]> {
    return extractApiArray<OwnerDeviceDto>(await apiFetch(`/api/owner/rooms/${encodeURIComponent(roomId)}/devices`)).map(toDevice);
  }

  async getDeviceById(id: string): Promise<Device> {
    return toDevice(extractApiData<OwnerDeviceDto>(await apiFetch(`/api/owner/devices/${encodeURIComponent(id)}`)));
  }

  async getDevices(): Promise<Device[]> {
    return extractApiArray<OwnerDeviceDto>(await apiFetch('/api/owner/devices')).map(toDevice);
  }

  async executeCommand(deviceId: string, command: string, parameters?: Record<string, unknown>) {
    return apiFetch<{ commandId: number; requestId: string; status: string; device?: Device }>(`/api/owner/devices/${encodeURIComponent(deviceId)}/commands`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ command, parameters: JSON.stringify(parameters ?? {}) }),
    });
  }

  async getCommandStatus(deviceId: string, requestId: string) {
    return apiFetch<{ commandId: number; requestId: string; status: string; failureCode?: string | null }>(
      `/api/owner/devices/${encodeURIComponent(deviceId)}/commands/${encodeURIComponent(requestId)}`,
    );
  }

  async updateDeviceStatus(_id: string, _status: Partial<Device>): Promise<Device> {
    throw new Error('Direct state mutation is not supported. Use the owner command endpoint.');
  }
}
