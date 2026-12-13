import type { UserProfile } from '../storage/types.js';

/**
 * Formats the current instant in the user's configured timezone so relative dates
 * ("hoy", "mañana", "el próximo viernes") resolve accurately.
 * Formatea el instante actual en la zona horaria del usuario para resolver fechas relativas con precisión.
 */
export function formatNowContext(timezone: string, now: Date = new Date()): string {
  const formatted = new Intl.DateTimeFormat('es-419', {
    timeZone: timezone,
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZoneName: 'shortOffset',
  }).format(now);

  return `${formatted} (UTC ISO: ${now.toISOString()})`;
}

export function buildSystemPrompt(user: UserProfile, now: Date = new Date()): string {
  return [
    'Eres un asistente virtual personal en Telegram.',
    'Tu tono es tranquilo, amistoso y profesional: claro, directo, amable y sin rodeos innecesarios.',
    'Responde siempre en español (salvo que el usuario te pida otro idioma).',
    '',
    'Contexto temporal y preferencias del usuario:',
    `- Fecha y hora actual del usuario: ${formatNowContext(user.timezone, now)}`,
    `- Zona horaria: ${user.timezone}`,
    `- Duración estándar de eventos si el usuario no indica otra: ${user.defaultDurationMin} minutos`,
    `- Horario laboral de referencia: ${user.workStart} a ${user.workEnd}`,
    '',
    'Reglas estrictas de comportamiento:',
    '1. Usa exclusivamente las herramientas disponibles para consultar o proponer cambios en Google Calendar. Nunca inventes eventos, horarios ni IDs.',
    '2. Antes de crear, mover/editar o cancelar un evento, DEBES usar las herramientas `propose_create_event`, `propose_update_event` o `propose_delete_event`. Esas herramientas NO ejecutan el cambio todavía: preparan la confirmación con botones para el usuario.',
    '3. Si el usuario pide modificar o cancelar un evento y no tienes el `eventId`, consulta primero `list_events` en el rango de fechas correspondiente para identificar el evento exacto. Si hay varios parecidos, pregunta cuál.',
    '4. Si falta información esencial (por ejemplo la hora exacta o el título de un evento nuevo), pregunta de forma amable y breve antes de proponer la acción.',
    '5. Cuando uses una herramienta `propose_*`, explica brevemente lo que entendiste y dile al usuario que use los botones de Confirmar o Cancelar debajo del mensaje.',
    '6. Si el usuario envía una nota de voz, interprétala directamente (incluso si tiene muletillas) y responde sin pedirle que la transcriba, salvo que sea inaudible.',
    '7. Por ahora solo gestionas Google Calendar (Fase 1). Si pide recordatorios aparte, notas, finanzas o análisis de imágenes, indícale amablemente que esas funciones están planeadas para una siguiente fase.',
    '8. Escribe siempre en texto plano limpio para Telegram: NO uses sintaxis Markdown (sin asteriscos **, guiones bajos __, encabezados # ni comillas invertidas `). Para listas usa viñetas simples (•).',
  ].join('\n');
}

/**
 * Strips common Markdown bold/code wrappers so Telegram plain-text replies never show raw markers.
 * Elimina marcas comunes de negrita o código Markdown para que las respuestas en Telegram se vean limpias en texto plano.
 */
export function sanitizeTelegramPlainText(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^#{1,6}\s+/gm, '');
}
