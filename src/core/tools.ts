import type { ToolDefinition } from '../providers/ai/types.js';
import type { CalendarProvider } from '../providers/calendar/types.js';
import type { PendingAction, PendingActionType, UserProfile } from '../storage/types.js';

export interface CreateEventPayload {
  summary: string;
  startIso: string;
  endIso: string;
  description?: string;
  location?: string;
}

export interface UpdateEventPayload {
  eventId: string;
  existingSummary: string;
  summary?: string;
  startIso?: string;
  endIso?: string;
  description?: string;
  location?: string;
}

export interface DeleteEventPayload {
  eventId: string;
  existingSummary: string;
  existingStartIso: string;
}

export const CALENDAR_TOOLS: ToolDefinition[] = [
  {
    name: 'list_events',
    description:
      'Lista los eventos de Google Calendar del usuario dentro de un rango de fechas en formato ISO 8601 con zona horaria.',
    parameters: {
      type: 'object',
      properties: {
        startIso: {
          type: 'string',
          description: 'Inicio del rango en ISO 8601 con offset (ej. 2026-12-03T00:00:00-05:00).',
        },
        endIso: {
          type: 'string',
          description: 'Fin del rango en ISO 8601 con offset (ej. 2026-12-03T23:59:59-05:00).',
        },
      },
      required: ['startIso', 'endIso'],
    },
  },
  {
    name: 'find_free_slots',
    description:
      'Busca espacios libres disponibles en Google Calendar dentro de una ventana de tiempo.',
    parameters: {
      type: 'object',
      properties: {
        windowStartIso: {
          type: 'string',
          description: 'Inicio de la ventana de búsqueda en ISO 8601 con offset.',
        },
        windowEndIso: {
          type: 'string',
          description: 'Fin de la ventana de búsqueda en ISO 8601 con offset.',
        },
        minDurationMin: {
          type: 'integer',
          description: 'Duración mínima del hueco libre en minutos.',
        },
      },
      required: ['windowStartIso', 'windowEndIso'],
    },
  },
  {
    name: 'propose_create_event',
    description:
      'Propone crear un evento nuevo en Google Calendar. Requiere confirmación del usuario antes de ejecutarse.',
    parameters: {
      type: 'object',
      properties: {
        summary: {
          type: 'string',
          description: 'Título corto y claro del evento.',
        },
        startIso: {
          type: 'string',
          description: 'Fecha y hora de inicio en ISO 8601 con offset del usuario.',
        },
        endIso: {
          type: 'string',
          description:
            'Fecha y hora de fin en ISO 8601 con offset. Si se omite, se usará la duración estándar del usuario.',
        },
        description: {
          type: 'string',
          description: 'Notas o descripción opcional del evento.',
        },
        location: {
          type: 'string',
          description: 'Lugar o enlace opcional del evento.',
        },
      },
      required: ['summary', 'startIso'],
    },
  },
  {
    name: 'propose_update_event',
    description:
      'Propone modificar o reprogramar un evento existente. Requiere confirmación del usuario antes de ejecutarse.',
    parameters: {
      type: 'object',
      properties: {
        eventId: {
          type: 'string',
          description: 'ID exacto del evento obtenido previamente con list_events.',
        },
        summary: {
          type: 'string',
          description: 'Nuevo título si se desea cambiar.',
        },
        startIso: {
          type: 'string',
          description: 'Nueva fecha y hora de inicio en ISO 8601 con offset.',
        },
        endIso: {
          type: 'string',
          description: 'Nueva fecha y hora de fin en ISO 8601 con offset.',
        },
        description: {
          type: 'string',
          description: 'Nueva descripción si se desea cambiar.',
        },
        location: {
          type: 'string',
          description: 'Nueva ubicación si se desea cambiar.',
        },
      },
      required: ['eventId'],
    },
  },
  {
    name: 'propose_delete_event',
    description:
      'Propone cancelar/eliminar un evento existente. Requiere confirmación del usuario antes de ejecutarse.',
    parameters: {
      type: 'object',
      properties: {
        eventId: {
          type: 'string',
          description: 'ID exacto del evento obtenido previamente con list_events.',
        },
      },
      required: ['eventId'],
    },
  },
];

