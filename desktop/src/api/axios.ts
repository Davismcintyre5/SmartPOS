import axios, { AxiosError, AxiosRequestConfig, InternalAxiosRequestConfig } from 'axios';
import type { NormalizedError } from '@/types/api';

const BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const REFRESH_KEY = 'smartpos_client_refresh';
const LEGACY_REFRESH_KEY = 'bizos_client_refresh';

(() => {
  try {
    const legacy = localStorage.getItem(LEGACY_REFRESH_KEY);
    if (legacy && !localStorage.getItem(REFRESH_KEY)) {
      localStorage.setItem(REFRESH_KEY, legacy);
      localStorage.removeItem(LEGACY_REFRESH_KEY);
    }
  } catch {
    // ignore
  }
})();

export const api = axios.create({
  baseURL: BASE_URL,
  timeout: 30000,
  withCredentials: true,
});

let getAccessToken: () => string | null = () => null;
let onTokenRefreshed: (token: string) => void = () => {};
let onUnauthorized: () => void = () => {};

export const setTokenGetter = (fn: () => string | null) => {
  getAccessToken = fn;
};

export const setOnTokenRefreshed = (fn: (token: string) => void) => {
  onTokenRefreshed = fn;
};

export const setOnUnauthorized = (fn: () => void) => {
  onUnauthorized = fn;
};

let cachedDeviceId: string | null = null;
let deviceIdPromise: Promise<string | null> | null = null;

function getDeviceId(): string | null {
  if (cachedDeviceId) return cachedDeviceId;
  if (
    !deviceIdPromise &&
    typeof window !== 'undefined' &&
    window.electron?.isElectron
  ) {
    deviceIdPromise = window.electron.app
      .getDeviceInfo()
      .then((info) => {
        cachedDeviceId = info.deviceId;
        return cachedDeviceId;
      })
      .catch(() => null);
  }
  return cachedDeviceId;
}

api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = getAccessToken();
  if (token) config.headers.set('Authorization', `Bearer ${token}`);

  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    config.headers.set('X-Request-Id', crypto.randomUUID());
  }

  const deviceId = getDeviceId();
  if (deviceId) config.headers.set('X-Device-Id', deviceId);

  return config;
});

type RetryConfig = AxiosRequestConfig & { _retry?: boolean };

let refreshPromise: Promise<string> | null = null;

async function refreshAccessToken(): Promise<string> {
  const refreshToken = localStorage.getItem(REFRESH_KEY);
  if (!refreshToken) throw new Error('No refresh token');

  const res = await axios.post(
    `${BASE_URL}/public/auth/refresh`,
    { refreshToken },
    { timeout: 15000 }
  );

  const data = res.data?.data;
  const accessToken = data?.accessToken as string | undefined;
  const newRefresh = data?.refreshToken as string | undefined;

  if (!accessToken) throw new Error('Refresh did not return access token');

  if (newRefresh) localStorage.setItem(REFRESH_KEY, newRefresh);
  onTokenRefreshed(accessToken);

  return accessToken;
}

function isNetworkError(error: AxiosError): boolean {
  if (error.response) return false;
  const code = error.code;
  return (
    code === 'ECONNABORTED' ||
    code === 'ETIMEDOUT' ||
    code === 'ERR_NETWORK' ||
    code === 'ENOTFOUND' ||
    code === 'ECONNREFUSED' ||
    !error.response
  );
}

api.interceptors.response.use(
  (res) => res,
  async (error: AxiosError) => {
    const status = error.response?.status;
    const original = error.config as RetryConfig | undefined;

    if (!original) return Promise.reject(normalizeError(error));

    if (isNetworkError(error)) {
      return Promise.reject(normalizeError(error));
    }

    const responseData = error.response?.data as
      | { error?: { code?: string } }
      | undefined;
    if (
      status === 403 &&
      responseData?.error?.code === 'ACCOUNT_RENEWAL_REQUIRED' &&
      window.location.pathname !== '/renew'
    ) {
      window.location.assign('/renew');
    }

    const url = original.url || '';
    const isAuthEndpoint =
      url.includes('/auth/login') ||
      url.includes('/auth/refresh') ||
      url.includes('/auth/register');

    const hasRefresh = Boolean(localStorage.getItem(REFRESH_KEY));

    if (status === 401 && !original._retry && !isAuthEndpoint && hasRefresh) {
      original._retry = true;

      try {
        refreshPromise = refreshPromise || refreshAccessToken();
        const newToken = await refreshPromise;
        refreshPromise = null;

        original.headers = original.headers || {};
        (original.headers as Record<string, string>).Authorization = `Bearer ${newToken}`;

        return api(original);
      } catch (refreshError) {
        refreshPromise = null;

        if (isNetworkError(refreshError as AxiosError)) {
          return Promise.reject(normalizeError(refreshError as AxiosError));
        }

        try {
          localStorage.removeItem(REFRESH_KEY);
        } catch {
          // ignore
        }
        onUnauthorized();
        return Promise.reject(normalizeError(refreshError as AxiosError));
      }
    }

    if (status === 401 && !hasRefresh) {
      onUnauthorized();
    }

    return Promise.reject(normalizeError(error));
  }
);

function normalizeError(error: AxiosError): NormalizedError {
  const res = error.response;
  const data = res?.data as
    | { error?: { code?: string; message?: string; details?: unknown } }
    | undefined;

  const isNetwork = !res;

  return {
    status: res?.status ?? 0,
    code: isNetwork ? 'NETWORK_ERROR' : data?.error?.code ?? 'UNKNOWN',
    message: isNetwork
      ? 'You appear to be offline'
      : data?.error?.message ?? error.message ?? 'Something went wrong',
    details: data?.error?.details ?? null,
  };
}

export const tokenStorage = {
  getRefresh: (): string | null => {
    try {
      return localStorage.getItem(REFRESH_KEY);
    } catch {
      return null;
    }
  },
  setRefresh: (token: string): void => {
    try {
      localStorage.setItem(REFRESH_KEY, token);
    } catch {
      // ignore
    }
  },
  clearRefresh: (): void => {
    try {
      localStorage.removeItem(REFRESH_KEY);
    } catch {
      // ignore
    }
  },
};