export interface UserProfile {
  telegramId: string;
  name: string | null;
  timezone: string;
  defaultDurationMin: number;
  workStart: string;
  workEnd: string;
  createdAt: string;
  updatedAt: string;
}

export interface OAuthTokenRecord {
  userId: string;
  provider: 'google';
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number;
  updatedAt: string;
}

export type MessageRole = 'user' | 'assistant';

export interface ConversationMessage {
  id: number;
  userId: string;
  role: MessageRole;
  content: string;
  createdAt: string;
}

export type PendingActionType = 'create_event' | 'update_event' | 'delete_event';
export type PendingActionStatus = 'pending' | 'confirmed' | 'cancelled' | 'expired';

export interface PendingAction {
  id: string;
  userId: string;
  actionType: PendingActionType;
  payloadJson: string;
  summaryText: string;
  status: PendingActionStatus;
  createdAt: string;
  expiresAt: string;
}

export interface StorageProvider {
  getUser(telegramId: string): Promise<UserProfile | null>;
  upsertUser(profile: UserProfile): Promise<void>;

  getOAuthToken(userId: string, provider: 'google'): Promise<OAuthTokenRecord | null>;
  saveOAuthToken(record: OAuthTokenRecord): Promise<void>;
  deleteOAuthToken(userId: string, provider: 'google'): Promise<void>;

  appendMessage(
    userId: string,
    role: MessageRole,
    content: string,
    maxMessages: number,
  ): Promise<void>;
  getRecentMessages(userId: string, limit: number): Promise<ConversationMessage[]>;
  clearMessages(userId: string): Promise<void>;

  createPendingAction(action: PendingAction): Promise<void>;
  getPendingAction(id: string): Promise<PendingAction | null>;
  updatePendingActionStatus(id: string, status: PendingActionStatus): Promise<void>;
  expireOldPendingActions(userId: string, nowIso: string): Promise<void>;
}
