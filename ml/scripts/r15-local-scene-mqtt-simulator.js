// Test-only loopback MQTT broker and controller consumer for the isolated R15 E2E profile.
// This file is never imported by Spring or production runtime code.
const net = require('node:net');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const modules = path.join(os.tmpdir(), 'casahost-r15-local-mqtt', 'node_modules');
const aedes = require(path.join(modules, 'aedes'));
const mqtt = require(path.join(modules, 'mqtt'));

const controller = 'e2e-assistant-scene-controller-a';
const devices = {
  'e2e-r144-light-a': ['TURN_ON', 'TURN_OFF'],
  'e2e-wave1-curtain-a': ['OPEN', 'CLOSE', 'SET_POSITION'],
  'e2e-wave1-ac-a': ['TURN_ON', 'TURN_OFF', 'SET_TEMPERATURE'],
};
const base = `casahost/v1/controllers/${controller}`;
const commandTopic = `${base}/commands`;
const ackTopic = `${base}/ack`;
const requests = new Set();
const result = { mutationCount: 0, duplicateCount: 0, rejectedCount: 0,
  droppedCount: 0, lastDevice: null, lastCapability: null, lastRequestId: null,
  lastCommandReceivedAt: null, lastAckPublishedAt: null,
  lastReceiveToAckMs: null, deviceStates: {} };
let dropAcknowledgements = false;

const broker = aedes();
const brokerServer = net.createServer(broker.handle);
brokerServer.listen(18884, '127.0.0.1', () => {
  console.log('LOCAL_MQTT_BROKER=READY PORT=18884');
});

const client = mqtt.connect('mqtt://127.0.0.1:18884', {
  clientId: 'casahost-r15-scene-simulator', clean: true, reconnectPeriod: 1000,
});
client.on('connect', () => client.subscribe(commandTopic, { qos: 1 }, (error) => {
  if (error) console.error('SIMULATOR_SUBSCRIPTION=FAILED');
  else console.log('SIMULATOR_SUBSCRIPTION=READY');
}));
client.on('message', (topic, bytes) => {
  if (topic !== commandTopic || bytes.length > 4096) return;
  let command;
  try { command = JSON.parse(bytes.toString('utf8')); } catch { result.rejectedCount++; return; }
  const requestId = typeof command.requestId === 'string' ? command.requestId : '';
  if (!/^cmd_[a-zA-Z0-9_-]{8,61}$/.test(requestId)) { result.rejectedCount++; return; }
  if (requests.has(requestId)) { result.duplicateCount++; return; }
  const allowed = Object.hasOwn(devices, command.deviceKey)
    && devices[command.deviceKey].includes(command.capabilityCode)
    && command.protocolVersion === '1' && command.parameters !== null
    && typeof command.parameters === 'object' && !Array.isArray(command.parameters)
    && Number.isFinite(Date.parse(command.expiresAt)) && Date.parse(command.expiresAt) > Date.now();
  if (!allowed) {
    result.rejectedCount++;
    client.publish(ackTopic, JSON.stringify({ requestId, status: 'REJECTED', errorCode: 'E2E_SIMULATOR_ENVELOPE_REJECTED' }), { qos: 1 });
    return;
  }
  requests.add(requestId);
  const receivedAt = process.hrtime.bigint();
  result.lastCommandReceivedAt = new Date().toISOString();
  result.lastAckPublishedAt = null;
  result.lastReceiveToAckMs = null;
  if (dropAcknowledgements) {
    result.droppedCount++;
    return;
  }
  const parameters = command.parameters;
  const previous = result.deviceStates[command.deviceKey] || {};
  let next;
  if (command.capabilityCode === 'TURN_ON' || command.capabilityCode === 'TURN_OFF') {
    next = { ...previous, power: command.capabilityCode === 'TURN_ON' ? 'ON' : 'OFF' };
  } else if (command.capabilityCode === 'OPEN' || command.capabilityCode === 'CLOSE') {
    next = { ...previous, position: command.capabilityCode === 'OPEN' ? 100 : 0 };
  } else if (command.capabilityCode === 'SET_POSITION'
      && Number.isInteger(parameters.position) && parameters.position >= 0 && parameters.position <= 100) {
    next = { ...previous, position: parameters.position };
  } else if (command.capabilityCode === 'SET_TEMPERATURE'
      && typeof parameters.temperature === 'number' && Number.isFinite(parameters.temperature)
      && parameters.temperature >= 16 && parameters.temperature <= 30) {
    next = { ...previous, targetTemperature: parameters.temperature };
  } else {
    result.rejectedCount++;
    client.publish(ackTopic, JSON.stringify({ requestId, status: 'REJECTED', errorCode: 'E2E_SIMULATOR_PARAMETER_REJECTED' }), { qos: 1 });
    return;
  }
  result.deviceStates[command.deviceKey] = next;
  result.mutationCount++;
  result.lastDevice = command.deviceKey;
  result.lastCapability = command.capabilityCode;
  result.lastRequestId = requestId;
  client.publish(ackTopic, JSON.stringify({ requestId, status: 'SUCCESS' }), { qos: 1 }, (error) => {
    if (error) return;
    result.lastAckPublishedAt = new Date().toISOString();
    result.lastReceiveToAckMs = Number(process.hrtime.bigint() - receivedAt) / 1_000_000;
    setTimeout(() => client.publish(`${base}/devices/${command.deviceKey}/state`, JSON.stringify({
      requestId, stateReason: 'COMMAND', state: next,
    }), { qos: 1 }), 200);
  });
});

const statusServer = http.createServer((request, response) => {
  // Loopback-only test control: keep the broker connected while intentionally
  // withholding a controller ACK and state mutation for timeout verification.
  if (request.method === 'POST' && request.url === '/drop-ack') {
    dropAcknowledgements = true;
    response.writeHead(204).end(); return;
  }
  if (request.method === 'POST' && request.url === '/ack') {
    dropAcknowledgements = false;
    response.writeHead(204).end(); return;
  }
  if (request.method !== 'GET' || request.url !== '/status') {
    response.writeHead(404).end(); return;
  }
  response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify({ ...result, dropAcknowledgements }));
});
statusServer.listen(18885, '127.0.0.1', () => {
  console.log('LOCAL_SIMULATOR_STATUS=READY PORT=18885');
});

const shutdown = () => {
  client.end(true);
  statusServer.close();
  brokerServer.close();
  broker.close();
};
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
