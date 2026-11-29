import type {
  DeviceCatalogItem,
  DeviceCatalogItemId,
  DeviceInstance,
  DeviceInstanceId,
  DeviceInventoryItem,
  DeviceInventoryItemId,
  DeviceModel,
  DeviceModelId,
  HouseId,
  InventoryStatus,
  PropertyDeviceAssignment,
  RoomDeviceAssignment,
  RoomId,
} from '../../types/domain';
import type { PageResult, SearchRequest } from './common';

export type DeviceCatalogRecord = {
  readonly catalogItem: DeviceCatalogItem;
  readonly model: DeviceModel;
};

export type DeviceCatalogListRequest = SearchRequest & {
  readonly supported?: boolean;
};

export interface DeviceCatalogRepository {
  list(request: DeviceCatalogListRequest): Promise<PageResult<DeviceCatalogRecord>>;
  getById(catalogItemId: DeviceCatalogItemId): Promise<DeviceCatalogRecord>;
  getModel(modelId: DeviceModelId): Promise<DeviceModel>;
}

export type DeviceInventoryListRequest = SearchRequest & {
  readonly status?: InventoryStatus;
  readonly deviceModelId?: DeviceModelId;
};

export type CreateInventoryItemInput = Omit<
  DeviceInventoryItem,
  'id' | 'createdAt' | 'updatedAt'
>;

export interface DeviceInventoryRepository {
  list(request: DeviceInventoryListRequest): Promise<PageResult<DeviceInventoryItem>>;
  getById(inventoryItemId: DeviceInventoryItemId): Promise<DeviceInventoryItem>;
  create(input: CreateInventoryItemInput): Promise<DeviceInventoryItem>;
}

export type InstalledDeviceRecord = {
  readonly instance: DeviceInstance;
  readonly propertyAssignment: PropertyDeviceAssignment;
  readonly roomAssignment?: RoomDeviceAssignment;
};

export interface DeviceInstanceRepository {
  listInstalledByHouse(houseId: HouseId): Promise<readonly InstalledDeviceRecord[]>;
  getById(deviceInstanceId: DeviceInstanceId): Promise<InstalledDeviceRecord>;
  assignToRoom(deviceInstanceId: DeviceInstanceId, roomId: RoomId): Promise<RoomDeviceAssignment>;
}

