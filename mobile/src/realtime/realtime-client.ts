/**
 * Authenticated Owner realtime transport for Expo / React Native.
 *
 * React Native's browser EventSource does not provide a portable way to set a
 * Bearer header. This XHR-backed SSE implementation keeps the stream on the
 * existing Spring API, never places a token in a URL, and works in Expo
 * without a native module or a second transport dependency.
 */

import { ENV } from '../config/env';
import { defaultTokenProvider, IAuthTokenProvider } from '../api/auth-token-provider';
import {
  IRealtimeClient,
  RealtimeEventName,
  RealtimeMessage,
  RealtimeStatus,
} from './types';

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseJsonLayers(value: unknown): unknown {
  let current = value;
  for (let depth = 0; depth < 3; depth += 1) {
    if (typeof current !== 'string') return current;
    const trimmed = current.trim();
    if (!trimmed) return current;
    try {
      current = JSON.parse(trimmed) as unknown;
    } catch {
      return current;
    }
  }
  return current;
}

interface ParsedSseFrame {
  event: string;
  data: string;
}

/** Parses complete SSE frames while retaining an incomplete trailing frame. */
export function parseSseFrames(input: string): { frames: ParsedSseFrame[]; remainder: string } {
  const normalized = input.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const frames: ParsedSseFrame[] = [];
  let remainder = normalized;

  while (true) {
    const separator = remainder.indexOf('\n\n');
    if (separator < 0) break;
    const block = remainder.slice(0, separator);
    remainder = remainder.slice(separator + 2);
    let event = 'message';
    const dataLines: string[] = [];
    for (const line of block.split('\n')) {
      if (!line || line.startsWith(':')) continue;
      const colon = line.indexOf(':');
      const field = colon < 0 ? line : line.slice(0, colon);
      const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '');
      if (field === 'event') event = value;
      if (field === 'data') dataLines.push(value);
    }
    if (dataLines.length > 0) frames.push({ event, data: dataLines.join('\n') });
  }
  return { frames, remainder };
}

function normalizeEventName(event: string): RealtimeEventName {
  if (event === 'RULE_CHANGED') return 'RULE_CHANGED';
  if (event === 'RULE_EXECUTION_CHANGED') return 'RULE_EXECUTION_CHANGED';
  if (event === 'SCENE_EXECUTION_CHANGED') return 'SCENE_EXECUTION_CHANGED';
  if (event === 'TELEMETRY_UPDATED') return 'TELEMETRY_UPDATED';
  if (event === 'DEVICE_COMMAND_SUCCESS') return 'DEVICE_COMMAND_SUCCESS';
  if (event === 'DEVICE_COMMAND_FAILED') return 'DEVICE_COMMAND_FAILED';
  if (event === 'DEVICE_COMMAND_REJECTED') return 'DEVICE_COMMAND_REJECTED';
  if (event === 'DEVICE_COMMAND_TIMEOUT') return 'DEVICE_COMMAND_TIMEOUT';
  if (event === 'DEVICE_COMMAND_PENDING') return 'DEVICE_COMMAND_PENDING';
  if (event === 'DEVICE_COMMAND_SENT') return 'DEVICE_COMMAND_SENT';
  if (event === 'DEVICE_STATE_CHANGED') return 'DEVICE_STATE_CHANGED';
  if (event === 'CONTROLLER_ONLINE' || event === 'CONTROLLER_OFFLINE') return 'DEVICE_CONNECTIVITY_CHANGED';
  if (event === 'CONNECTED') return 'CONNECTED';
  if (event === 'RECOMMENDATION_CREATED') return 'RECOMMENDATION_CREATED';
  if (event === 'RECOMMENDATION_UPDATED') return 'RECOMMENDATION_UPDATED';
  return event as RealtimeEventName;
}

function normalizeEventData(event: string, parsed: unknown): unknown {
  if (!isRecord(parsed)) return parsed;
  const data: UnknownRecord = { ...parsed };
  if (event === 'DEVICE_STATE_CHANGED' && data.state !== undefined) data.state = parseJsonLayers(data.state);
  if (event === 'TELEMETRY_UPDATED' && data.telemetry !== undefined) data.telemetry = parseJsonLayers(data.telemetry);
  return data;
}

