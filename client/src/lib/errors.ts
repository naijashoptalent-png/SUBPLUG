import axios from 'axios';
import { toast } from 'sonner';

export interface ApiErrorDetail {
  path: string;
  message: string;
}

export class ApiError extends Error {
  status: number;
  code: string;
  details?: ApiErrorDetail[];
  requestId?: string;

  constructor(status: number, code: string, message: string, details?: ApiErrorDetail[], requestId?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }

  get isNetworkError() {
    return this.status === 0;
  }

  fieldError(path: string) {
    return this.details?.find((detail) => detail.path === path)?.message;
  }
}

export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (axios.isAxiosError(error)) {
    if (!error.response) {
      return new ApiError(
        0,
        'NETWORK_ERROR',
        'We could not reach SubPlug. Check your connection and try again.'
      );
    }
    const data = error.response.data as
      | { error?: { code?: string; message?: string; details?: ApiErrorDetail[] }; requestId?: string }
      | undefined;
    return new ApiError(
      error.response.status,
      data?.error?.code ?? 'REQUEST_FAILED',
      data?.error?.message ?? 'Something went wrong. Please try again.',
      data?.error?.details,
      data?.requestId
    );
  }
  if (error instanceof Error) return new ApiError(0, 'CLIENT_ERROR', error.message);
  return new ApiError(0, 'CLIENT_ERROR', 'Something went wrong. Please try again.');
}

export function getErrorMessage(error: unknown) {
  return toApiError(error).message;
}

export function toastApiError(error: unknown, fallback?: string) {
  const parsed = toApiError(error);
  toast.error(fallback ?? parsed.message, {
    description: parsed.status === 429 ? 'Please wait a moment before trying again.' : undefined,
  });
  return parsed;
}

export function isUnauthenticated(error: unknown) {
  const parsed = toApiError(error);
  return parsed.status === 401 && ['UNAUTHENTICATED', 'SESSION_EXPIRED'].includes(parsed.code);
}

/**
 * Plain-language reason a screen could not load its data, so a stopped server
 * or a rate limit is never mistaken for a problem with the page's filters.
 * `fallback` is the screen's own hint, used only for ordinary request errors.
 */
export function describeLoadError(error: unknown, fallback?: string): string {
  const parsed = toApiError(error);
  // No response at all, or the dev proxy / hosting reporting that the API is down.
  if (parsed.status === 0) {
    return 'We can’t reach the SubPlug server. Check your internet connection and try again.';
  }
  if ([502, 503, 504].includes(parsed.status) || (parsed.status >= 500 && parsed.code === 'REQUEST_FAILED')) {
    return 'The SubPlug server isn’t responding right now. Please try again in a moment.';
  }
  if (parsed.status === 429) return 'Too many requests in a short time. Wait a minute, then try again.';
  if (parsed.status === 401) return 'Your session has ended. Please sign in again.';
  if (parsed.status >= 500) {
    return `The server ran into a problem loading this. Please try again.${parsed.requestId ? ` (Reference: ${parsed.requestId})` : ''}`;
  }
  // 400-level errors carry a specific message from the API (e.g. an invalid filter).
  if (parsed.status === 400 || parsed.status === 403 || parsed.status === 409) return parsed.message;
  return fallback ?? parsed.message;
}
