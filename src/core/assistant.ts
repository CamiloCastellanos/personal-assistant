import type { AppConfig } from '../config/env.js';
import type { AIMessage, AIProvider, ToolCall } from '../providers/ai/types.js';
import { computeFreeSlots } from '../providers/calendar/google.js';
import { buildGoogleAuthUrl, CalendarAuthRequiredError } from '../providers/calendar/oauth.js';
import type { CalendarProvider } from '../providers/calendar/types.js';
import type {
  PendingAction,
  PendingActionType,
  StorageProvider,
  UserProfile,
} from '../storage/types.js';
import { buildSystemPrompt, sanitizeTelegramPlainText } from './prompt.js';
import {
  addMinutesIso,
  buildPendingSummary,
  CALENDAR_TOOLS,
  executePendingCalendarAction,
  type CreateEventPayload,
  type DeleteEventPayload,
  type UpdateEventPayload,
} from './tools.js';

const MAX_TOOL_ROUNDS = 5;
const PENDING_TTL_MS = 15 * 60_000;

export interface AssistantReply {
  text: string;
  pendingAction?: PendingAction;
}

export interface IncomingUserInput {
  telegramId: string;
  name: string | null;
  text?: string;
  audio?: {
    mimeType: string;
    base64: string;
  };
}

/**
 * Coordinates user state, short-term memory, AI tool-calling, and explicit action confirmation.
 * Coordina el estado del usuario, la memoria a corto plazo, el uso de herramientas IA y la confirmación explícita de acciones.
 */
export class AssistantOrchestrator {
  constructor(
    private readonly config: AppConfig,
    private readonly storage: StorageProvider,
    private readonly ai: AIProvider,
    private readonly calendar: CalendarProvider,
  ) {}

  async ensureUser(telegramId: string, name: string | null): Promise<UserProfile> {
    const existing = await this.storage.getUser(telegramId);
    if (existing) return existing;

    const now = new Date().toISOString();
    const profile: UserProfile = {
      telegramId,
      name,
      timezone: this.config.defaultTimezone,
      defaultDurationMin: this.config.defaultEventDurationMin,
      workStart: this.config.defaultWorkStart,
      workEnd: this.config.defaultWorkEnd,
      createdAt: now,
      updatedAt: now,
    };
    await this.storage.upsertUser(profile);
    return profile;
  }

