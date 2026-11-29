import axios, { type AxiosInstance } from 'axios';

export type HttpClientOptions = {
  readonly baseUrl: string;
  readonly timeoutMs?: number;
};

export function createHttpClient(options: HttpClientOptions): AxiosInstance {
  return axios.create({
    baseURL: options.baseUrl,
    timeout: options.timeoutMs ?? 15_000,
    headers: { Accept: 'application/json' },
  });
}

