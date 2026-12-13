/**
 * Typed error hierarchy for clear, user-facing diagnostics in Telegram.
 * Jerarquía de errores tipados para mostrar diagnósticos claros al usuario en Telegram.
 */

export type AssistantErrorCode =
  | 'AI_QUOTA_EXCEEDED'
  | 'AI_AUTH_ERROR'
  | 'AI_CONNECTION_ERROR'
  | 'AI_RESPONSE_ERROR'
  | 'CALENDAR_AUTH_REQUIRED'
  | 'CALENDAR_CONNECTION_ERROR'
  | 'CALENDAR_API_ERROR'
  | 'TELEGRAM_CONNECTION_ERROR'
  | 'STORAGE_CONNECTION_ERROR';

export class AssistantError extends Error {
  constructor(
    public readonly code: AssistantErrorCode,
    public readonly service: string,
    public readonly userMessage: string,
    debugMessage?: string,
  ) {
    super(debugMessage ?? userMessage);
    this.name = 'AssistantError';
  }
}

export class AIQuotaExceededError extends AssistantError {
  constructor(providerName: string, debugMessage?: string) {
    super(
      'AI_QUOTA_EXCEEDED',
      providerName,
      `⚠️ Se agotaron los tokens o la cuota gratuita de la IA (${providerName}). Intenta de nuevo más tarde o cuando se reinicie el límite.`,
      debugMessage,
    );
    this.name = 'AIQuotaExceededError';
  }
}

export class AIProviderError extends AssistantError {
  constructor(
    code: 'AI_AUTH_ERROR' | 'AI_CONNECTION_ERROR' | 'AI_RESPONSE_ERROR',
    providerName: string,
    detail?: string,
  ) {
    const messages: Record<'AI_AUTH_ERROR' | 'AI_CONNECTION_ERROR' | 'AI_RESPONSE_ERROR', string> = {
      AI_AUTH_ERROR: `🔑 Falló la autenticación con la IA (${providerName}). Revisa que tu API key sea válida.`,
      AI_CONNECTION_ERROR: `🌐 Falló la conexión con la IA (${providerName}). No pude comunicarme con sus servidores en este momento; intenta de nuevo en unos segundos.`,
      AI_RESPONSE_ERROR: `🤖 La IA (${providerName}) devolvió un error al procesar tu solicitud${detail ? `: ${detail}` : '.'}`,
    };
    super(code, providerName, messages[code], detail);
    this.name = 'AIProviderError';
  }
}

export class CalendarConnectionError extends AssistantError {
  constructor(
    code: 'CALENDAR_CONNECTION_ERROR' | 'CALENDAR_API_ERROR',
    detail?: string,
  ) {
    const userMessage =
      code === 'CALENDAR_CONNECTION_ERROR'
        ? '🌐 Falló la conexión con Google Calendar. No pude comunicarme con los servidores de Google en este momento.'
        : `📅 Google Calendar rechazó la operación${detail ? `: ${detail}` : '.'}`;
    super(code, 'Google Calendar', userMessage, detail);
    this.name = 'CalendarConnectionError';
  }
}

export class TelegramMediaError extends AssistantError {
  constructor(detail?: string) {
    super(
      'TELEGRAM_CONNECTION_ERROR',
      'Telegram',
      '🌐 Falló la conexión con Telegram al descargar tu nota de voz. Intenta enviarla de nuevo.',
      detail,
    );
    this.name = 'TelegramMediaError';
  }
}

export class StorageConnectionError extends AssistantError {
  constructor(storageName: string, detail?: string) {
    super(
      'STORAGE_CONNECTION_ERROR',
      storageName,
      `💾 Falló la conexión con la base de datos (${storageName}). No se pudo leer o guardar el estado.`,
      detail,
    );
    this.name = 'StorageConnectionError';
  }
}

/**
 * Removes sensitive tokens or URLs before surfacing unexpected fallback error details.
 * Elimina tokens o URLs sensibles antes de mostrar detalles inesperados de error.
 */
function sanitizeUnexpectedDetail(raw: string): string {
  return raw
    .replace(/https?:\/\/\S+/gi, '[url]')
    .replace(/AIza[0-9A-Za-z_-]+/g, '[key]')
    .slice(0, 140);
}

/**
 * Converts any thrown error into a clear, safe Spanish message explaining what failed.
 * Convierte cualquier error capturado en un mensaje claro y seguro en español explicando qué falló.
 */
export function formatErrorForUser(error: unknown): string {
  if (error instanceof AssistantError) {
    return error.userMessage;
  }
  if (error instanceof Error && error.message.trim().length > 0) {
    return `⚠️ Ocurrió un error inesperado: ${sanitizeUnexpectedDetail(error.message)}`;
  }
  return '⚠️ Ocurrió un error inesperado procesando tu solicitud.';
}
