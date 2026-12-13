export interface CalendarEvent {
  id: string;
  summary: string;
  startIso: string;
  endIso: string;
  description?: string;
  location?: string;
  htmlLink?: string;
  isAllDay?: boolean;
}

export interface CreateEventInput {
  summary: string;
  startIso: string;
  endIso: string;
  timezone: string;
  description?: string;
  location?: string;
}

export interface UpdateEventInput {
  eventId: string;
  timezone: string;
  summary?: string;
  startIso?: string;
  endIso?: string;
  description?: string;
  location?: string;
}

export interface FreeSlot {
  startIso: string;
  endIso: string;
}

export interface CalendarProvider {
  listEvents(userId: string, timeMinIso: string, timeMaxIso: string): Promise<CalendarEvent[]>;
  getEvent(userId: string, eventId: string): Promise<CalendarEvent | null>;
  createEvent(userId: string, input: CreateEventInput): Promise<CalendarEvent>;
  updateEvent(userId: string, input: UpdateEventInput): Promise<CalendarEvent>;
  deleteEvent(userId: string, eventId: string): Promise<void>;
}