export interface RealtimeClientOptions {
  endpointUrl?: string;
  tokenProvider?: IAuthTokenProvider;
  reconnectBaseMs?: number;
  maxReconnectMs?: number;
  xhrFactory?: () => XMLHttpRequest;
  onAuthFailure?: (statusCode: number) => Promise<boolean>;
}

/** One authenticated SSE connection. Cache reconciliation lives above it. */
export class OwnerRealtimeClient implements IRealtimeClient {
  private _status: RealtimeStatus = 'DISCONNECTED';
  private xhr: XMLHttpRequest | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private consumedResponseLength = 0;
  private frameRemainder = '';
  private manuallyDisconnected = false;
  private connectionSerial = 0;
  private listeners = new Map<RealtimeEventName, Set<(msg: RealtimeMessage<unknown>) => void>>();
  private statusListeners = new Set<(status: RealtimeStatus) => void>();
  private readonly endpointUrl: string;
  private readonly tokenProvider: IAuthTokenProvider;
  private readonly reconnectBaseMs: number;
  private readonly maxReconnectMs: number;
  private readonly xhrFactory: () => XMLHttpRequest;
  private onAuthFailure?: (statusCode: number) => Promise<boolean>;

  constructor(options: RealtimeClientOptions = {}) {
    this.endpointUrl = options.endpointUrl ?? `${ENV.apiBaseUrl}${ENV.realtimeStreamPath}`;
    this.tokenProvider = options.tokenProvider ?? defaultTokenProvider;
    this.reconnectBaseMs = options.reconnectBaseMs ?? 1_000;
    this.maxReconnectMs = options.maxReconnectMs ?? 30_000;
    this.xhrFactory = options.xhrFactory ?? (() => new XMLHttpRequest());
    this.onAuthFailure = options.onAuthFailure;
  }

  get status(): RealtimeStatus { return this._status; }

  setAuthFailureHandler(handler: (statusCode: number) => Promise<boolean>): void {
    this.onAuthFailure = handler;
  }

  async connect(): Promise<void> {
    if (!ENV.realtimeEnabled || this._status === 'CONNECTED' || this._status === 'CONNECTING') {
      if (!ENV.realtimeEnabled) this.setStatus('BLOCKED_BY_POLICY');
      return;
    }
    // connect() is an explicit lifecycle request. Reset the previous manual
    // disconnect marker, while the serial guard below protects an in-flight
    // token read from racing a new disconnect.
    this.manuallyDisconnected = false;
    const serial = ++this.connectionSerial;
    const token = await this.tokenProvider.getToken();
    if (!token || this.manuallyDisconnected || serial !== this.connectionSerial) {
      this.setStatus('DISCONNECTED');
      return;
    }

    this.setStatus('CONNECTING');
    const xhr = this.xhrFactory();
    this.xhr = xhr;
    this.consumedResponseLength = 0;
    this.frameRemainder = '';

    const closeIfCurrent = () => {
      if (serial === this.connectionSerial && this.xhr === xhr) this.xhr = null;
    };
    const scheduleReconnect = (authStatus?: number) => {
      if (serial !== this.connectionSerial || this.manuallyDisconnected) return;
      closeIfCurrent();
      if (authStatus === 401 || authStatus === 403) {
        void this.handleAuthFailure(authStatus);
        return;
      }
      this.setStatus('RECONNECTING');
      if (this.reconnectTimer) return;
      const delay = Math.min(this.maxReconnectMs, this.reconnectBaseMs * 2 ** this.reconnectAttempt);
      this.reconnectAttempt += 1;
      this.reconnectTimer = setTimeout(() => {
        this.reconnectTimer = null;
        void this.connect();
      }, delay);
    };

    xhr.open('GET', this.endpointUrl, true);
    xhr.setRequestHeader('Accept', 'text/event-stream');
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('Cache-Control', 'no-cache');
    xhr.onreadystatechange = () => {
      if (serial !== this.connectionSerial) return;
      if (xhr.readyState >= 2) {
        if (xhr.status === 200) {
          this.reconnectAttempt = 0;
          this.setStatus('CONNECTED');
        } else if (xhr.status === 401 || xhr.status === 403) scheduleReconnect(xhr.status);
      }
    };
    xhr.onprogress = () => {
      if (serial !== this.connectionSerial) return;
      const responseText = xhr.responseText ?? '';
      const chunk = responseText.slice(this.consumedResponseLength);
      this.consumedResponseLength = responseText.length;
      if (!chunk) return;
      const parsed = parseSseFrames(this.frameRemainder + chunk);
      this.frameRemainder = parsed.remainder;
      parsed.frames.forEach((frame) => this.dispatchFrame(frame));
    };
    xhr.onload = () => scheduleReconnect(xhr.status >= 400 ? xhr.status : undefined);
    xhr.onerror = () => scheduleReconnect(xhr.status >= 400 ? xhr.status : undefined);
    xhr.ontimeout = () => scheduleReconnect(xhr.status >= 400 ? xhr.status : undefined);
    try { xhr.send(); } catch { scheduleReconnect(); }
  }

