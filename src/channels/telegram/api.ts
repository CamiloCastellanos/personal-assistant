import { TelegramMediaError } from '../../core/errors.js';

/**
 * Minimal Telegram Bot API client using standard fetch (compatible with Node.js and Cloudflare Workers).
 * Cliente mínimo de Telegram Bot API usando fetch estándar (compatible con Node.js y Cloudflare Workers).
 */

export interface TelegramUser {
  id: number;
  first_name?: string;
  username?: string;
}

export interface TelegramVoice {
  file_id: string;
  duration: number;
  mime_type?: string;
  file_size?: number;
}

export interface TelegramMessage {
  message_id: number;
  from?: TelegramUser;
  chat: { id: number; type: string };
  text?: string;
  voice?: TelegramVoice;
}

export interface TelegramCallbackQuery {
  id: string;
  from: TelegramUser;
  message?: TelegramMessage;
  data?: string;
}

export interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  callback_query?: TelegramCallbackQuery;
}

export interface InlineKeyboardButton {
  text: string;
  callback_data: string;
}

interface TelegramApiResponse<T> {
  ok: boolean;
  result?: T;
  description?: string;
}

/**
 * Encodes raw bytes to Base64 in chunks to avoid call-stack overflow on large audio buffers.
 * Codifica bytes en Base64 por bloques para evitar desbordamiento de pila con audios grandes.
 */
function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export class TelegramClient {
  private readonly baseUrl: string;
  private readonly fileBaseUrl: string;

  constructor(private readonly botToken: string) {
    this.baseUrl = `https://api.telegram.org/bot${botToken}`;
    this.fileBaseUrl = `https://api.telegram.org/file/bot${botToken}`;
  }

  private async call<T>(method: string, body?: Record<string, unknown>): Promise<T> {
    const res = await fetch(`${this.baseUrl}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });

    const data = (await res.json()) as TelegramApiResponse<T>;
    if (!res.ok || !data.ok || data.result === undefined) {
      throw new Error(`Telegram ${method} failed: ${data.description ?? `HTTP ${res.status}`}`);
    }
    return data.result;
  }

  async sendMessage(
    chatId: number,
    text: string,
    inlineKeyboard?: InlineKeyboardButton[][],
  ): Promise<TelegramMessage> {
    return this.call<TelegramMessage>('sendMessage', {
      chat_id: chatId,
      text,
      ...(inlineKeyboard ? { reply_markup: { inline_keyboard: inlineKeyboard } } : {}),
    });
  }

  async editMessageText(chatId: number, messageId: number, text: string): Promise<void> {
    await this.call('editMessageText', {
      chat_id: chatId,
      message_id: messageId,
      text,
    });
  }

  async answerCallbackQuery(callbackQueryId: string, text?: string): Promise<void> {
    await this.call('answerCallbackQuery', {
      callback_query_id: callbackQueryId,
      ...(text ? { text } : {}),
    });
  }

  async sendChatAction(chatId: number, action: 'typing'): Promise<void> {
    await this.call('sendChatAction', {
      chat_id: chatId,
      action,
    });
  }

  async downloadFileAsBase64(fileId: string): Promise<string> {
    try {
      const fileInfo = await this.call<{ file_path?: string }>('getFile', { file_id: fileId });
      if (!fileInfo.file_path) {
        throw new TelegramMediaError('Telegram getFile did not return a file_path.');
      }

      const res = await fetch(`${this.fileBaseUrl}/${fileInfo.file_path}`);
      if (!res.ok) {
        throw new TelegramMediaError(`Telegram file download failed: HTTP ${res.status}`);
      }

      const buffer = new Uint8Array(await res.arrayBuffer());
      return bytesToBase64(buffer);
    } catch (error) {
      if (error instanceof TelegramMediaError) throw error;
      const detail = error instanceof Error ? error.message : 'Network error';
      throw new TelegramMediaError(detail);
    }
  }

  async getUpdates(offset?: number, timeoutSec = 30): Promise<TelegramUpdate[]> {
    return this.call<TelegramUpdate[]>('getUpdates', {
      offset,
      timeout: timeoutSec,
      allowed_updates: ['message', 'callback_query'],
    });
  }

  async deleteWebhook(): Promise<void> {
    await this.call('deleteWebhook', { drop_pending_updates: false });
  }
}
