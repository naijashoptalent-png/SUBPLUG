import axios, { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ensureCsrfToken, resetCsrfToken } from './api';

/**
 * A fake API host whose server is "asleep" until /health has been called
 * `sleepyHealthChecks` times. Requests made while it sleeps never get an
 * answer (like a cold start that outlasts the client's timeout).
 */
function sleepingServer(sleepyHealthChecks: number) {
  const calls: string[] = [];
  let healthChecks = 0;
  const adapter: AxiosAdapter = async (config: InternalAxiosRequestConfig) => {
    const path = config.url ?? '';
    const url = config.baseURL && !/^(https?:)?\/\//.test(path) && !path.startsWith(config.baseURL) ? `${config.baseURL}${path}` : path;
    const key = `${(config.method ?? 'get').toUpperCase()} ${url.replace(/^.*?(\/api\/v1|\/health)/, '$1')}`;
    calls.push(key);
    const awake = healthChecks >= sleepyHealthChecks;
    if (url.endsWith('/health')) {
      healthChecks += 1;
      if (!awake) throw new AxiosError('timeout', 'ECONNABORTED', config);
      return { data: { data: { status: 'ok' } }, status: 200, statusText: 'OK', headers: {}, config };
    }
    if (!awake) throw new AxiosError('timeout', 'ECONNABORTED', config);
    const data = url.endsWith('/auth/csrf') ? { data: { csrfToken: 'token' } } : { data: { ok: true } };
    return { data, status: 200, statusText: 'OK', headers: {}, config };
  };
  return { adapter, calls };
}

describe('API client when the server is asleep', () => {
  const originalAxiosAdapter = axios.defaults.adapter;
  const originalApiAdapter = api.defaults.adapter;

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    resetCsrfToken();
  });

  afterEach(() => {
    axios.defaults.adapter = originalAxiosAdapter;
    api.defaults.adapter = originalApiAdapter;
    vi.useRealTimers();
  });

  function install(adapter: AxiosAdapter) {
    axios.defaults.adapter = adapter;
    api.defaults.adapter = adapter;
  }

  it('waits for the server to wake before fetching the CSRF token and signing in', async () => {
    const server = sleepingServer(2);
    install(server.adapter);

    const pending = api.post('/auth/login', { email: 'a@b.co', password: 'x' });
    await vi.runAllTimersAsync();
    const response = await pending;

    expect(response.status).toBe(200);
    expect(server.calls.filter((c) => c === 'GET /health').length).toBe(3);
    expect(server.calls.at(-1)).toBe('POST /api/v1/auth/login');
  });

  it('retries a sign-in that hit the server while it slept', async () => {
    install(sleepingServer(0).adapter);
    const warm = ensureCsrfToken();
    await vi.runAllTimersAsync();
    await warm;

    const server = sleepingServer(1);
    install(server.adapter);
    const pending = api.post('/auth/login', { email: 'a@b.co', password: 'x' });
    await vi.runAllTimersAsync();
    const response = await pending;

    expect(response.status).toBe(200);
    expect(server.calls.filter((c) => c === 'POST /api/v1/auth/login').length).toBe(2);
  });

  it('never resends a purchase', async () => {
    const server = sleepingServer(1);
    install(server.adapter);

    // Fetch the CSRF token first so the only sleepy request is the purchase.
    const warm = ensureCsrfToken();
    await vi.runAllTimersAsync();
    await warm;

    const sleepyAgain = sleepingServer(5);
    install(sleepyAgain.adapter);
    const purchase = api.post('/purchases/airtime', { amount: 100 }).catch((error: unknown) => error);
    await vi.runAllTimersAsync();
    const error = (await purchase) as { code?: string };

    expect(error.code).toBe('NETWORK_ERROR');
    expect(sleepyAgain.calls.filter((c) => c.startsWith('POST')).length).toBe(1);
  });
});
