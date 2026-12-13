import { StorageConnectionError } from '../core/errors.js';
import type {
  ConversationMessage,
  MessageRole,
  OAuthTokenRecord,
  PendingAction,
  PendingActionStatus,
  PendingActionType,
  StorageProvider,
  UserProfile,
} from './types.js';

interface UserRow {
  telegram_id: string;
  name: string | null;
  timezone: string;
  default_duration_min: number;
  work_start: string;
  work_end: string;
  created_at: string;
  updated_at: string;
}

interface OAuthTokenRow {
  user_id: string;
  provider: 'google';
  access_token: string;
  refresh_token: string | null;
  expires_at: number;
  updated_at: string;
}

interface MessageRow {
  id: number;
  user_id: string;
  role: MessageRole;
  content: string;
  created_at: string;
}

interface PendingActionRow {
  id: string;
  user_id: string;
  action_type: PendingActionType;
  payload_json: string;
  summary_text: string;
  status: PendingActionStatus;
  created_at: string;
  expires_at: string;
}

/**
 * Cloudflare D1 implementation of StorageProvider.
 * Implementación de StorageProvider sobre Cloudflare D1.
 */
export class D1Storage implements StorageProvider {
  constructor(private readonly db: D1Database) {}

  private async runD1<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'D1 error';
      throw new StorageConnectionError('Cloudflare D1', detail);
    }
  }

  async getUser(telegramId: string): Promise<UserProfile | null> {
    const row = await this.runD1(() =>
      this.db
        .prepare(
          `SELECT telegram_id, name, timezone, default_duration_min, work_start, work_end, created_at, updated_at
           FROM users WHERE telegram_id = ?`,
        )
        .bind(telegramId)
        .first<UserRow>(),
    );

    if (!row) return null;
    return {
      telegramId: row.telegram_id,
      name: row.name,
      timezone: row.timezone,
      defaultDurationMin: row.default_duration_min,
      workStart: row.work_start,
      workEnd: row.work_end,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async upsertUser(profile: UserProfile): Promise<void> {
    await this.runD1(() =>
      this.db
        .prepare(
          `INSERT INTO users (telegram_id, name, timezone, default_duration_min, work_start, work_end, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(telegram_id) DO UPDATE SET
             name = excluded.name,
             timezone = excluded.timezone,
             default_duration_min = excluded.default_duration_min,
             work_start = excluded.work_start,
             work_end = excluded.work_end,
             updated_at = excluded.updated_at`,
        )
        .bind(
          profile.telegramId,
          profile.name,
          profile.timezone,
          profile.defaultDurationMin,
          profile.workStart,
          profile.workEnd,
          profile.createdAt,
          profile.updatedAt,
        )
        .run(),
    );
  }

  async getOAuthToken(userId: string, provider: 'google'): Promise<OAuthTokenRecord | null> {
    const row = await this.runD1(() =>
      this.db
        .prepare(
          `SELECT user_id, provider, access_token, refresh_token, expires_at, updated_at
           FROM oauth_tokens WHERE user_id = ? AND provider = ?`,
        )
        .bind(userId, provider)
        .first<OAuthTokenRow>(),
    );

    if (!row) return null;
    return {
      userId: row.user_id,
      provider: row.provider,
      accessToken: row.access_token,
      refreshToken: row.refresh_token,
      expiresAt: row.expires_at,
      updatedAt: row.updated_at,
    };
  }

  async saveOAuthToken(record: OAuthTokenRecord): Promise<void> {
    await this.runD1(() =>
      this.db
        .prepare(
          `INSERT INTO oauth_tokens (user_id, provider, access_token, refresh_token, expires_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(user_id, provider) DO UPDATE SET
             access_token = excluded.access_token,
             refresh_token = COALESCE(excluded.refresh_token, oauth_tokens.refresh_token),
             expires_at = excluded.expires_at,
             updated_at = excluded.updated_at`,
        )
        .bind(
          record.userId,
          record.provider,
          record.accessToken,
          record.refreshToken,
          record.expiresAt,
          record.updatedAt,
        )
        .run(),
    );
  }

  async deleteOAuthToken(userId: string, provider: 'google'): Promise<void> {
    await this.runD1(() =>
      this.db
        .prepare(`DELETE FROM oauth_tokens WHERE user_id = ? AND provider = ?`)
        .bind(userId, provider)
        .run(),
    );
  }

  async appendMessage(
    userId: string,
    role: MessageRole,
    content: string,
    maxMessages: number,
  ): Promise<void> {
    const now = new Date().toISOString();
    await this.runD1(async () => {
      await this.db
        .prepare(
          `INSERT INTO conversation_messages (user_id, role, content, created_at)
           VALUES (?, ?, ?, ?)`,
        )
        .bind(userId, role, content, now)
        .run();

      // Trim older history to keep short-term memory bounded.
      // Recorta el historial antiguo para mantener acotada la memoria de corto plazo.
      await this.db
        .prepare(
          `DELETE FROM conversation_messages
           WHERE user_id = ?
             AND id NOT IN (
               SELECT id FROM conversation_messages
               WHERE user_id = ?
               ORDER BY id DESC
               LIMIT ?
             )`,
        )
        .bind(userId, userId, maxMessages)
        .run();
    });
  }

  async getRecentMessages(userId: string, limit: number): Promise<ConversationMessage[]> {
    const result = await this.runD1(() =>
      this.db
        .prepare(
          `SELECT id, user_id, role, content, created_at
           FROM conversation_messages
           WHERE user_id = ?
           ORDER BY id DESC
           LIMIT ?`,
        )
        .bind(userId, limit)
        .all<MessageRow>(),
    );

    return result.results.reverse().map((row) => ({
      id: row.id,
      userId: row.user_id,
      role: row.role,
      content: row.content,
      createdAt: row.created_at,
    }));
  }

  async clearMessages(userId: string): Promise<void> {
    await this.runD1(() =>
      this.db
        .prepare(`DELETE FROM conversation_messages WHERE user_id = ?`)
        .bind(userId)
        .run(),
    );
  }

  async createPendingAction(action: PendingAction): Promise<void> {
    await this.runD1(() =>
      this.db
        .prepare(
          `INSERT INTO pending_actions (id, user_id, action_type, payload_json, summary_text, status, created_at, expires_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          action.id,
          action.userId,
          action.actionType,
          action.payloadJson,
          action.summaryText,
          action.status,
          action.createdAt,
          action.expiresAt,
        )
        .run(),
    );
  }

  async getPendingAction(id: string): Promise<PendingAction | null> {
    const row = await this.runD1(() =>
      this.db
        .prepare(
          `SELECT id, user_id, action_type, payload_json, summary_text, status, created_at, expires_at
           FROM pending_actions WHERE id = ?`,
        )
        .bind(id)
        .first<PendingActionRow>(),
    );

    if (!row) return null;
    return {
      id: row.id,
      userId: row.user_id,
      actionType: row.action_type,
      payloadJson: row.payload_json,
      summaryText: row.summary_text,
      status: row.status,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
    };
  }

  async updatePendingActionStatus(id: string, status: PendingActionStatus): Promise<void> {
    await this.runD1(() =>
      this.db
        .prepare(`UPDATE pending_actions SET status = ? WHERE id = ?`)
        .bind(status, id)
        .run(),
    );
  }

  async expireOldPendingActions(userId: string, nowIso: string): Promise<void> {
    await this.runD1(() =>
      this.db
        .prepare(
          `UPDATE pending_actions
           SET status = 'expired'
           WHERE user_id = ? AND status = 'pending' AND expires_at <= ?`,
        )
        .bind(userId, nowIso)
        .run(),
    );
  }
}
