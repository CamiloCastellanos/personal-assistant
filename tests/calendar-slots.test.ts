import { describe, expect, it } from 'vitest';
import { computeFreeSlots } from '../src/providers/calendar/google.js';

describe('computeFreeSlots', () => {
  it('returns the entire window when there are no events / devuelve toda la ventana si no hay eventos', () => {
    const slots = computeFreeSlots(
      '2026-12-03T08:00:00-05:00',
      '2026-12-03T12:00:00-05:00',
      [],
      30,
    );

    expect(slots).toEqual([
      {
        startIso: '2026-12-03T13:00:00.000Z',
        endIso: '2026-12-03T17:00:00.000Z',
      },
    ]);
  });

  it('merges overlapping events and filters gaps shorter than minDurationMin / fusiona eventos solapados y filtra huecos cortos', () => {
    const slots = computeFreeSlots(
      '2026-12-03T08:00:00-05:00',
      '2026-12-03T12:00:00-05:00',
      [
        { startIso: '2026-12-03T09:30:00-05:00', endIso: '2026-12-03T10:30:00-05:00' },
        { startIso: '2026-12-03T08:15:00-05:00', endIso: '2026-12-03T09:45:00-05:00' },
      ],
      30,
    );

    // 08:00-08:15 is only 15 min (excluded); 10:30-12:00 is 90 min (included).
    // 08:00-08:15 dura solo 15 min (se excluye); 10:30-12:00 dura 90 min (se incluye).
    expect(slots).toEqual([
      {
        startIso: '2026-12-03T15:30:00.000Z',
        endIso: '2026-12-03T17:00:00.000Z',
      },
    ]);
  });
});
