import { resolveApiBaseUrl, ConfigurationError } from '../config/env';

describe('Environment Configuration & Safety Guards', () => {
  it('resolves Android emulator development URL to 10.0.2.2:8085', () => {
    const url = resolveApiBaseUrl('development', undefined, 'android');
    expect(url).toBe('http://10.0.2.2:8085');
  });

  it('resolves iOS simulator / web development URL to localhost:8085', () => {
    const url = resolveApiBaseUrl('development', undefined, 'ios');
    expect(url).toBe('http://localhost:8085');
  });

  it('honors explicit API URL when provided in development', () => {
    const url = resolveApiBaseUrl('development', 'http://192.168.1.150:8085', 'android');
    expect(url).toBe('http://192.168.1.150:8085');
  });

  it('throws ConfigurationError when production API URL is missing', () => {
    expect(() => {
      resolveApiBaseUrl('production', undefined, 'android');
    }).toThrow(ConfigurationError);

    expect(() => {
      resolveApiBaseUrl('production', '', 'ios');
    }).toThrow(/Missing required API URL for production environment/);
  });

  it('throws ConfigurationError when staging API URL is missing', () => {
    expect(() => {
      resolveApiBaseUrl('staging', undefined, 'android');
    }).toThrow(ConfigurationError);
  });

  it('never falls back to localhost in production', () => {
    try {
      resolveApiBaseUrl('production', undefined, 'ios');
      fail('Expected ConfigurationError');
    } catch (err) {
      expect(err).toBeInstanceOf(ConfigurationError);
      expect((err as ConfigurationError).message).not.toContain('localhost');
    }
  });

  it('accepts explicit HTTPS backend URL in production', () => {
    const url = resolveApiBaseUrl('production', 'https://api.casahost.luxury', 'android');
    expect(url).toBe('https://api.casahost.luxury');
  });
});