  async handleMessage(input: IncomingUserInput): Promise<AssistantReply> {
    const user = await this.ensureUser(input.telegramId, input.name);
    const trimmed = input.text?.trim() ?? '';

    if (trimmed.startsWith('/')) {
      return this.handleCommand(user, trimmed);
    }

    if (!trimmed && !input.audio) {
      return {
        text: 'Por ahora puedo ayudarte con mensajes de texto y notas de voz para gestionar tu Google Calendar.',
      };
    }

    await this.storage.expireOldPendingActions(user.telegramId, new Date().toISOString());

    const history = await this.storage.getRecentMessages(
      user.telegramId,
      this.config.maxHistoryMessages,
    );

    const messages: AIMessage[] = history.map((msg) => ({
      role: msg.role,
      content: msg.content,
    }));

    messages.push({
      role: 'user',
      content:
        trimmed ||
        (input.audio
          ? 'Escucha esta nota de voz y responde o usa las herramientas necesarias.'
          : ''),
      audio: input.audio,
    });

    const systemPrompt = buildSystemPrompt(user);
    let createdPending: PendingAction | undefined;

    try {
      for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
        const response = await this.ai.generate({
          systemPrompt,
          messages,
          tools: CALENDAR_TOOLS,
        });

        if (response.toolCalls.length === 0) {
          const rawReply =
            response.text ||
            (createdPending
              ? 'Por favor revisa la propuesta de abajo y confirma si deseas aplicarla.'
              : 'Listo, ¿en qué más te ayudo con tu calendario?');
          const replyText = sanitizeTelegramPlainText(rawReply);

          await this.persistTurn(
            user.telegramId,
            trimmed || '[Nota de voz]',
            replyText,
          );

          return {
            text: replyText,
            pendingAction: createdPending,
          };
        }

        messages.push({
          role: 'assistant',
          content: response.text || undefined,
          toolCalls: response.toolCalls,
        });

        for (const call of response.toolCalls) {
          const outcome = await this.executeToolCall(user, call);
          if (outcome.pendingAction) {
            createdPending = outcome.pendingAction;
          }
          messages.push({
            role: 'tool',
            toolResult: {
              id: call.id,
              name: call.name,
              result: outcome.result,
            },
          });
        }
      }

      const fallback =
        'Me tomó demasiados pasos procesar esa solicitud. ¿Podrías indicármela de nuevo en una frase más directa?';
      return { text: fallback, pendingAction: createdPending };
    } catch (error) {
      if (error instanceof CalendarAuthRequiredError) {
        const authUrl = buildGoogleAuthUrl(this.config, user.telegramId);
        return {
          text: `${error.message}\n\nPara conectar tu Google Calendar, abre este enlace e inicia sesión:\n${authUrl}`,
        };
      }
      throw error;
    }
  }

  async handleCallbackDecision(
    telegramId: string,
    decision: 'confirm' | 'cancel',
    actionId: string,
  ): Promise<string> {
    const user = await this.ensureUser(telegramId, null);
    const action = await this.storage.getPendingAction(actionId);

    if (!action || action.userId !== telegramId) {
      return 'No encontré esa solicitud pendiente.';
    }

    if (action.status !== 'pending') {
      return `Esta acción ya fue procesada (${action.status}).`;
    }

    if (Date.parse(action.expiresAt) <= Date.now()) {
      await this.storage.updatePendingActionStatus(action.id, 'expired');
      return 'Esta confirmación expiró (han pasado más de 15 minutos). Pídeme la acción de nuevo cuando quieras.';
    }

    if (decision === 'cancel') {
      await this.storage.updatePendingActionStatus(action.id, 'cancelled');
      await this.storage.appendMessage(
        user.telegramId,
        'assistant',
        'Acción cancelada por el usuario.',
        this.config.maxHistoryMessages,
      );
      return '❌ Acción cancelada. No hice ningún cambio en tu calendario.';
    }

    try {
      const resultText = await executePendingCalendarAction(action, this.calendar, user);
      await this.storage.updatePendingActionStatus(action.id, 'confirmed');
      await this.storage.appendMessage(
        user.telegramId,
        'assistant',
        resultText,
        this.config.maxHistoryMessages,
      );
      return resultText;
    } catch (error) {
      if (error instanceof CalendarAuthRequiredError) {
        const authUrl = buildGoogleAuthUrl(this.config, user.telegramId);
        return `${error.message}\n\nVuelve a autorizar aquí y luego intenta de nuevo:\n${authUrl}`;
      }
      const message = error instanceof Error ? error.message : 'Error desconocido';
      return `No pude completar la acción en Google Calendar: ${message}`;
    }
  }

  private async handleCommand(user: UserProfile, commandText: string): Promise<AssistantReply> {
    const command = commandText.split(/\s+/)[0]?.toLowerCase();

    if (command === '/start' || command === '/help') {
      const token = await this.storage.getOAuthToken(user.telegramId, 'google');
      const statusLine = token
        ? 'Tu Google Calendar ya está conectado.'
        : 'Para empezar, conecta tu Google Calendar usando /conectar.';

      return {
        text: [
          `¡Hola${user.name ? ` ${user.name}` : ''}! Soy tu asistente personal para Google Calendar.`,
          statusLine,
          '',
          'Puedes escribirme o enviarme notas de voz, por ejemplo:',
          '• "¿Qué tengo hoy en mi agenda?"',
          '• "Agéndame cita médica mañana a las 3 pm"',
          '• "Busca un espacio libre el viernes en la mañana"',
          '• "Mueve la reunión de las 10 para las 2 pm"',
          '',
          'Comandos: /conectar · /estado · /limpiar · /help',
        ].join('\n'),
      };
    }

    if (command === '/conectar') {
      const authUrl = buildGoogleAuthUrl(this.config, user.telegramId);
      return {
        text: `Abre este enlace en tu navegador para autorizar tu Google Calendar:\n${authUrl}`,
      };
    }

    if (command === '/estado') {
      const token = await this.storage.getOAuthToken(user.telegramId, 'google');
      return {
        text: [
          `Estado del asistente:`,
          `- Google Calendar: ${token ? 'Conectado ✅' : 'Sin conectar (usa /conectar)'}`,
          `- Proveedor IA: ${this.ai.name} (${this.config.geminiModel})`,
          `- Zona horaria: ${user.timezone}`,
          `- Duración por defecto: ${user.defaultDurationMin} min`,
          `- Horario laboral: ${user.workStart} - ${user.workEnd}`,
        ].join('\n'),
      };
    }

    if (command === '/limpiar') {
      await this.storage.clearMessages(user.telegramId);
      return {
        text: 'Listo, limpié el historial reciente de nuestra conversación.',
      };
    }

    return {
      text: 'No reconozco ese comando. Usa /help para ver las opciones disponibles.',
    };
  }

  private async persistTurn(userId: string, userText: string, assistantText: string): Promise<void> {
    await this.storage.appendMessage(userId, 'user', userText, this.config.maxHistoryMessages);
    await this.storage.appendMessage(
      userId,
      'assistant',
      assistantText,
      this.config.maxHistoryMessages,
    );
  }

  private async executeToolCall(
    user: UserProfile,
    call: ToolCall,
  ): Promise<{ result: unknown; pendingAction?: PendingAction }> {
    const args = call.args;

    if (call.name === 'list_events') {
      const startIso = String(args.startIso ?? '');
      const endIso = String(args.endIso ?? '');
      const events = await this.calendar.listEvents(user.telegramId, startIso, endIso);
      return { result: { events } };
    }

    if (call.name === 'find_free_slots') {
      const windowStartIso = String(args.windowStartIso ?? '');
      const windowEndIso = String(args.windowEndIso ?? '');
      const minDurationMin =
        typeof args.minDurationMin === 'number' && args.minDurationMin > 0
          ? args.minDurationMin
          : user.defaultDurationMin;

      const events = await this.calendar.listEvents(user.telegramId, windowStartIso, windowEndIso);
      const slots = computeFreeSlots(windowStartIso, windowEndIso, events, minDurationMin);
      return { result: { minDurationMin, freeSlots: slots } };
    }

    if (call.name === 'propose_create_event') {
      const startIso = String(args.startIso ?? '');
      const endIso =
        typeof args.endIso === 'string' && args.endIso.trim().length > 0
          ? args.endIso.trim()
          : addMinutesIso(startIso, user.defaultDurationMin);

      const payload: CreateEventPayload = {
        summary: String(args.summary ?? 'Evento sin título'),
        startIso,
        endIso,
        description: typeof args.description === 'string' ? args.description : undefined,
        location: typeof args.location === 'string' ? args.location : undefined,
      };
      const action = await this.saveProposal(user, 'create_event', payload);
      return { result: { proposed: true, actionId: action.id, summary: action.summaryText }, pendingAction: action };
    }

    if (call.name === 'propose_update_event') {
      const eventId = String(args.eventId ?? '');
      const existing = await this.calendar.getEvent(user.telegramId, eventId);
      if (!existing) {
        return { result: { proposed: false, error: 'No se encontró un evento con ese eventId.' } };
      }

      const payload: UpdateEventPayload = {
        eventId,
        existingSummary: existing.summary,
        summary: typeof args.summary === 'string' ? args.summary : undefined,
        startIso: typeof args.startIso === 'string' ? args.startIso : undefined,
        endIso: typeof args.endIso === 'string' ? args.endIso : undefined,
        description: typeof args.description === 'string' ? args.description : undefined,
        location: typeof args.location === 'string' ? args.location : undefined,
      };
      const action = await this.saveProposal(user, 'update_event', payload);
      return { result: { proposed: true, actionId: action.id, summary: action.summaryText }, pendingAction: action };
    }

    if (call.name === 'propose_delete_event') {
      const eventId = String(args.eventId ?? '');
      const existing = await this.calendar.getEvent(user.telegramId, eventId);
      if (!existing) {
        return { result: { proposed: false, error: 'No se encontró un evento con ese eventId.' } };
      }

      const payload: DeleteEventPayload = {
        eventId,
        existingSummary: existing.summary,
        existingStartIso: existing.startIso,
      };
      const action = await this.saveProposal(user, 'delete_event', payload);
      return { result: { proposed: true, actionId: action.id, summary: action.summaryText }, pendingAction: action };
    }

    return { result: { error: `Herramienta desconocida: ${call.name}` } };
  }

  private async saveProposal(
    user: UserProfile,
    actionType: PendingActionType,
    payload: CreateEventPayload | UpdateEventPayload | DeleteEventPayload,
  ): Promise<PendingAction> {
    const now = Date.now();
    const action: PendingAction = {
      id: crypto.randomUUID(),
      userId: user.telegramId,
      actionType,
      payloadJson: JSON.stringify(payload),
      summaryText: buildPendingSummary(actionType, payload, user.timezone),
      status: 'pending',
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + PENDING_TTL_MS).toISOString(),
    };
    await this.storage.createPendingAction(action);
    return action;
  }
}
