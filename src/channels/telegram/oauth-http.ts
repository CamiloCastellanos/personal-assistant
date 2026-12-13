import type { AppConfig } from '../../config/env.js';
import { exchangeGoogleAuthCode } from '../../providers/calendar/oauth.js';
import type { StorageProvider } from '../../storage/types.js';

function htmlResponse(title: string, body: string, status = 200): Response {
  const html = `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title}</title>
    <style>
      body { font-family: system-ui, sans-serif; max-width: 520px; margin: 4rem auto; padding: 0 1.25rem; line-height: 1.5; color: #1f2937; }
      h1 { font-size: 1.35rem; }
    </style>
  </head>
  <body>
    <h1>${title}</h1>
    <p>${body}</p>
  </body>
</html>`;

  return new Response(html, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

/**
 * Shared Google OAuth 2.0 callback handler for both Cloudflare Workers and the local Node server.
 * Manejador compartido del callback OAuth 2.0 de Google tanto para Cloudflare Workers como para el servidor local en Node.
 */
export async function handleGoogleOAuthCallback(
  url: URL,
  config: AppConfig,
  storage: StorageProvider,
): Promise<Response> {
  const error = url.searchParams.get('error');
  if (error) {
    return htmlResponse(
      'Autorización cancelada',
      `Google devolvió el siguiente estado: ${error}. Puedes volver a Telegram e intentarlo de nuevo con /conectar.`,
      400,
    );
  }

  const code = url.searchParams.get('code');
  const telegramId = url.searchParams.get('state');

  if (!code || !telegramId) {
    return htmlResponse(
      'Solicitud inválida',
      'Faltan parámetros requeridos (code o state). Vuelve a Telegram y usa /conectar.',
      400,
    );
  }

  // Enforce allowlist before saving credentials / Valida la lista blanca antes de guardar credenciales.
  if (!config.allowedTelegramUserIds.has(telegramId)) {
    return htmlResponse(
      'Usuario no autorizado',
      'Este ID de Telegram no está autorizado en la configuración del asistente.',
      403,
    );
  }

  const existingUser = await storage.getUser(telegramId);
  if (!existingUser) {
    const now = new Date().toISOString();
    await storage.upsertUser({
      telegramId,
      name: null,
      timezone: config.defaultTimezone,
      defaultDurationMin: config.defaultEventDurationMin,
      workStart: config.defaultWorkStart,
      workEnd: config.defaultWorkEnd,
      createdAt: now,
      updatedAt: now,
    });
  }

  const tokens = await exchangeGoogleAuthCode(config, code);
  await storage.saveOAuthToken({
    userId: telegramId,
    provider: 'google',
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    expiresAt: tokens.expiresAt,
    updatedAt: new Date().toISOString(),
  });

  return htmlResponse(
    'Google Calendar conectado ✅',
    'Tu cuenta quedó vinculada correctamente. Ya puedes cerrar esta ventana y volver a Telegram.',
  );
}
