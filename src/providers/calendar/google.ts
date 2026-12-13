import type { AppConfig } from '../../config/env.js';
import { CalendarConnectionError } from '../../core/errors.js';
import type { StorageProvider } from '../../storage/types.js';
import { CalendarAuthRequiredError, getValidGoogleAccessToken } from './oauth.js';
import type {
  CalendarEvent,
  CalendarProvider,
  CreateEventInput,
  FreeSlot,
  UpdateEventInput,
} from './types.js';

const CALENDAR_API_BASE = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

interface GoogleEventPayload {
  id: string;
  summary?: string;
  description?: string;
  location?: string;
  htmlLink?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
}

function mapGoogleEvent(raw: GoogleEventPayload): CalendarEvent {
  const startIso = raw.start?.dateTime ?? raw.start?.date ?? '';
  const endIso = raw.end?.dateTime ?? raw.end?.date ?? '';
  return {
    id: raw.id,
    summary: raw.summary ?? '(Sin título)',
    startIso,
    endIso,
    description: raw.description,
    location: raw.location,
    htmlLink: raw.htmlLink,
    isAllDay: Boolean(raw.start?.date && !raw.start?.dateTime),
  };
}

/**
 * Pure helper that finds available time windows inside [windowStartIso, windowEndIso]
 * given an unsorted list of busy events.
 * Función pura que encuentra espacios libres dentro de [windowStartIso, windowEndIso]
 * a partir de una lista desordenada de eventos ocupados.
 */
export function computeFreeSlots(
  windowStartIso: string,
  windowEndIso: string,
  busyEvents: Array<{ startIso: string; endIso: string }>,
  minDurationMin: number,
): FreeSlot[] {
  const windowStart = Date.parse(windowStartIso);
  const windowEnd = Date.parse(windowEndIso);
  const minDurationMs = minDurationMin * 60_000;

  if (!Number.isFinite(windowStart) || !Number.isFinite(windowEnd) || windowEnd <= windowStart) {
    return [];
  }

  const intervals = busyEvents
    .map((e) => ({
      start: Math.max(windowStart, Date.parse(e.startIso)),
      end: Math.min(windowEnd, Date.parse(e.endIso)),
    }))
    .filter((i) => Number.isFinite(i.start) && Number.isFinite(i.end) && i.end > i.start)
    .sort((a, b) => a.start - b.start);

  const merged: Array<{ start: number; end: number }> = [];
  for (const current of intervals) {
    const last = merged.at(-1);
    if (!last || current.start > last.end) {
      merged.push({ ...current });
    } else {
      last.end = Math.max(last.end, current.end);
    }
  }

  const slots: FreeSlot[] = [];
  let cursor = windowStart;

  for (const busy of merged) {
    if (busy.start - cursor >= minDurationMs) {
      slots.push({
        startIso: new Date(cursor).toISOString(),
        endIso: new Date(busy.start).toISOString(),
      });
    }
    cursor = Math.max(cursor, busy.end);
  }

  if (windowEnd - cursor >= minDurationMs) {
    slots.push({
      startIso: new Date(cursor).toISOString(),
      endIso: new Date(windowEnd).toISOString(),
    });
  }

  return slots;
}

/**
 * Google Calendar REST API adapter compatible with both Node.js and Cloudflare Workers.
 * Adaptador de la API REST de Google Calendar compatible tanto con Node.js como con Cloudflare Workers.
 */
export class GoogleCalendarProvider implements CalendarProvider {
  constructor(
    private readonly config: AppConfig,
    private readonly storage: StorageProvider,
  ) {}

  private async request<T>(
    userId: string,
    pathSuffix: string,
    init: RequestInit = {},
    allowNotFound = false,
  ): Promise<T> {
    const token = await getValidGoogleAccessToken(this.config, this.storage, userId);

    let res: Response;
    try {
      res = await fetch(`${CALENDAR_API_BASE}${pathSuffix}`, {
        ...init,
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          ...(init.headers ?? {}),
        },
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Network error';
      throw new CalendarConnectionError('CALENDAR_CONNECTION_ERROR', detail);
    }

    if (res.status === 204 || (allowNotFound && res.status === 404)) {
      return undefined as T;
    }

    if (res.status === 401) {
      throw new CalendarAuthRequiredError(
        'La sesión de Google Calendar expiró o fue revocada. Vuelve a conectar con /conectar.',
      );
    }

    if (res.status >= 500) {
      throw new CalendarConnectionError('CALENDAR_CONNECTION_ERROR', `HTTP ${res.status}`);
    }

    const data = (await res.json()) as T & { error?: { message?: string } };
    if (!res.ok) {
      throw new CalendarConnectionError(
        'CALENDAR_API_ERROR',
        data.error?.message ?? `HTTP ${res.status}`,
      );
    }
    return data;
  }

  async listEvents(
    userId: string,
    timeMinIso: string,
    timeMaxIso: string,
  ): Promise<CalendarEvent[]> {
    const params = new URLSearchParams({
      timeMin: timeMinIso,
      timeMax: timeMaxIso,
      singleEvents: 'true',
      orderBy: 'startTime',
      maxResults: '50',
    });

    const data = await this.request<{ items?: GoogleEventPayload[] }>(
      userId,
      `?${params.toString()}`,
    );
    return (data.items ?? []).map(mapGoogleEvent);
  }

  async getEvent(userId: string, eventId: string): Promise<CalendarEvent | null> {
    const data = await this.request<GoogleEventPayload | undefined>(
      userId,
      `/${encodeURIComponent(eventId)}`,
      {},
      true,
    );
    return data ? mapGoogleEvent(data) : null;
  }

  async createEvent(userId: string, input: CreateEventInput): Promise<CalendarEvent> {
    const data = await this.request<GoogleEventPayload>(userId, '', {
      method: 'POST',
      body: JSON.stringify({
        summary: input.summary,
        description: input.description,
        location: input.location,
        start: { dateTime: input.startIso, timeZone: input.timezone },
        end: { dateTime: input.endIso, timeZone: input.timezone },
      }),
    });
    return mapGoogleEvent(data);
  }

  async updateEvent(userId: string, input: UpdateEventInput): Promise<CalendarEvent> {
    const patch: Record<string, unknown> = {};
    if (input.summary !== undefined) patch.summary = input.summary;
    if (input.description !== undefined) patch.description = input.description;
    if (input.location !== undefined) patch.location = input.location;
    if (input.startIso !== undefined) {
      patch.start = { dateTime: input.startIso, timeZone: input.timezone };
    }
    if (input.endIso !== undefined) {
      patch.end = { dateTime: input.endIso, timeZone: input.timezone };
    }

    const data = await this.request<GoogleEventPayload>(
      userId,
      `/${encodeURIComponent(input.eventId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      },
    );
    return mapGoogleEvent(data);
  }

  async deleteEvent(userId: string, eventId: string): Promise<void> {
    await this.request<void>(userId, `/${encodeURIComponent(eventId)}`, {
      method: 'DELETE',
    });
  }
}
