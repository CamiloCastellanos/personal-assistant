export type AIProviderName = 'gemini';

export interface AppConfig {
  telegramBotToken: string;
  telegramWebhookSecret?: string;
  allowedTelegramUserIds: Set<string>;
  aiProvider: AIProviderName;
  geminiApiKey: string;
  geminiModel: string;
  googleClientId: string;
  googleClientSecret: string;
  googleRedirectUri: string;
  defaultTimezone: string;
  defaultEventDurationMin: number;
  defaultWorkStart: string;
  defaultWorkEnd: string;
  maxHistoryMessages: number;
}

export interface EnvSource {
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  ALLOWED_TELEGRAM_USER_IDS?: string;
  AI_PROVIDER?: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_REDIRECT_URI?: string;
  DEFAULT_TIMEZONE?: string;
  DEFAULT_EVENT_DURATION_MIN?: string;
  DEFAULT_WORK_START?: string;
  DEFAULT_WORK_END?: string;
}

/**
 * Parses a comma-separated list of numeric Telegram user IDs into a Set.
 * Convierte una lista separada por comas de IDs numéricos de Telegram en un Set.
 */
export function parseAllowedUserIds(raw?: string): Set<string> {
  if (!raw) return new Set();
  return new Set(
    raw
      .split(',')
      .map((id) => id.trim())
      .filter((id) => id.length > 0),
  );
}

function requireNonEmpty(value: string | undefined, name: string): string {
  const trimmed = value?.trim();
  if (!trimmed) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return trimmed;
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Builds validated application configuration from either Node `process.env` or Worker `env`.
 * Construye y valida la configuración de la aplicación desde `process.env` en Node o `env` en Worker.
 */
export function loadAppConfig(source: EnvSource): AppConfig {
  const rawProvider = (source.AI_PROVIDER ?? 'gemini').trim().toLowerCase();
  if (rawProvider !== 'gemini') {
    throw new Error(`Unsupported AI_PROVIDER "${rawProvider}". Supported: gemini`);
  }

  return {
    telegramBotToken: requireNonEmpty(source.TELEGRAM_BOT_TOKEN, 'TELEGRAM_BOT_TOKEN'),
    telegramWebhookSecret: source.TELEGRAM_WEBHOOK_SECRET?.trim() || undefined,
    allowedTelegramUserIds: parseAllowedUserIds(source.ALLOWED_TELEGRAM_USER_IDS),
    aiProvider: rawProvider,
    geminiApiKey: requireNonEmpty(source.GEMINI_API_KEY, 'GEMINI_API_KEY'),
    geminiModel: source.GEMINI_MODEL?.trim() || 'gemini-3.5-flash',
    googleClientId: requireNonEmpty(source.GOOGLE_CLIENT_ID, 'GOOGLE_CLIENT_ID'),
    googleClientSecret: requireNonEmpty(source.GOOGLE_CLIENT_SECRET, 'GOOGLE_CLIENT_SECRET'),
    googleRedirectUri:
      source.GOOGLE_REDIRECT_URI?.trim() || 'http://localhost:8787/oauth/google/callback',
    defaultTimezone: source.DEFAULT_TIMEZONE?.trim() || 'America/Bogota',
    defaultEventDurationMin: parsePositiveInt(source.DEFAULT_EVENT_DURATION_MIN, 30),
    defaultWorkStart: source.DEFAULT_WORK_START?.trim() || '08:00',
    defaultWorkEnd: source.DEFAULT_WORK_END?.trim() || '18:00',
    maxHistoryMessages: 12,
  };
}
