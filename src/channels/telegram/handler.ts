import type { AppConfig } from '../../config/env.js';
import type { AssistantOrchestrator } from '../../core/assistant.js';
import { formatErrorForUser } from '../../core/errors.js';
import type { TelegramClient, TelegramUpdate } from './api.js';

const MAX_AUDIO_BYTES = 10 * 1024 * 1024; // 10 MB safety limit / Límite de seguridad de 10 MB

/**
 * Checks whether a Telegram user ID is explicitly permitted.
 * Verifica si un ID de usuario de Telegram está autorizado explícitamente.
 */
export function isAuthorizedTelegramUser(userId: string, config: AppConfig): boolean {
  return config.allowedTelegramUserIds.has(userId);
}

/**
 * Processes an incoming Telegram update (text, voice note, or confirmation button callback).
 * Procesa una actualización entrante de Telegram (texto, nota de voz o botón de confirmación).
 */
export async function handleTelegramUpdate(
  update: TelegramUpdate,
  config: AppConfig,
  telegram: TelegramClient,
  assistant: AssistantOrchestrator,
): Promise<void> {
  if (update.callback_query) {
    const query = update.callback_query;
    const userId = String(query.from.id);
    if (!isAuthorizedTelegramUser(userId, config)) {
      console.warn(`[auth] Ignored unauthorized callback from Telegram user ${userId}`);
      return;
    }

    const data = query.data ?? '';
    const [decision, actionId] = data.split(':', 2);
    if ((decision !== 'confirm' && decision !== 'cancel') || !actionId) {
      await telegram.answerCallbackQuery(query.id, 'Acción no reconocida.');
      return;
    }

    try {
      const resultText = await assistant.handleCallbackDecision(userId, decision, actionId);
      await telegram.answerCallbackQuery(query.id);

      if (query.message) {
        await telegram.editMessageText(query.message.chat.id, query.message.message_id, resultText);
      }
    } catch (error) {
      console.error('[telegram] Error handling callback:', error);
      const userMessage = formatErrorForUser(error);
      await telegram.answerCallbackQuery(query.id, 'Ocurrió un error.').catch(() => undefined);
      if (query.message) {
        await telegram.sendMessage(query.message.chat.id, userMessage).catch(() => undefined);
      }
    }
    return;
  }

  const message = update.message;
  if (!message || !message.from) return;

  const userId = String(message.from.id);
  if (!isAuthorizedTelegramUser(userId, config)) {
    console.warn(`[auth] Ignored unauthorized message from Telegram user ${userId}`);
    return;
  }

  // Only process private 1-to-1 chats in Phase 1 / En Fase 1 solo atiende chats privados 1-a-1.
  if (message.chat.type !== 'private') {
    return;
  }

  try {
    // Typing indicator is best-effort; never fail the turn if Telegram briefly rejects it.
    // El indicador de escritura es opcional; nunca debe abortar el turno si Telegram falla brevemente.
    await telegram.sendChatAction(message.chat.id, 'typing').catch(() => undefined);

    let audio: { mimeType: string; base64: string } | undefined;

    if (message.voice) {
      if (message.voice.file_size && message.voice.file_size > MAX_AUDIO_BYTES) {
        await telegram.sendMessage(
          message.chat.id,
          'El audio es demasiado pesado. ¿Podrías enviarme una nota de voz más corta?',
        );
        return;
      }

      const base64 = await telegram.downloadFileAsBase64(message.voice.file_id);
      audio = {
        mimeType: message.voice.mime_type ?? 'audio/ogg',
        base64,
      };
    }

    const reply = await assistant.handleMessage({
      telegramId: userId,
      name: message.from.first_name ?? null,
      text: message.text,
      audio,
    });

    if (reply.pendingAction) {
      const fullText = `${reply.text}\n\n${reply.pendingAction.summaryText}`;
      await telegram.sendMessage(message.chat.id, fullText, [
        [
          { text: '✅ Confirmar', callback_data: `confirm:${reply.pendingAction.id}` },
          { text: '❌ Cancelar', callback_data: `cancel:${reply.pendingAction.id}` },
        ],
      ]);
      return;
    }

    await telegram.sendMessage(message.chat.id, reply.text);
  } catch (error) {
    console.error('[telegram] Error handling update:', error);
    await telegram.sendMessage(message.chat.id, formatErrorForUser(error));
  }
}
