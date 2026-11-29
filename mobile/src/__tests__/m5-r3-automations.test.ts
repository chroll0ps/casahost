import { apiClient } from '../api/client';
import { automationService } from '../services/automation-service';
import {
  buildAutomationPayload,
  operatorLabels,
  sceneActionSummary,
  supportedOperators,
  triggerFieldsForDevice,
  unpackConditionTree,
} from '../screens/automations/AutomationFormScreen';

jest.mock('../api/client', () => {
  const actual = jest.requireActual('../api/client');
  return { ...actual, apiClient: { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() } };
});

const mockGet = apiClient.get as jest.Mock;
const mockPost = apiClient.post as jest.Mock;
const mockPut = apiClient.put as jest.Mock;
const mockDelete = apiClient.delete as jest.Mock;

const sensorDevice = {
  id: 10,
  deviceKey: 'temp-10',
  displayName: 'Living Room Sensor',
  deviceType: 'TEMPERATURE_SENSOR',
  propertyId: 4,
  configurationStatus: 'CONFIGURED',
  operationalState: 'ONLINE',
  technicalCapabilities: [],
  canView: true,
  canControl: false,
  allowedCommands: ['READ_TEMPERATURE', 'READ_HUMIDITY'],
};

const gasSensorDevice = {
  id: 11,
  deviceKey: 'gas-11',
  displayName: 'Kitchen Air Sensor',
  deviceType: 'GAS_SENSOR',
  propertyId: 4,
  configurationStatus: 'CONFIGURED',
  operationalState: 'ONLINE',
  technicalCapabilities: [],
  canView: true,
  canControl: false,
  allowedCommands: ['READ_GAS'],
};

const lightDevice = {
  id: 20,
  deviceKey: 'light-20',
  displayName: 'Dining Chandelier',
  deviceType: 'LIGHT',
  propertyId: 4,
  configurationStatus: 'CONFIGURED',
  operationalState: 'ONLINE',
  technicalCapabilities: [],
  canView: true,
  canControl: true,
  allowedCommands: ['TURN_ON', 'TURN_OFF', 'SET_BRIGHTNESS'],
};

const curtainDevice = {
  id: 30,
  deviceKey: 'curtain-30',
  displayName: 'Living Room Curtains',
  deviceType: 'CURTAIN',
  propertyId: 4,
  configurationStatus: 'CONFIGURED',
  operationalState: 'ONLINE',
  technicalCapabilities: [],
  canView: true,
  canControl: true,
  allowedCommands: ['OPEN', 'CLOSE', 'SET_POSITION'],
};

const acDevice = {
  id: 40,
  deviceKey: 'ac-40',
  displayName: 'Master Suite AC',
  deviceType: 'AIR_CONDITIONER',
  propertyId: 4,
  configurationStatus: 'CONFIGURED',
  operationalState: 'ONLINE',
  technicalCapabilities: [],
  canView: true,
  canControl: true,
  allowedCommands: ['TURN_ON', 'TURN_OFF', 'SET_TEMPERATURE'],
};