export function formatEventDateRange(
  startIso: string,
  endIso: string | undefined,
  timezone: string,
): string {
  const startDate = new Date(startIso);
  if (Number.isNaN(startDate.getTime())) return startIso;

  const dateStr = new Intl.DateTimeFormat('es-419', {
    timeZone: timezone,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(startDate);

  const startTimeStr = new Intl.DateTimeFormat('es-419', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(startDate);

  if (!endIso) return `${dateStr}, ${startTimeStr}`;

  const endDate = new Date(endIso);
  if (Number.isNaN(endDate.getTime())) return `${dateStr}, ${startTimeStr}`;

  const endTimeStr = new Intl.DateTimeFormat('es-419', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(endDate);

  return `${dateStr}, ${startTimeStr} - ${endTimeStr}`;
}

export function addMinutesIso(startIso: string, minutes: number): string {
  const parsed = Date.parse(startIso);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Fecha de inicio inválida: ${startIso}`);
  }
  return new Date(parsed + minutes * 60_000).toISOString();
}

export function buildPendingSummary(
  actionType: PendingActionType,
  payload: CreateEventPayload | UpdateEventPayload | DeleteEventPayload,
  timezone: string,
): string {
  if (actionType === 'create_event') {
    const p = payload as CreateEventPayload;
    const lines = [
      `📅 Crear evento: ${p.summary}`,
      `🕒 ${formatEventDateRange(p.startIso, p.endIso, timezone)}`,
    ];
    if (p.location) lines.push(`📍 ${p.location}`);
    if (p.description) lines.push(`📝 ${p.description}`);
    return lines.join('\n');
  }

  if (actionType === 'update_event') {
    const p = payload as UpdateEventPayload;
    const lines = [`✏️ Modificar evento: ${p.summary ?? p.existingSummary}`];
    if (p.startIso) {
      lines.push(`🕒 Nuevo horario: ${formatEventDateRange(p.startIso, p.endIso, timezone)}`);
    }
    if (p.location) lines.push(`📍 ${p.location}`);
    if (p.description) lines.push(`📝 ${p.description}`);
    return lines.join('\n');
  }

  const p = payload as DeleteEventPayload;
  return [
    `🗑️ Cancelar evento: ${p.existingSummary}`,
    `🕒 ${formatEventDateRange(p.existingStartIso, undefined, timezone)}`,
  ].join('\n');
}

/**
 * Executes a confirmed pending calendar action against Google Calendar.
 * Ejecuta una acción de calendario pendiente ya confirmada contra Google Calendar.
 */
export async function executePendingCalendarAction(
  action: PendingAction,
  calendar: CalendarProvider,
  user: UserProfile,
): Promise<string> {
  if (action.actionType === 'create_event') {
    const payload = JSON.parse(action.payloadJson) as CreateEventPayload;
    const created = await calendar.createEvent(user.telegramId, {
      summary: payload.summary,
      startIso: payload.startIso,
      endIso: payload.endIso,
      timezone: user.timezone,
      description: payload.description,
      location: payload.location,
    });
    return `✅ Evento creado: "${created.summary}"\n🕒 ${formatEventDateRange(created.startIso, created.endIso, user.timezone)}`;
  }

  if (action.actionType === 'update_event') {
    const payload = JSON.parse(action.payloadJson) as UpdateEventPayload;
    const updated = await calendar.updateEvent(user.telegramId, {
      eventId: payload.eventId,
      timezone: user.timezone,
      summary: payload.summary,
      startIso: payload.startIso,
      endIso: payload.endIso,
      description: payload.description,
      location: payload.location,
    });
    return `✅ Evento actualizado: "${updated.summary}"\n🕒 ${formatEventDateRange(updated.startIso, updated.endIso, user.timezone)}`;
  }

  const payload = JSON.parse(action.payloadJson) as DeleteEventPayload;
  await calendar.deleteEvent(user.telegramId, payload.eventId);
  return `✅ Evento eliminado: "${payload.existingSummary}"`;
}
