import { IDeviceRepository } from "@/lib/repositories/interfaces";
import { Device } from "@/types/domain";
import { MockScenario } from "../MockScenario";

const MOCK_DEVICES: Device[] = [
  {
    id: "dev-1",
    propertyId: "house-1",
    roomId: "room-1",
    type: "lighting",
    name: "Living Room Light",
    status: "online",
    properties: { power: false, brightness: 100, brightnessRange: { min: 0, max: 100, step: 5 } },
    capabilities: ['TURN_ON', 'TURN_OFF', 'SET_BRIGHTNESS'],
    permissions: { canView: true, canControl: true, allowedCommands: ['TURN_ON', 'TURN_OFF', 'SET_BRIGHTNESS'] },
  },
  {
    id: "dev-2",
    propertyId: "house-1",
    roomId: "room-1",
    type: "hvac",
    name: "Living Room AC",
    status: "online",
    properties: { power: true, mode: "COOL", temperature: 22, targetTemperature: 21, targetTemperatureRange: { min: 16, max: 30, step: 1 }, modeOptions: ['COOL', 'HEAT', 'AUTO'], fanSpeed: "AUTO", fanOptions: ['AUTO', 'LOW', 'HIGH'] },
    capabilities: ['TURN_ON', 'TURN_OFF', 'SET_TEMPERATURE', 'SET_MODE', 'SET_FAN_SPEED'],
    permissions: { canView: true, canControl: true, allowedCommands: ['TURN_ON', 'TURN_OFF', 'SET_TEMPERATURE', 'SET_MODE', 'SET_FAN_SPEED'] },
  },
  {
    id: "dev-3",
    propertyId: "house-1",
    roomId: "room-2",
    type: "smart_lock",
    name: "Front Door Lock",
    status: "online",
    properties: { locked: true },
    capabilities: ['LOCK', 'UNLOCK'],
    permissions: { canView: true, canControl: true, allowedCommands: ['LOCK', 'UNLOCK'] },
  }
];

export class MockDeviceRepository implements IDeviceRepository {
  async getDevicesByHouseId(houseId: string): Promise<Device[]> {
    await MockScenario.applyNetworkConditions();
    return MOCK_DEVICES.filter(d => d.propertyId === houseId);
  }

  async getDevicesByRoomId(roomId: string): Promise<Device[]> {
    await MockScenario.applyNetworkConditions();
    return MOCK_DEVICES.filter(d => d.roomId === roomId);
  }

  async getDeviceById(id: string): Promise<Device> {
    await MockScenario.applyNetworkConditions();
    const device = MOCK_DEVICES.find(d => d.id === id);
    if (!device) throw new Error("Device not found");
    return device;
  }

  async updateDeviceStatus(id: string, status: Partial<Device>): Promise<Device> {
    await MockScenario.applyNetworkConditions();
    const scenario = MockScenario.get();
    if (scenario.commandOutcome !== "SUCCESS") {
      if (scenario.commandOutcome === "TIMEOUT") {
        throw new Error("Command Timed Out");
      }
      if (scenario.commandOutcome === "REJECTED") {
        throw new Error("Command Rejected");
      }
      const error: any = new Error(`Command failed with ${scenario.commandOutcome}`);
      error.status = parseInt(scenario.commandOutcome, 10);
      throw error;
    }

    const idx = MOCK_DEVICES.findIndex(d => d.id === id);
    if (idx === -1) throw new Error("Device not found");
    MOCK_DEVICES[idx] = { ...MOCK_DEVICES[idx], ...status, properties: { ...MOCK_DEVICES[idx].properties, ...(status.properties as any) } };
    return MOCK_DEVICES[idx];
  }

  async executeCommand(id: string, command: string, parameters?: Record<string, unknown>): Promise<{ commandId: number; requestId: string; status: string; device: Device }> {
    const status = command === 'TURN_ON' ? { properties: { power: true } } : command === 'TURN_OFF' ? { properties: { power: false } } : { properties: parameters ?? {} };
    return { commandId: 0, requestId: `mock-${id}-${command}`, status: 'SUCCESS', device: await this.updateDeviceStatus(id, status) };
  }

  async getCommandStatus(_deviceId: string, requestId: string): Promise<{ commandId: number; requestId: string; status: string }> {
    return { commandId: 0, requestId, status: 'SUCCESS' };
  }
}