describe('M5-R3 automation authoring contracts & backend truth', () => {
  beforeEach(() => jest.clearAllMocks());

  describe('Device Capability Inspection & Filter Registry', () => {
    it('shows temperature and humidity for TEMPERATURE_SENSOR on TELEMETRY_THRESHOLD', () => {
      const fields = triggerFieldsForDevice(sensorDevice as never, 'TELEMETRY_THRESHOLD');
      expect(fields.map((f) => f.key)).toEqual(['temperature', 'humidity']);
      expect(fields[0]).toEqual({ key: 'temperature', label: 'Temperature', unit: '°C', kind: 'NUMBER' });
      expect(fields[1]).toEqual({ key: 'humidity', label: 'Humidity', unit: '%', kind: 'NUMBER' });
    });

    it('shows air quality for GAS_SENSOR on TELEMETRY_THRESHOLD', () => {
      const fields = triggerFieldsForDevice(gasSensorDevice as never, 'TELEMETRY_THRESHOLD');
      expect(fields).toEqual([
        { key: 'gasLevelPercent', label: 'Air quality', unit: '%', kind: 'NUMBER' },
      ]);
    });

    it('does not invent unsupported state capabilities for sensors on DEVICE_STATE_CHANGED', () => {
      expect(triggerFieldsForDevice(sensorDevice as never, 'DEVICE_STATE_CHANGED')).toEqual([]);
      expect(triggerFieldsForDevice(gasSensorDevice as never, 'DEVICE_STATE_CHANGED')).toEqual([]);
    });

    it('exposes power and brightness for LIGHT on DEVICE_STATE_CHANGED', () => {
      const fields = triggerFieldsForDevice(lightDevice as never, 'DEVICE_STATE_CHANGED');
      expect(fields.map((f) => f.key)).toEqual(['power', 'brightness']);
      expect(fields[0]).toEqual({
        key: 'power',
        label: 'Power',
        kind: 'ENUM',
        options: [
          { value: 'ON', label: 'On' },
          { value: 'OFF', label: 'Off' },
        ],
      });
      expect(fields[1]).toEqual({ key: 'brightness', label: 'Brightness', unit: '%', kind: 'NUMBER' });
    });

    it('exposes state and position for CURTAIN on DEVICE_STATE_CHANGED', () => {
      const fields = triggerFieldsForDevice(curtainDevice as never, 'DEVICE_STATE_CHANGED');
      expect(fields.map((f) => f.key)).toEqual(['state', 'position']);
      expect(fields[0]).toEqual({
        key: 'state',
        label: 'State',
        kind: 'ENUM',
        options: [
          { value: 'OPEN', label: 'Open' },
          { value: 'CLOSED', label: 'Closed' },
        ],
      });
      expect(fields[1]).toEqual({ key: 'position', label: 'Position', unit: '%', kind: 'NUMBER' });
    });

    it('exposes power and target temperature for AIR_CONDITIONER on DEVICE_STATE_CHANGED', () => {
      const fields = triggerFieldsForDevice(acDevice as never, 'DEVICE_STATE_CHANGED');
      expect(fields.map((f) => f.key)).toEqual(['power', 'targetTemperature']);
      expect(fields[1]).toEqual({
        key: 'targetTemperature',
        label: 'Target temperature',
        unit: '°C',
        kind: 'NUMBER',
      });
    });

    it('returns empty array when device is null', () => {
      expect(triggerFieldsForDevice(null, 'TELEMETRY_THRESHOLD')).toEqual([]);
      expect(triggerFieldsForDevice(null, 'DEVICE_STATE_CHANGED')).toEqual([]);
    });
  });

  describe('Operator Resolution', () => {
    it('returns all 6 comparison operators for numeric fields', () => {
      const numField = { key: 'temp', label: 'Temp', kind: 'NUMBER' as const };
      expect(supportedOperators(numField)).toEqual(['GT', 'GTE', 'LT', 'LTE', 'EQ', 'NEQ']);
    });

    it('returns only EQ and NEQ for enum fields', () => {
      const enumField = { key: 'power', label: 'Power', kind: 'ENUM' as const };
      expect(supportedOperators(enumField)).toEqual(['EQ', 'NEQ']);
    });

    it('defines user-friendly labels for each comparison operator', () => {
      expect(operatorLabels.GT).toBe('Rises above');
      expect(operatorLabels.GTE).toBe('Reaches');
      expect(operatorLabels.LT).toBe('Falls below');
      expect(operatorLabels.LTE).toBe('Drops to');
      expect(operatorLabels.EQ).toBe('Is');
      expect(operatorLabels.NEQ).toBe('Is not');
    });
  });

  describe('Scene Action Summaries (Read-Only)', () => {
    it('formats light brightness action summary', () => {
      expect(
        sceneActionSummary({
          id: 1,
          deviceId: 3,
          deviceDisplayName: 'Bedroom Light',
          capabilityCode: 'SET_BRIGHTNESS',
          parameters: { brightness: 55 },
          executionOrder: 1,
          enabled: true,
        })
      ).toBe('Bedroom Light · Brightness · 55%');
    });

    it('formats AC temperature action summary', () => {
      expect(
        sceneActionSummary({
          id: 2,
          deviceId: 4,
          deviceDisplayName: 'Living Room AC',
          capabilityCode: 'SET_TEMPERATURE',
          parameters: { targetTemperature: 22 },
          executionOrder: 2,
          enabled: true,
        })
      ).toBe('Living Room AC · Temperature · 22°C');
    });

    it('formats curtain position action summary', () => {
      expect(
        sceneActionSummary({
          id: 3,
          deviceId: 5,
          deviceDisplayName: 'Balcony Curtains',
          capabilityCode: 'SET_POSITION',
          parameters: { position: 80 },
          executionOrder: 3,
          enabled: true,
        })
      ).toBe('Balcony Curtains · Position · 80%');
    });

    it('formats enum state action summary without percentage', () => {
      expect(
        sceneActionSummary({
          id: 4,
          deviceId: 6,
          deviceDisplayName: 'Main Gate',
          capabilityCode: 'OPEN',
          executionOrder: 4,
          enabled: true,
        })
      ).toBe('Main Gate · Open');
    });
  });

  describe('Payload Authoring & Validation', () => {
    it('builds the exact create payload with typed numeric value', () => {
      const payload = buildAutomationPayload(
        {
          name: 'Keep it cool',
          description: 'Auto AC routine',
          triggerType: 'TELEMETRY_THRESHOLD',
          sourceDeviceId: 10,
          sourceField: 'temperature',
          comparisonOperator: 'GTE',
          value: '24.5',
          cooldownSeconds: '300',
          enabled: true,
          sceneId: 91,
        },
        4,
        91,
        10
      );

      expect(payload).toEqual({
        propertyId: 4,
        sceneId: 91,
        sourceDeviceId: 10,
        name: 'Keep it cool',
        description: 'Auto AC routine',
        iconKey: 'automation',
        triggerType: 'TELEMETRY_THRESHOLD',
        sourceField: 'temperature',
        comparisonOperator: 'GTE',
        comparisonValue: 24.5,
        cooldownSeconds: 300,
        enabled: true,
      });
      expect(payload).not.toHaveProperty('actions');
    });

    it('preserves string values for enum trigger capabilities', () => {
      const payload = buildAutomationPayload(
        {
          name: 'Curtain Closed Trigger',
          description: '',
          triggerType: 'DEVICE_STATE_CHANGED',
          sourceDeviceId: 30,
          sourceField: 'state',
          comparisonOperator: 'EQ',
          value: 'CLOSED',
          cooldownSeconds: '0',
          enabled: true,
          sceneId: 92,
        },
        4,
        92,
        30
      );

      expect(payload.comparisonValue).toBe('CLOSED');
      expect(payload.cooldownSeconds).toBe(0);
      expect(payload.description).toBeNull();
    });

    it('clamps cooldownSeconds between 0 and 604800 (1 week max)', () => {
      const negativeCooldown = buildAutomationPayload(
        {
          name: 'Test',
          description: '',
          triggerType: 'TELEMETRY_THRESHOLD',
          sourceDeviceId: 10,
          sourceField: 'temperature',
          comparisonOperator: 'GT',
          value: '20',
          cooldownSeconds: '-50',
          enabled: true,
          sceneId: 91,
        },
        4,
        91,
        10
      );
      expect(negativeCooldown.cooldownSeconds).toBe(0);

      const excessiveCooldown = buildAutomationPayload(
        {
          name: 'Test',
          description: '',
          triggerType: 'TELEMETRY_THRESHOLD',
          sourceDeviceId: 10,
          sourceField: 'temperature',
          comparisonOperator: 'GT',
          value: '20',
          cooldownSeconds: '9999999',
          enabled: true,
          sceneId: 91,
        },
        4,
        91,
        10
      );
      expect(excessiveCooldown.cooldownSeconds).toBe(604800);
    });

    it('throws when numeric field has non-numeric value', () => {
      expect(() => {
        buildAutomationPayload(
          {
            name: 'Test Invalid',
            description: '',
            triggerType: 'TELEMETRY_THRESHOLD',
            sourceDeviceId: 10,
            sourceField: 'temperature',
            comparisonOperator: 'GT',
            value: 'invalid-number',
            cooldownSeconds: '60',
            enabled: true,
            sceneId: 91,
          },
          4,
          91,
          10
        );
      }).toThrow('Enter a valid value for this condition.');
    });

    it('preserves conditionTree if present on form', () => {
      const tree = { type: 'AND', conditions: [] };
      const payload = buildAutomationPayload(
        {
          name: 'Composite Rule',
          description: '',
          triggerType: 'TELEMETRY_THRESHOLD',
          sourceDeviceId: 10,
          sourceField: 'temperature',
          comparisonOperator: 'GT',
          value: '26',
          cooldownSeconds: '60',
          enabled: true,
          sceneId: 91,
          conditionTree: tree,
        },
        4,
        91,
        10
      );
      expect(payload.conditionTree).toEqual(tree);
    });
  });

  describe('Compound AND / OR / NOT Rule Condition Trees', () => {
    it('builds canonical AND group condition tree for compound automations', () => {
      const payload = buildAutomationPayload(
        {
          name: 'Multi-Condition AND Routine',
          triggerType: 'TELEMETRY_THRESHOLD',
          sourceField: 'temperature',
          comparisonOperator: 'GT',
          value: '25',
          sceneId: 91,
          ruleLogicMode: 'COMPOUND',
          rootCombinator: 'AND',
          isRootNot: false,
          conditions: [
            {
              id: 'c1',
              sourceType: 'TELEMETRY',
              sourceDeviceId: 10,
              field: 'temperature',
              operator: 'GT',
              value: '26',
              isNot: false,
            },
            {
              id: 'c2',
              sourceType: 'DEVICE_STATE',
              sourceDeviceId: 20,
              field: 'power',
              operator: 'EQ',
              value: 'ON',
              isNot: false,
            },
          ],
        },
        4,
        91,
        10
      );

      expect(payload.conditionTree).toEqual({
        type: 'AND',
        children: [
          {
            type: 'PREDICATE',
            sourceType: 'TELEMETRY',
            sourceDeviceId: 10,
            field: 'temperature',
            operator: 'GT',
            value: 26,
          },
          {
            type: 'PREDICATE',
            sourceType: 'DEVICE_STATE',
            sourceDeviceId: 20,
            field: 'power',
            operator: 'EQ',
            value: true,
          },
        ],
      });
      // Backward-compatible primary fields match first condition
      // Primary trigger fields preserve the user's primary trigger configuration
      expect(payload.sourceDeviceId).toBe(10);
      expect(payload.sourceField).toBe('temperature');
      expect(payload.comparisonOperator).toBe('GT');
      expect(payload.comparisonValue).toBe(25);
    });

    it('builds canonical OR group wrapped in root NOT when isRootNot is true', () => {
      const payload = buildAutomationPayload(
        {
          name: 'Inverted OR Routine',
          triggerType: 'TELEMETRY_THRESHOLD',
          sourceField: 'temperature',
          comparisonOperator: 'GT',
          value: '20',
          sceneId: 91,
          ruleLogicMode: 'COMPOUND',
          rootCombinator: 'OR',
          isRootNot: true,
          conditions: [
            {
              id: 'c1',
              sourceType: 'TELEMETRY',
              sourceDeviceId: 10,
              field: 'temperature',
              operator: 'LT',
              value: '18',
              isNot: false,
            },
            {
              id: 'c2',
              sourceType: 'TELEMETRY',
              sourceDeviceId: 11,
              field: 'gasLevelPercent',
              operator: 'GT',
              value: '40',
              isNot: false,
            },
          ],
        },
        4,
        91,
        10
      );

      expect(payload.conditionTree).toEqual({
        type: 'NOT',
        child: {
          type: 'OR',
          children: [
            {
              type: 'PREDICATE',
              sourceType: 'TELEMETRY',
              sourceDeviceId: 10,
              field: 'temperature',
              operator: 'LT',
              value: 18,
            },
            {
              type: 'PREDICATE',
              sourceType: 'TELEMETRY',
              sourceDeviceId: 11,
              field: 'gasLevelPercent',
              operator: 'GT',
              value: 40,
            },
          ],
        },
      });
    });

    it('wraps individual child condition in NOT when isNot is true', () => {
      const payload = buildAutomationPayload(
        {
          name: 'Child Inversion Routine',
          triggerType: 'TELEMETRY_THRESHOLD',
          sourceField: 'temperature',
          comparisonOperator: 'GT',
          value: '20',
          sceneId: 91,
          ruleLogicMode: 'COMPOUND',
          rootCombinator: 'AND',
          isRootNot: false,
          conditions: [
            {
              id: 'c1',
              sourceType: 'TELEMETRY',
              sourceDeviceId: 10,
              field: 'temperature',
              operator: 'GT',
              value: '30',
              isNot: true,
            },
            {
              id: 'c2',
              sourceType: 'DEVICE_STATE',
              sourceDeviceId: 30,
              field: 'state',
              operator: 'EQ',
              value: 'OPEN',
              isNot: false,
            },
          ],
        },
        4,
        91,
        10
      );

      expect(payload.conditionTree).toEqual({
        type: 'AND',
        children: [
          {
            type: 'NOT',
            child: {
              type: 'PREDICATE',
              sourceType: 'TELEMETRY',
              sourceDeviceId: 10,
              field: 'temperature',
              operator: 'GT',
              value: 30,
            },
          },
          {
            type: 'PREDICATE',
            sourceType: 'DEVICE_STATE',
            sourceDeviceId: 30,
            field: 'state',
            operator: 'EQ',
            value: 'OPEN',
          },
        ],
      });
    });

    it('unpacks compound condition tree into form state cleanly', () => {
      const tree = {
        type: 'NOT' as const,
        child: {
          type: 'AND' as const,
          children: [
            {
              type: 'NOT' as const,
              child: {
                type: 'PREDICATE' as const,
                sourceType: 'TELEMETRY' as const,
                sourceDeviceId: 10,
                field: 'temperature',
                operator: 'GT' as const,
                value: 28,
              },
            },
            {
              type: 'PREDICATE' as const,
              sourceType: 'DEVICE_STATE' as const,
              sourceDeviceId: 20,
              field: 'power',
              operator: 'EQ' as const,
              value: 'ON',
            },
          ],
        },
      };

      const result = unpackConditionTree(tree);
      expect(result.ruleLogicMode).toBe('COMPOUND');
      expect(result.rootCombinator).toBe('AND');
      expect(result.isRootNot).toBe(true);
      expect(result.conditions).toHaveLength(2);
      expect(result.conditions[0].isNot).toBe(true);
      expect(result.conditions[0].sourceDeviceId).toBe(10);
      expect(result.conditions[0].field).toBe('temperature');
      expect(result.conditions[0].operator).toBe('GT');
      expect(result.conditions[0].value).toBe('28');
      expect(result.conditions[1].isNot).toBe(false);
      expect(result.conditions[1].sourceDeviceId).toBe(20);
      expect(result.conditions[1].value).toBe('ON');
    });

    it('unpacks null or undefined conditionTree safely', () => {
      const result = unpackConditionTree(null);
      expect(result.ruleLogicMode).toBe('SINGLE');
      expect(result.rootCombinator).toBe('AND');
      expect(result.isRootNot).toBe(false);
      expect(result.conditions).toEqual([]);
    });
  });

  describe('Spring Boot API Service Contracts', () => {
    it('calls GET /api/owner/rules for property automations list', async () => {
      mockGet.mockResolvedValue([{ id: 1, propertyId: 4, name: 'Morning Routine' }]);
      const list = await automationService.getAutomationsForProperty(4);
      expect(mockGet).toHaveBeenCalledWith('/api/owner/rules', { params: { propertyId: 4 } });
      expect(list).toEqual([{ id: 1, propertyId: 4, name: 'Morning Routine' }]);
    });

    it('calls GET /api/owner/rules/{id} for single automation detail', async () => {
      mockGet.mockResolvedValue({ id: 5, propertyId: 4, name: 'Detail Rule', version: 1 });
      const item = await automationService.getAutomationForProperty(4, 5);
      expect(mockGet).toHaveBeenCalledWith('/api/owner/rules/5');
      expect(item).toEqual({ id: 5, propertyId: 4, name: 'Detail Rule', version: 1 });
    });

    it('calls POST /api/owner/rules to create rule', async () => {
      mockPost.mockResolvedValue({ id: 20, propertyId: 4 });
      await automationService.createAutomation({
        propertyId: 4,
        sceneId: 91,
        sourceDeviceId: 10,
        name: 'Test Rule',
        enabled: true,
        triggerType: 'TELEMETRY_THRESHOLD',
        sourceField: 'temperature',
        comparisonOperator: 'GT',
        comparisonValue: 25,
      });
      expect(mockPost).toHaveBeenCalledWith(
        '/api/owner/rules',
        expect.objectContaining({ propertyId: 4, sceneId: 91, sourceDeviceId: 10 })
      );
    });

    it('calls PUT /api/owner/rules/{id} with concurrency version', async () => {
      mockPut.mockResolvedValue({ id: 20, propertyId: 4, version: 3 });
      await automationService.updateAutomation(20, {
        propertyId: 4,
        sceneId: 91,
        sourceDeviceId: 10,
        name: 'Test Rule',
        enabled: true,
        triggerType: 'TELEMETRY_THRESHOLD',
        sourceField: 'temperature',
        comparisonOperator: 'GT',
        comparisonValue: 25,
        version: 2,
      });
      expect(mockPut).toHaveBeenCalledWith(
        '/api/owner/rules/20',
        expect.objectContaining({ version: 2 })
      );
    });

    it('calls DELETE /api/owner/rules/{id} to archive rule', async () => {
      mockDelete.mockResolvedValue(undefined);
      await automationService.deleteAutomation(20);
      expect(mockDelete).toHaveBeenCalledWith('/api/owner/rules/20');
    });
  });

  describe('Primary Trigger Preservation with Multi-Conditions', () => {
    it('strictly preserves the user-selected primary trigger even when multi-conditions are active', () => {
      const payload = buildAutomationPayload(
        {
          name: 'Multi-Condition Routine',
          triggerType: 'DEVICE_STATE_CHANGED',
          sourceDeviceId: 99,
          sourceField: 'power',
          comparisonOperator: 'EQ',
          value: 'ON',
          sceneId: 44,
          ruleLogicMode: 'COMPOUND',
          rootCombinator: 'AND',
          conditions: [
            {
              id: 'cond-1',
              sourceType: 'TELEMETRY',
              sourceDeviceId: 10,
              field: 'temperature',
              operator: 'GT',
              value: '28',
              isNot: false,
            },
            {
              id: 'cond-2',
              sourceType: 'TELEMETRY',
              sourceDeviceId: 11,
              field: 'humidity',
              operator: 'LT',
              value: '45',
              isNot: false,
            },
          ],
        },
        4,
        44,
        99
      );

      // Primary trigger MUST be the user's chosen trigger (device 99, power, EQ, ON)
      expect(payload.sourceDeviceId).toBe(99);
      expect(payload.triggerType).toBe('DEVICE_STATE_CHANGED');
      expect(payload.sourceField).toBe('power');
      expect(payload.comparisonOperator).toBe('EQ');
      expect(payload.comparisonValue).toBe('ON');

      // The multi-conditions are structured inside conditionTree
      expect(payload.conditionTree).toBeDefined();
      expect(payload.conditionTree?.type).toBe('AND');
    });
  });
});

