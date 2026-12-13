import type { AppConfig } from '../../config/env.js';
import { AssistantError, CalendarConnectionError } from '../../core/errors.js';
import type { OAuthTokenRecord, StorageProvider } from '../../storage/types.js';

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar';

export class CalendarAuthRequiredError extends AssistantError {
  constructor(message = 'Google Calendar authorization required or expired.') {
    super('CALENDAR_AUTH_REQUIRED', 'Google Calendar', message, message);
    this.name = 'CalendarAuthRequiredError';
  }
}

interface GoogleTokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

/**
 * Generates the Google OAuth 2.0 consent URL for a specific Telegram user.
 * Genera la URL de consentimiento OAuth 2.0 de Google para un usuario específico de Telegram.
 */
export function buildGoogleAuthUrl(config: AppConfig, state: string): string {
  const params = new URLSearchParams({
    client_id: config.googleClientId,
    redirect_uri: config.googleRedirectUri,
    response_type: 'code',
    scope: CALENDAR_SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    state,
  });
  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

/**
 * Exchanges an OAuth authorization code for access and refresh tokens.
 * Intercambia un código de autorización OAuth por tokens de acceso y refresco.
 */
export async function exchangeGoogleAuthCode(
  config: AppConfig,
  code: string,
): Promise<{ accessToken: string; refreshToken: string | null; expiresAt: number }> {
  const body = new URLSearchParams({
    code,
    client_id: config.googleClientId,
    client_secret: config.googleClientSecret,
    redirect_uri: config.googleRedirectUri,
    grant_type: 'authorization_code',
  });

  let res: Response;
  try {
    res = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Network error';
    throw new CalendarConnectionError('CALENDAR_CONNECTION_ERROR', detail);
  }

  if (res.status >= 500) {
    throw new CalendarConnectionError('CALENDAR_CONNECTION_ERROR', `HTTP ${res.status}`);
  }

  const data = (await res.json()) as GoogleTokenResponse;
  if (!res.ok || !data.access_token) {
    throw new CalendarConnectionError(
      'CALENDAR_API_ERROR',
      data.error_description ?? data.error ?? `HTTP ${res.status}`,
    );
  }

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? null,
    expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
  };
}

/**
 * Returns a valid Google access token, refreshing automatically when near expiry.
 * Devuelve un token de acceso válido de Google, renovándolo automáticamente cuando está por expirar.
 */
export async function getValidGoogleAccessToken(
  config: AppConfig,
  storage: StorageProvider,
  userId: string,
): Promise<string> {
  const stored = await storage.getOAuthToken(userId, 'google');
  if (!stored) {
    throw new CalendarAuthRequiredError('No hay una cuenta de Google Calendar conectada.');
  }

  // Refresh 60 seconds early to avoid race-condition expirations mid-request.
  // Renueva 60 segundos antes para evitar expiraciones en mitad de una petición.
  if (stored.expiresAt > Date.now() + 60_000) {
    return stored.accessToken;
  }

  if (!stored.refreshToken) {
    throw new CalendarAuthRequiredError('La sesión de Google Calendar expiró y requiere re-autorización.');
  }

  const body = new URLSearchParams({
    client_id: config.googleClientId,
    client_secret: config.googleClientSecret,
    refresh_token: stored.refreshToken,
    grant_type: 'refresh_token',
  });

  let res: Response;
  try {
    res = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Network error';
    throw new CalendarConnectionError('CALENDAR_CONNECTION_ERROR', detail);
  }

  if (res.status >= 500) {
    throw new CalendarConnectionError('CALENDAR_CONNECTION_ERROR', `HTTP ${res.status}`);
  }

  const data = (await res.json()) as GoogleTokenResponse;
  if (!res.ok || !data.access_token) {
    if (data.error === 'invalid_grant') {
      await storage.deleteOAuthToken(userId, 'google');
      throw new CalendarAuthRequiredError(
        'El permiso temporal de Google Calendar caducó. Por favor vuelve a autorizar con /conectar.',
      );
    }
    throw new CalendarConnectionError(
      'CALENDAR_API_ERROR',
      data.error_description ?? data.error ?? `HTTP ${res.status}`,
    );
  }

  const updated: OAuthTokenRecord = {
    userId,
    provider: 'google',
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? stored.refreshToken,
    expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
    updatedAt: new Date().toISOString(),
  };
  await storage.saveOAuthToken(updated);
  return updated.accessToken;
}
