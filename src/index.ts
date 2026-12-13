import { TelegramClient, type TelegramUpdate } from './channels/telegram/api.js';
import { handleTelegramUpdate } from './channels/telegram/handler.js';
import { handleGoogleOAuthCallback } from './channels/telegram/oauth-http.js';
import { loadAppConfig, type EnvSource } from './config/env.js';
import { AssistantOrchestrator } from './core/assistant.js';
import { createAIProvider } from './providers/ai/factory.js';
import { GoogleCalendarProvider } from './providers/calendar/google.js';
import { D1Storage } from './storage/d1.js';

export interface WorkerEnv extends EnvSource {
  DB: D1Database;
}

/**
 * Cloudflare Worker entry point handling health checks, Google OAuth callbacks, and Telegram webhooks.
 * Punto de entrada de Cloudflare Worker para health checks, callbacks OAuth de Google y webhooks de Telegram.
 */
export default {
  async fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'GET' && url.pathname === '/health') {
      return new Response('ok', { status: 200 });
    }

    const config = loadAppConfig(env);
    const storage = new D1Storage(env.DB);

    if (request.method === 'GET' && url.pathname === '/oauth/google/callback') {
      return handleGoogleOAuthCallback(url, config, storage);
    }

    if (request.method === 'POST' && url.pathname === '/webhook/telegram') {
      // Validate Telegram webhook secret token when configured / Valida el secreto del webhook de Telegram si está configurado.
      if (config.telegramWebhookSecret) {
        const incomingSecret = request.headers.get('X-Telegram-Bot-Api-Secret-Token');
        if (incomingSecret !== config.telegramWebhookSecret) {
          return new Response('Forbidden', { status: 403 });
        }
      }

      const update = (await request.json()) as TelegramUpdate;
      const ai = createAIProvider(config);
      const calendar = new GoogleCalendarProvider(config, storage);
      const assistant = new AssistantOrchestrator(config, storage, ai, calendar);
      const telegram = new TelegramClient(config.telegramBotToken);

      // Process asynchronously so Telegram receives 200 OK immediately / Procesa en segundo plano para responder 200 OK de inmediato a Telegram.
      ctx.waitUntil(
        handleTelegramUpdate(update, config, telegram, assistant).catch((error) => {
          console.error('[worker] Failed processing Telegram update:', error);
        }),
      );

      return new Response('ok', { status: 200 });
    }

    return new Response('Not Found', { status: 404 });
  },
};
