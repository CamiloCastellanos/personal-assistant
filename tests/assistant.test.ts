import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadAppConfig } from '../src/config/env.js';
import { AssistantOrchestrator } from '../src/core/assistant.js';
import type { AIProvider, AIMessage, AIResponse, ToolDefinition } from '../src/providers/ai/types.js';
import type {
  CalendarEvent,
  CalendarProvider,
  CreateEventInput,
  UpdateEventInput,
} from '../src/providers/calendar/types.js';
import { LocalFileStorage } from '../src/storage/local.js';

class MockAIProvider implements AIProvider {
  readonly name = 'mock-ai';
  private turn = 0;

  constructor(
    private readonly script: Array<
      (input: { systemPrompt: string; messages: AIMessage[]; tools: ToolDefinition[] }) => AIResponse
    >,
  ) {}

  async generate(input: {
    systemPrompt: string;
    messages: AIMessage[];
    tools: ToolDefinition[];
  }): Promise<AIResponse> {
    const handler = this.script[this.turn++];
    if (!handler) {
      throw new Error(`Unexpected AI generate call #${this.turn}`);
    }
    return handler(input);
  }
}

class MockCalendarProvider implements CalendarProvider {
  createdEvents: CreateEventInput[] = [];
  updatedEvents: UpdateEventInput[] = [];
  deletedIds: string[] = [];

  constructor(private readonly events: CalendarEvent[] = []) {}

  async listEvents(): Promise<CalendarEvent[]> {
    return this.events;
  }

  async getEvent(_userId: string, eventId: string): Promise<CalendarEvent | null> {
    return this.events.find((e) => e.id === eventId) ?? null;
  }

  async createEvent(_userId: string, input: CreateEventInput): Promise<CalendarEvent> {
    this.createdEvents.push(input);
    return {
      id: 'evt-created-1',
      summary: input.summary,
      startIso: input.startIso,
      endIso: input.endIso,
      description: input.description,
      location: input.location,
    };
  }

  async updateEvent(_userId: string, input: UpdateEventInput): Promise<CalendarEvent> {
    this.updatedEvents.push(input);
    return {
      id: input.eventId,
      summary: input.summary ?? 'Actualizado',
      startIso: input.startIso ?? '2026-12-03T15:00:00-05:00',
      endIso: input.endIso ?? '2026-12-03T15:30:00-05:00',
    };
  }

  async deleteEvent(_userId: string, eventId: string): Promise<void> {
    this.deletedIds.push(eventId);
  }
}

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function createTestSetup(ai: AIProvider, calendar: CalendarProvider) {
  const dir = await mkdtemp(join(tmpdir(), 'asistente-test-'));
  tempDirs.push(dir);
  const storage = new LocalFileStorage(join(dir, 'db.json'));
  const config = loadAppConfig({
    TELEGRAM_BOT_TOKEN: 'test-token',
    ALLOWED_TELEGRAM_USER_IDS: '12345',
    GEMINI_API_KEY: 'test-key',
    GOOGLE_CLIENT_ID: 'client-id',
    GOOGLE_CLIENT_SECRET: 'client-secret',
  });
  const assistant = new AssistantOrchestrator(config, storage, ai, calendar);
  return { assistant, storage, config };
}

