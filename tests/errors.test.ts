import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TelegramClient, TelegramUpdate } from '../src/channels/telegram/api.js';
import { handleTelegramUpdate } from '../src/channels/telegram/handler.js';
import { loadAppConfig } from '../src/config/env.js';
import type { AssistantOrchestrator } from '../src/core/assistant.js';
import {
  AIProviderError,
  AIQuotaExceededError,
  CalendarConnectionError,
  StorageConnectionError,
  TelegramMediaError,
  formatErrorForUser,
} from '../src/core/errors.js';
import { GeminiProvider } from '../src/providers/ai/gemini.js';
import { GoogleCalendarProvider } from '../src/providers/calendar/google.js';
import type { StorageProvider } from '../src/storage/types.js';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

describe('Error classification and user-friendly reporting / Clasificación de errores y avisos al usuario', () => {
  it('throws AIQuotaExceededError when Gemini returns HTTP 429 / lanza AIQuotaExceededError cuando Gemini devuelve 429', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded for quota metric' },
        }),
        { status: 429, headers: { 'Content-Type': 'application/json' } },
      ),
    ) as typeof fetch;

    const gemini = new GeminiProvider('fake-key', 'gemini-3.5-flash');
    await expect(
      gemini.generate({
        systemPrompt: 'sys',
        messages: [{ role: 'user', content: 'hola' }],
        tools: [],
      }),
    ).rejects.toBeInstanceOf(AIQuotaExceededError);
  });

  it('throws AIProviderError(AI_CONNECTION_ERROR) when Gemini fetch fails / lanza error de conexión si falla fetch a Gemini', async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new TypeError('fetch failed')) as typeof fetch;

    const gemini = new GeminiProvider('fake-key', 'gemini-3.5-flash');
    await expect(
      gemini.generate({
        systemPrompt: 'sys',
        messages: [{ role: 'user', content: 'hola' }],
        tools: [],
      }),
    ).rejects.toMatchObject({ code: 'AI_CONNECTION_ERROR', service: 'gemini' });
  });

  it('throws CalendarConnectionError when Google Calendar network fails / identifica fallo de conexión con Google Calendar', async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new TypeError('network error')) as typeof fetch;

    const config = loadAppConfig({
      TELEGRAM_BOT_TOKEN: 't',
      ALLOWED_TELEGRAM_USER_IDS: '123',
      GEMINI_API_KEY: 'g',
      GOOGLE_CLIENT_ID: 'cid',
      GOOGLE_CLIENT_SECRET: 'sec',
    });

    const mockStorage = {
      getOAuthToken: async () => ({
        userId: '123',
        provider: 'google' as const,
        accessToken: 'valid-token',
        refreshToken: 'refresh',
        expiresAt: Date.now() + 3600_000,
        updatedAt: new Date().toISOString(),
      }),
    } as unknown as StorageProvider;

    const calendar = new GoogleCalendarProvider(config, mockStorage);
    await expect(
      calendar.listEvents('123', '2026-12-13T00:00:00-05:00', '2026-12-13T23:59:59-05:00'),
    ).rejects.toBeInstanceOf(CalendarConnectionError);
  });

  it('notifies the Telegram user which connection failed / avisa al usuario de Telegram qué conexión falló', async () => {
    const sentMessages: string[] = [];
    const mockTelegram = {
      sendChatAction: vi.fn().mockResolvedValue(undefined),
      sendMessage: vi.fn(async (_chatId: number, text: string) => {
        sentMessages.push(text);
        return { message_id: 1, chat: { id: 1, type: 'private' } };
      }),
      downloadFileAsBase64: vi.fn(),
    } as unknown as TelegramClient;

    const config = loadAppConfig({
      TELEGRAM_BOT_TOKEN: 't',
      ALLOWED_TELEGRAM_USER_IDS: '999',
      GEMINI_API_KEY: 'g',
      GOOGLE_CLIENT_ID: 'cid',
      GOOGLE_CLIENT_SECRET: 'sec',
    });

    const update: TelegramUpdate = {
      update_id: 1,
      message: {
        message_id: 10,
        from: { id: 999, first_name: 'Camilo' },
        chat: { id: 999, type: 'private' },
        text: '¿Qué tengo hoy?',
      },
    };

    const quotaOrchestrator = {
      handleMessage: vi.fn().mockRejectedValue(new AIQuotaExceededError('gemini')),
    } as unknown as AssistantOrchestrator;

    await handleTelegramUpdate(update, config, mockTelegram, quotaOrchestrator);
    expect(sentMessages[0]).toContain('agotaron los tokens');

    const calendarFailOrchestrator = {
      handleMessage: vi
        .fn()
        .mockRejectedValue(new CalendarConnectionError('CALENDAR_CONNECTION_ERROR')),
    } as unknown as AssistantOrchestrator;

    await handleTelegramUpdate(update, config, mockTelegram, calendarFailOrchestrator);
    expect(sentMessages[1]).toContain('Google Calendar');
  });

  it('formats storage and telegram media errors clearly / formatea errores de base de datos y audio', () => {
    expect(formatErrorForUser(new StorageConnectionError('Cloudflare D1'))).toContain(
      'Cloudflare D1',
    );
    expect(formatErrorForUser(new TelegramMediaError())).toContain('Telegram');
    expect(formatErrorForUser(new AIProviderError('AI_AUTH_ERROR', 'gemini'))).toContain(
      'autenticación con la IA',
    );
  });
});
