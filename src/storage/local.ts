import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type {
  ConversationMessage,
  MessageRole,
  OAuthTokenRecord,
  PendingAction,
  PendingActionStatus,
  StorageProvider,
  UserProfile,
} from './types.js';

interface LocalDatabaseSnapshot {
  users: Record<string, UserProfile>;
  oauthTokens: Record<string, OAuthTokenRecord>;
  messages: ConversationMessage[];
  pendingActions: Record<string, PendingAction>;
  nextMessageId: number;
}

const EMPTY_SNAPSHOT: LocalDatabaseSnapshot = {
  users: {},
  oauthTokens: {},
  messages: [],
  pendingActions: {},
  nextMessageId: 1,
};

/**
 * Local JSON-backed StorageProvider for running and testing on a PC without native SQLite bindings.
 * StorageProvider local basado en archivo JSON para ejecutar y probar en PC sin binarios nativos de SQLite.
 */
export class LocalFileStorage implements StorageProvider {
  constructor(private readonly filePath: string) {}

  private async load(): Promise<LocalDatabaseSnapshot> {
    try {
      const raw = await readFile(this.filePath, 'utf8');
      return JSON.parse(raw) as LocalDatabaseSnapshot;
    } catch {
      return structuredClone(EMPTY_SNAPSHOT);
    }
  }

  private async persist(data: LocalDatabaseSnapshot): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });
    await writeFile(this.filePath, JSON.stringify(data, null, 2), 'utf8');
  }

  async getUser(telegramId: string): Promise<UserProfile | null> {
    const db = await this.load();
    return db.users[telegramId] ?? null;
  }

  async upsertUser(profile: UserProfile): Promise<void> {
    const db = await this.load();
    db.users[profile.telegramId] = profile;
    await this.persist(db);
  }

  async getOAuthToken(userId: string, provider: 'google'): Promise<OAuthTokenRecord | null> {
    const db = await this.load();
    return db.oauthTokens[`${userId}:${provider}`] ?? null;
  }

  async saveOAuthToken(record: OAuthTokenRecord): Promise<void> {
    const db = await this.load();
    const key = `${record.userId}:${record.provider}`;
    const existing = db.oauthTokens[key];
    db.oauthTokens[key] = {
      ...record,
      refreshToken: record.refreshToken ?? existing?.refreshToken ?? null,
    };
    await this.persist(db);
  }

  async deleteOAuthToken(userId: string, provider: 'google'): Promise<void> {
    const db = await this.load();
    delete db.oauthTokens[`${userId}:${provider}`];
    await this.persist(db);
  }

  async appendMessage(
    userId: string,
    role: MessageRole,
    content: string,
    maxMessages: number,
  ): Promise<void> {
    const db = await this.load();
    db.messages.push({
      id: db.nextMessageId++,
      userId,
      role,
      content,
      createdAt: new Date().toISOString(),
    });

    const userMessages = db.messages.filter((m) => m.userId === userId);
    if (userMessages.length > maxMessages) {
      const keepIds = new Set(userMessages.slice(-maxMessages).map((m) => m.id));
      db.messages = db.messages.filter((m) => m.userId !== userId || keepIds.has(m.id));
    }
    await this.persist(db);
  }

  async getRecentMessages(userId: string, limit: number): Promise<ConversationMessage[]> {
    const db = await this.load();
    return db.messages.filter((m) => m.userId === userId).slice(-limit);
  }

  async clearMessages(userId: string): Promise<void> {
    const db = await this.load();
    db.messages = db.messages.filter((m) => m.userId !== userId);
    await this.persist(db);
  }

  async createPendingAction(action: PendingAction): Promise<void> {
    const db = await this.load();
    db.pendingActions[action.id] = action;
    await this.persist(db);
  }

  async getPendingAction(id: string): Promise<PendingAction | null> {
    const db = await this.load();
    return db.pendingActions[id] ?? null;
  }

  async updatePendingActionStatus(id: string, status: PendingActionStatus): Promise<void> {
    const db = await this.load();
    const action = db.pendingActions[id];
    if (action) {
      action.status = status;
      await this.persist(db);
    }
  }

  async expireOldPendingActions(userId: string, nowIso: string): Promise<void> {
    const db = await this.load();
    let changed = false;
    for (const action of Object.values(db.pendingActions)) {
      if (action.userId === userId && action.status === 'pending' && action.expiresAt <= nowIso) {
        action.status = 'expired';
        changed = true;
      }
    }
    if (changed) {
      await this.persist(db);
    }
  }
}