describe('AssistantOrchestrator', () => {
  it('proposes an event without executing it until confirmed / propone un evento sin ejecutarlo hasta confirmar', async () => {
    const ai = new MockAIProvider([
      () => ({
        text: '',
        toolCalls: [
          {
            id: 'call-1',
            name: 'propose_create_event',
            args: {
              summary: 'Cita médica',
              startIso: '2026-12-03T15:00:00-05:00',
            },
          },
        ],
      }),
      () => ({
        text: 'Entendido, preparé esta cita para tu calendario. Confirma con los botones:',
        toolCalls: [],
      }),
    ]);

    const calendar = new MockCalendarProvider();
    const { assistant } = await createTestSetup(ai, calendar);

    const reply = await assistant.handleMessage({
      telegramId: '12345',
      name: 'Camilo',
      text: 'Agéndame cita médica mañana a las 3 pm',
    });

    // Event must NOT be created yet / El evento NO debe crearse todavía.
    expect(calendar.createdEvents).toHaveLength(0);
    expect(reply.pendingAction).toBeDefined();
    expect(reply.pendingAction?.actionType).toBe('create_event');

    // Confirming executes the event / Confirmar ejecuta la creación del evento.
    const decisionMsg = await assistant.handleCallbackDecision(
      '12345',
      'confirm',
      reply.pendingAction!.id,
    );
    expect(calendar.createdEvents).toHaveLength(1);
    expect(calendar.createdEvents[0]?.summary).toBe('Cita médica');
    expect(decisionMsg).toContain('Evento creado');
  });

  it('cancels a proposed event cleanly without calling Calendar / cancela una propuesta sin llamar a Calendar', async () => {
    const ai = new MockAIProvider([
      () => ({
        text: '',
        toolCalls: [
          {
            id: 'call-1',
            name: 'propose_delete_event',
            args: { eventId: 'evt-1' },
          },
        ],
      }),
      () => ({
        text: '¿Confirmas que deseas eliminar este evento?',
        toolCalls: [],
      }),
    ]);

    const calendar = new MockCalendarProvider([
      {
        id: 'evt-1',
        summary: 'Reunión equipo',
        startIso: '2026-12-03T10:00:00-05:00',
        endIso: '2026-12-03T11:00:00-05:00',
      },
    ]);
    const { assistant } = await createTestSetup(ai, calendar);

    const reply = await assistant.handleMessage({
      telegramId: '12345',
      name: 'Camilo',
      text: 'Cancela la reunión de equipo',
    });

    expect(reply.pendingAction).toBeDefined();

    const cancelMsg = await assistant.handleCallbackDecision(
      '12345',
      'cancel',
      reply.pendingAction!.id,
    );
    expect(calendar.deletedIds).toHaveLength(0);
    expect(cancelMsg).toContain('cancelada');
  });

  it('keeps short-term conversation history bounded / mantiene acotada la memoria de corto plazo', async () => {
    const seenHistoryLengths: number[] = [];
    const ai = new MockAIProvider([
      ({ messages }) => {
        seenHistoryLengths.push(messages.length);
        return { text: 'Respuesta 1', toolCalls: [] };
      },
      ({ messages }) => {
        seenHistoryLengths.push(messages.length);
        return { text: 'Respuesta 2', toolCalls: [] };
      },
    ]);

    const calendar = new MockCalendarProvider();
    const { assistant } = await createTestSetup(ai, calendar);

    await assistant.handleMessage({ telegramId: '12345', name: 'Camilo', text: 'Hola' });
    await assistant.handleMessage({ telegramId: '12345', name: 'Camilo', text: '¿Qué sigue?' });

    // Second turn should include 2 history messages + 1 new user message = 3.
    // El segundo turno debe incluir 2 mensajes de historial + 1 nuevo del usuario = 3.
    expect(seenHistoryLengths).toEqual([1, 3]);
  });

  it('strips raw Markdown markers from AI replies / limpia marcas Markdown crudas de la respuesta IA', async () => {
    const ai = new MockAIProvider([
      () => ({
        text: '### Agenda\nPara **mañana** tienes `Reunión` con __Laura__.',
        toolCalls: [],
      }),
    ]);

    const calendar = new MockCalendarProvider();
    const { assistant } = await createTestSetup(ai, calendar);

    const reply = await assistant.handleMessage({
      telegramId: '12345',
      name: 'Camilo',
      text: '¿Qué tengo mañana?',
    });

    expect(reply.text).toBe('Agenda\nPara mañana tienes Reunión con Laura.');
  });
});