  private setStatus(status: RealtimeStatus): void {
    this._status = status;
    this.statusListeners.forEach((listener) => listener(status));
  }

  private async handleAuthFailure(statusCode: number): Promise<void> {
    this.setStatus('ERROR');
    const refreshed = this.onAuthFailure ? await this.onAuthFailure(statusCode) : false;
    if (refreshed && !this.manuallyDisconnected) {
      this.setStatus('RECONNECTING');
      await this.connect();
    }
  }

  private dispatchFrame(frame: ParsedSseFrame): void {
    const event = normalizeEventName(frame.event);
    const message: RealtimeMessage<unknown> = {
      event,
      data: normalizeEventData(frame.event, parseJsonLayers(frame.data)),
      timestamp: new Date().toISOString(),
    };
    this.listeners.get(event)?.forEach((listener) => listener(message));
  }

  disconnect(): void {
    this.manuallyDisconnected = true;
    this.connectionSerial += 1;
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
    if (this.xhr) {
      try { this.xhr.abort(); } catch { /* lifecycle teardown is best effort */ }
      this.xhr = null;
    }
    this.setStatus('DISCONNECTED');
  }

  subscribe<T>(event: RealtimeEventName, callback: (msg: RealtimeMessage<T>) => void): () => void {
    const listeners = this.listeners.get(event) ?? new Set();
    const typed = callback as (msg: RealtimeMessage<unknown>) => void;
    listeners.add(typed);
    this.listeners.set(event, listeners);
    return () => {
      listeners.delete(typed);
      if (listeners.size === 0) this.listeners.delete(event);
    };
  }

  onStatusChange(listener: (status: RealtimeStatus) => void): () => void {
    this.statusListeners.add(listener);
    listener(this._status);
    return () => this.statusListeners.delete(listener);
  }

  /** Test-only event injection; it never opens a transport. */
  _emitMockEvent<T>(event: RealtimeEventName, data: T): void {
    this.listeners.get(event)?.forEach((listener) => listener({
      event,
      data,
      timestamp: new Date().toISOString(),
    }));
  }
}

/** Explicit policy-test double retained for legacy guard tests. */
export class RealtimeDisabledError extends Error {
  public readonly code = 'GAP_SSE_SEC_01';
  public readonly safeUserMessage = 'Live connection is temporarily unavailable. Pull to refresh to update.';
  constructor() { super('[SECURITY] This test client is intentionally disabled.'); this.name = 'RealtimeDisabledError'; }
}

export class InactiveRealtimeClient implements IRealtimeClient {
  private listeners = new Map<RealtimeEventName, Set<(msg: RealtimeMessage<unknown>) => void>>();
  get status(): RealtimeStatus { return 'BLOCKED_BY_POLICY'; }
  async connect(): Promise<void> { throw new RealtimeDisabledError(); }
  disconnect(): void { /* intentionally inactive */ }
  subscribe<T>(event: RealtimeEventName, callback: (msg: RealtimeMessage<T>) => void): () => void {
    const listeners = this.listeners.get(event) ?? new Set();
    const typed = callback as (msg: RealtimeMessage<unknown>) => void;
    listeners.add(typed);
    this.listeners.set(event, listeners);
    return () => listeners.delete(typed);
  }
  _emitMockEvent<T>(event: RealtimeEventName, data: T): void {
    this.listeners.get(event)?.forEach((listener) => listener({
      event,
      data,
      timestamp: new Date().toISOString(),
    }));
  }
}

export const realtimeClient = new OwnerRealtimeClient();
