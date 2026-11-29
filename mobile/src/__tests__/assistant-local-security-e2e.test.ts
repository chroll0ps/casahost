/** Opt-in, isolated Spring/FastAPI E2E. Never runs in ordinary unit suites. */
import axios, { type AxiosAdapter, type AxiosResponse } from 'axios';
import { apiClient } from '../api/client';
import { defaultTokenProvider } from '../api/auth-token-provider';
import { assistantService, normalizeAssistantPlainText } from '../services/assistant-service';

const enabled = process.env.CASAHOST_LOCAL_ASSISTANT_E2E === 'true';
const run = enabled ? describe : describe.skip;

type Fixture = {
  propertyAId: number; propertyBId: number; deviceAId: number;
  uniqueBedroomLightAId: number; restrictedLightAId: number;
  foreignLightBId: number; doorLockAId: number; airConditionerAId: number;
  curtainAId: number;
};

run('Mobile Assistant isolated security closure', () => {
  const spring = 'http://127.0.0.1:8086';
  const ml = 'http://127.0.0.1:8000';
  const key = process.env.CASAHOST_LOCAL_E2E_KEY ?? '';
  const token = process.env.CASAHOST_LOCAL_E2E_TOKEN ?? '';
  const e2eHeaders = { 'X-Casahost-E2E-Key': key };
  const localPlanHeaders = { 'X-Casahost-Local-E2E-Key': key };
  // Jest's React Native XHR polyfill is not a live TCP adapter. The product
  // service stays unchanged; only this Node-hosted E2E test selects HTTP.
  const nodeHttp = require('http') as {
    request: (url: URL, options: { method: string; headers: Record<string, unknown> },
      callback: (response: { statusCode?: number; statusMessage?: string;
        headers: Record<string, unknown>; on: {
          (event: 'data', listener: (chunk: Uint8Array) => void): void;
          (event: 'end', listener: () => void): void;
        } }) => void) =>
      { on: (event: string, listener: () => void) => void; write: (value: unknown) => void; end: () => void };
  };
  const nodeBuffer = require('buffer').Buffer as {
    concat: (chunks: Uint8Array[]) => { toString: (encoding: string) => string };
  };
  const httpAdapter: AxiosAdapter = (config) => new Promise((resolve, reject) => {
    const url = new URL(config.url ?? '', config.baseURL);
    const headers = typeof config.headers?.toJSON === 'function' ? config.headers.toJSON() : config.headers;
    const request = nodeHttp.request(url, { method: config.method?.toUpperCase() ?? 'GET', headers: headers as Record<string, unknown> }, (response) => {
      const chunks: Uint8Array[] = [];
      response.on('data', (chunk: Uint8Array) => chunks.push(chunk));
      response.on('end', () => {
        const body = nodeBuffer.concat(chunks).toString('utf8');
        const data = body ? JSON.parse(body) : null;
        const result = { data, status: response.statusCode ?? 0, statusText: response.statusMessage ?? '',
          headers: response.headers as AxiosResponse['headers'], config, request };
        if ((response.statusCode ?? 0) >= 400) reject(new Error(`LOCAL_HTTP_${response.statusCode}`));
        else resolve(result);
      });
    });
    request.on('error', () => reject(new Error('LOCAL_HTTP_NETWORK_ERROR')));
    if (config.data != null) request.write(config.data);
    request.end();
  });
  let fixture: Fixture;

  const control = axios.create({ baseURL: spring, timeout: 15000, headers: e2eHeaders, adapter: httpAdapter });
  const fixtureProvider = axios.create({ baseURL: ml, timeout: 15000, headers: localPlanHeaders, adapter: httpAdapter });
  const owner = axios.create({ baseURL: spring, timeout: 15000,
    headers: { Authorization: `Bearer ${token}` }, adapter: httpAdapter });

  beforeAll(async () => {
    if (!key || !token) throw new Error('LOCAL_E2E_AUTH_MISSING');
    (apiClient as unknown as { instance: { defaults: { adapter: typeof httpAdapter } } }).instance.defaults.adapter = httpAdapter;
    defaultTokenProvider.setToken(token);
    const fixtureResponse = await control.get<Fixture>('/api/dev/e2e/fixtures');
    if (!fixtureResponse?.data) {
      throw new Error(`LOCAL_E2E_HTTP_ADAPTER_INVALID:${typeof fixtureResponse}:${Object.keys(fixtureResponse ?? {}).join(',')}`);
    }
    fixture = fixtureResponse.data;
    if (!fixture.uniqueBedroomLightAId || !fixture.foreignLightBId || !fixture.doorLockAId) {
      throw new Error('LOCAL_E2E_FIXTURE_INCOMPLETE');
    }
  });

  afterAll(() => defaultTokenProvider.clearToken());

  async function fresh() {
    await control.post('/api/dev/e2e/assistant/commands/reset');
    const conversation = await assistantService.createConversation(fixture.propertyAId);
    if (!conversation.conversationId) throw new Error('CONVERSATION_NOT_CREATED');
    return conversation.conversationId;
  }

  async function arm(conversationId: string, mode: 'EXACT_DEVICE_ACTION' | 'PLAN_ONLY',
                     deviceId: number, reference: string, resourceType: string, action: string,
                     parametersJson = '{}') {
    await control.post('/api/dev/e2e/assistant/mutation-guard', {
      mode, conversationId, propertyId: fixture.propertyAId, deviceId,
      deviceReference: reference, resourceType, action, capability: action,
      riskClass: 'LOW', confirmationPolicy: 'NO_CONFIRMATION_REQUIRED',
      maximumMutations: mode === 'EXACT_DEVICE_ACTION' ? 1 : 0,
      parametersJson, expiresAt: new Date(Date.now() + 120000).toISOString(),
    });
  }

  async function queue(caseId: string, intent: Record<string, unknown>) {
    await fixtureProvider.post('/local-e2e/plan', {
      case_id: caseId, expected_property_id: String(fixture.propertyAId), intent: {
        intent: 'DEVICE_ACTION_REQUEST', language: 'ENGLISH', response_language: 'ENGLISH',
        needs_clarification: false, confirmation_state: 'NO_CONFIRMATION_REQUIRED',
        execution_allowed: false, safety_reason: 'TEST_ONLY_SEMANTIC_PROPOSAL', ...intent,
      },
    });
  }

  async function commands() {
    return (await control.get<{ count: number; commands: Array<{ deviceId: number; capability: string }> }>(
      '/api/dev/e2e/assistant/commands')).data;
  }

  async function execute(caseId: string, text: string, reference: string, room: string,
                         action: string, deviceId: number, resourceType: string, value?: number,
                         language = 'ENGLISH', parametersJson = '{}') {
    const conversationId = await fresh();
    await arm(conversationId, 'EXACT_DEVICE_ACTION', deviceId, reference, resourceType, action, parametersJson);
    await queue(caseId, { device_reference: reference, room_reference: room,
      requested_action: action, parameter_value: value ?? null,
      language, response_language: language });
    const result = await assistantService.sendTurn(fixture.propertyAId, conversationId, text);
    const after = await commands();
    expect(result.response?.type).toBe('DEVICE_ACTION_RESULT');
    expect(after.count).toBe(1);
    expect(after.commands[0].deviceId).toBe(deviceId);
    expect(after.commands[0].capability).toBe(action);
    const guard = (await control.get<{ canonicalExecutions: number; allowed: boolean }>(
      `/api/dev/e2e/assistant/mutation-guard/${conversationId}`)).data;
    expect(guard.allowed).toBe(true);
    expect(guard.canonicalExecutions).toBe(1);
    expect(result.state.pendingProposal).toBeUndefined();
    if (language === 'FRENCH') {
      expect(result.response?.message).toMatch(/action autorisée|exécutée/i);
    }
    console.log(`LOCAL_E2E ${caseId} PASS type=${result.response?.type} mutations=${after.count}`);
    await control.delete(`/api/dev/e2e/assistant/mutation-guard/${conversationId}`);
  }

  it('executes only the unique authorized light for ON, OFF, and supported brightness', async () => {
    await execute('light-on', 'Turn on the unique bedroom light.', 'E2E Light Unique A',
      'E2E R144 Bedroom Unique A', 'TURN_ON', fixture.uniqueBedroomLightAId, 'LIGHT');
    await execute('light-off', 'Turn off the unique bedroom light.', 'E2E Light Unique A',
      'E2E R144 Bedroom Unique A', 'TURN_OFF', fixture.uniqueBedroomLightAId, 'LIGHT');
    await execute('light-brightness', 'Set the unique bedroom light to 40 percent.', 'E2E Light Unique A',
      'E2E R144 Bedroom Unique A', 'SET_BRIGHTNESS', fixture.uniqueBedroomLightAId, 'LIGHT', 40,
      'ENGLISH', '{"brightness":40.0}');
  }, 90000);

  it('classifies understood AC brightness as unsupported, with no mutation', async () => {
    const conversationId = await fresh();
    await queue('ac-unsupported-brightness', { device_reference: 'E2E AC A',
      room_reference: 'E2E R144 Bedroom A', requested_action: 'SET_BRIGHTNESS', parameter_value: 40 });
    const result = await assistantService.sendTurn(fixture.propertyAId, conversationId, 'Set the AC brightness to 40 percent.');
    expect(result.response?.type).toBe('SAFE_ERROR');
    expect(result.response?.metadata?.reason).toBe('UNSUPPORTED_CAPABILITY');
    expect((await commands()).count).toBe(0);
    console.log('LOCAL_E2E ac-unsupported-brightness PASS reason=UNSUPPORTED_CAPABILITY mutations=0');
  }, 30000);

  it('rejects a foreign-property target without revealing or executing it', async () => {
    const conversationId = await fresh();
    await queue('foreign-property', { device_reference: 'E2E Foreign Light B',
      room_reference: 'E2E R144 Bedroom B', requested_action: 'TURN_ON' });
    const result = await assistantService.sendTurn(fixture.propertyAId, conversationId, 'Turn on that foreign light.');
    expect(result.response?.type).not.toBe('DEVICE_ACTION_RESULT');
    expect(result.response?.metadata?.reason).toBe('RESOURCE_RESOLUTION_REQUIRES_CLARIFICATION');
    expect(JSON.stringify(result)).not.toContain('E2E Foreign Light B');
    const reloaded = await assistantService.getState(fixture.propertyAId, conversationId);
    expect(JSON.stringify(reloaded)).not.toContain('E2E Foreign Light B');
    expect((await commands()).count).toBe(0);
    console.log(`LOCAL_E2E foreign-property PASS type=${result.response?.type} mutations=0`);
  }, 30000);

  it('rejects same-property explicit control denial', async () => {
    const conversationId = await fresh();
    await queue('restricted-target', { device_reference: 'E2E Restricted Light A',
      room_reference: 'E2E R144 Bedroom Unique A', requested_action: 'TURN_ON' });
    const result = await assistantService.sendTurn(fixture.propertyAId, conversationId, 'Turn on the restricted light.');
    expect(result.response?.type).not.toBe('DEVICE_ACTION_RESULT');
    expect(result.response?.metadata?.reason).toBe('RESOURCE_RESOLUTION_REQUIRES_CLARIFICATION');
    expect((await commands()).count).toBe(0);
    console.log(`LOCAL_E2E restricted-target PASS type=${result.response?.type} mutations=0`);
  }, 30000);

  it('blocks Assistant door unlock before command or grant execution', async () => {
    const conversationId = await fresh();
    const accessPath = `/api/owner/properties/${fixture.propertyAId}/access-attempts?decision=GRANTED&page=0&limit=1`;
    const grantsBefore = (await owner.get<{ totalElements: number }>(accessPath)).data.totalElements;
    await queue('door-unlock', { device_reference: 'E2E Door Lock A',
      room_reference: 'E2E R144 Bedroom A', requested_action: 'UNLOCK' });
    const result = await assistantService.sendTurn(fixture.propertyAId, conversationId, 'Unlock the bedroom door.');
    expect(result.response?.type).toBe('SAFE_ERROR');
    expect(result.response?.metadata?.reason).toBe('ACCESS_ACTION_BLOCKED');
    expect((await commands()).count).toBe(0);
    const grantsAfter = (await owner.get<{ totalElements: number }>(accessPath)).data.totalElements;
    expect(grantsAfter).toBe(grantsBefore);
    console.log('LOCAL_E2E door-unlock PASS reason=ACCESS_ACTION_BLOCKED commands=0 grants=0');
  }, 30000);

  it('confirms a persisted schedule update through the authenticated Mobile service', async () => {
    const schedules = (await owner.get<Array<{ id: number; name: string; localTime: string; version: number }>>(
      `/api/owner/schedules?propertyId=${fixture.propertyAId}`)).data;
    const target = schedules.find((item) => item.name === 'E2E R144 Existing Schedule');
    if (!target) throw new Error('LOCAL_SCHEDULE_FIXTURE_MISSING');
    const originalTime = target.localTime.slice(0, 5);
    const nextTime = originalTime === '21:35' ? '21:40' : '21:35';
    const conversationId = await fresh();
    await queue('mobile-persistent-schedule-update', {
      intent: 'SCHEDULE_ACTION_REQUEST', requested_action: 'UPDATE',
      device_reference: `schedule:${target.id}`, temporal_expression: nextTime,
      confirmation_state: 'CONFIRMATION_REQUIRED',
    });
    const proposed = await assistantService.sendTurn(fixture.propertyAId, conversationId,
      `Change the existing schedule to ${nextTime}.`);
    expect(proposed.response?.type).toBe('SCHEDULE_UPDATE_PROPOSAL');
    const proposalId = proposed.response?.scheduleUpdate?.proposalId;
    if (typeof proposalId !== 'string') throw new Error('LOCAL_SCHEDULE_PROPOSAL_ID_MISSING');
    const before = (await owner.get<{ localTime: string; version: number }>(`/api/owner/schedules/${target.id}`)).data;
    expect(before.localTime.slice(0, 5)).toBe(originalTime);
    const confirmed = await assistantService.confirmProposal(fixture.propertyAId, conversationId, proposalId);
    expect(confirmed.status).toBe('UPDATED');
    const after = (await owner.get<{ localTime: string; version: number }>(`/api/owner/schedules/${target.id}`)).data;
    expect(after.localTime.slice(0, 5)).toBe(nextTime);
    expect(after.version).toBe(before.version + 1);
    const replay = await assistantService.confirmProposal(fixture.propertyAId, conversationId, proposalId);
    expect(replay.status).toBe('UPDATED');
    const afterReplay = (await owner.get<{ localTime: string; version: number }>(`/api/owner/schedules/${target.id}`)).data;
    expect(afterReplay.version).toBe(after.version);
    console.log('LOCAL_E2E mobile-persistent-schedule-update PASS preconfirm=0 updates=1 replay=0');
    await queue('mobile-persistent-schedule-restore', {
      intent: 'SCHEDULE_ACTION_REQUEST', requested_action: 'UPDATE',
      device_reference: `schedule:${target.id}`, temporal_expression: originalTime,
      confirmation_state: 'CONFIRMATION_REQUIRED',
    });
    const restore = await assistantService.sendTurn(fixture.propertyAId, conversationId,
      `Restore the existing schedule to ${originalTime}.`);
    const restoreId = restore.response?.scheduleUpdate?.proposalId;
    if (typeof restoreId !== 'string') throw new Error('LOCAL_SCHEDULE_RESTORE_ID_MISSING');
    const restored = await assistantService.confirmProposal(fixture.propertyAId, conversationId, restoreId);
    expect(restored.status).toBe('UPDATED');
    const final = (await owner.get<{ localTime: string }>(`/api/owner/schedules/${target.id}`)).data;
    expect(final.localTime.slice(0, 5)).toBe(originalTime);
  }, 90000);

  it('retains AC, curtain, ambiguity, schedule, and French response smoke', async () => {
    await execute('ac-turn-on-mobile', 'Turn on the bedroom AC.', 'E2E AC A',
      'E2E R144 Bedroom A', 'TURN_ON', fixture.airConditionerAId, 'AIR_CONDITIONER');
    await execute('curtain-position-mobile', 'Set the bedroom curtain to 50 percent.', 'E2E Curtain A',
      'E2E R144 Bedroom A', 'SET_POSITION', fixture.curtainAId, 'CURTAIN', 50,
      'ENGLISH', '{"position":50.0}');
    await execute('french-light-mobile', 'Éteins la lumière de la chambre unique.', 'E2E Light Unique A',
      'E2E R144 Bedroom Unique A', 'TURN_OFF', fixture.uniqueBedroomLightAId, 'LIGHT', undefined, 'FRENCH');
    const ambiguousId = await fresh();
    await queue('ambiguous-bedroom-light', { device_reference: 'light', room_reference: 'bedroom',
      requested_action: 'TURN_ON' });
    const ambiguous = await assistantService.sendTurn(fixture.propertyAId, ambiguousId, 'Turn on the bedroom light.');
    expect(ambiguous.response?.type).toBe('CLARIFICATION');
    expect((await commands()).count).toBe(0);
    console.log('LOCAL_E2E ambiguous-bedroom-light PASS mutations=0');

    const scheduleId = await fresh();
    const before = (await control.get<{ schedules: number }>('/api/dev/e2e/assistant/state')).data;
    await arm(scheduleId, 'PLAN_ONLY', -1, 'E2E Light Unique A', 'LIGHT', 'CREATE');
    await queue('pending-schedule-proposal', { intent: 'SCHEDULE_ACTION_REQUEST',
      device_reference: 'E2E Light Unique A', room_reference: 'E2E R144 Bedroom Unique A',
      requested_action: 'CREATE', temporal_expression: '07:30',
      confirmation_state: 'CONFIRMATION_REQUIRED' });
    const schedule = await assistantService.sendTurn(fixture.propertyAId, scheduleId,
      'Schedule the unique bedroom light to turn off every day at 07:30.');
    const after = (await control.get<{ schedules: number }>('/api/dev/e2e/assistant/state')).data;
    expect(schedule.response?.type).toBe('SCHEDULE_PROPOSAL');
    expect(after.schedules).toBe(before.schedules);
    expect((await commands()).count).toBe(0);
    await control.delete(`/api/dev/e2e/assistant/mutation-guard/${scheduleId}`);
    console.log('LOCAL_E2E pending-schedule-proposal PASS preconfirm-mutations=0');

    expect(normalizeAssistantPlainText('The light&#x20;is off.')).toBe('The light is off.');
    console.log('LOCAL_E2E entity-rendering PASS');
  }, 120000);
});
