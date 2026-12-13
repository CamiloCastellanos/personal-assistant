import 'dotenv/config';
import { createServer } from 'node:http';
import { loadAppConfig } from '../../config/env.js';
import { AssistantOrchestrator } from '../../core/assistant.js';
import { createAIProvider } from '../../providers/ai/factory.js';
import { GoogleCalendarProvider } from '../../providers/calendar/google.js';
import { LocalFileStorage } from '../../storage/local.js';
import { TelegramClient } from './api.js';
import { handleTelegramUpdate } from './handler.js';
import { handleGoogleOAuthCallback } from './oauth-http.js';

/**
 * Local PC entry point using Telegram long polling and a lightweight HTTP server for OAuth callbacks.
 * Punto de entrada local en PC usando long polling de Telegram y un servidor HTTP ligero para callbacks OAuth.
 */
async function main(): Promise<void> {
  const config = loadAppConfig(process.env);
  if (config.allowedTelegramUserIds.size === 0) {
    console.warn(
      '[warn] ALLOWED_TELEGRAM_USER_IDS is empty; all incoming Telegram messages will be ignored.',
    );
  }

  const dbPath = process.env.LOCAL_DB_PATH?.trim() || './data/local-db.json';
  const oauthPort = Number.parseInt(process.env.LOCAL_OAUTH_PORT ?? '8787', 10) || 8787;

  const storage = new LocalFileStorage(dbPath);
  const ai = createAIProvider(config);
  const calendar = new GoogleCalendarProvider(config, storage);
  const assistant = new AssistantOrchestrator(config, storage, ai, calendar);
  const telegram = new TelegramClient(config.telegramBotToken);

  // Start local OAuth callback server / Inicia el servidor local para recibir el callback OAuth.
  const server = createServer(async (req, res) => {
    const reqUrl = new URL(req.url ?? '/', `http://localhost:${oauthPort}`);
    if (reqUrl.pathname === '/oauth/google/callback') {
      const response = await handleGoogleOAuthCallback(reqUrl, config, storage);
      res.writeHead(response.status, {
        'Content-Type': response.headers.get('Content-Type') ?? 'text/html; charset=utf-8',
      });
      res.end(await response.text());
      return;
    }

    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Asistente Personal (local dev) OK');
  });

  server.listen(oauthPort, '127.0.0.1', () => {
    console.log(`[oauth] Listening on http://localhost:${oauthPort}/oauth/google/callback`);
  });

  // Ensure no webhook blocks getUpdates / Asegura que ningún webhook previo bloquee getUpdates.
  await telegram.deleteWebhook();
  console.log(`[telegram] Long polling started using AI provider "${ai.name}" (${config.geminiModel}).`);

  let stopping = false;
  const shutdown = (): void => {
    if (stopping) return;
    stopping = true;
    console.log('\n[shutdown] Stopping local assistant...');
    server.close();
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  let offset: number | undefined;
  while (!stopping) {
    try {
      const updates = await telegram.getUpdates(offset, 25);
      for (const update of updates) {
        offset = update.update_id + 1;
        await handleTelegramUpdate(update, config, telegram, assistant);
      }
    } catch (error) {
      if (!stopping) {
        console.error('[polling] Error fetching updates:', error);
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    }
  }
}

main().catch((error) => {
  console.error('[fatal]', error);
  process.exit(1);
});
