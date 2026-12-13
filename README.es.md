<div align="center">

# 🤖 Asistente Virtual Personal

**Gestiona tu Google Calendar desde Telegram con texto y notas de voz.**
Hecho con Node.js + TypeScript y diseñado para funcionar a **costo \$0**.

![Node.js](https://img.shields.io/badge/Node.js-22%2B-339933?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers%20%2B%20D1-F38020?logo=cloudflare&logoColor=white)
![Tests](https://img.shields.io/badge/tests-Vitest-6E9F18?logo=vitest&logoColor=white)
![Costo](https://img.shields.io/badge/costo-%240-success)

[English](README.en.md) · **Español**

</div>

---

## 📑 Contenido

- [Características](#-características)
- [Cómo funciona](#-cómo-funciona)
- [Inicio rápido (local)](#-inicio-rápido-local)
- [Configuración](#-configuración)
- [Despliegue 24/7 en Cloudflare](#-despliegue-247-en-cloudflare)
- [Scripts disponibles](#-scripts-disponibles)
- [Estructura del proyecto](#-estructura-del-proyecto)
- [Hoja de ruta](#-hoja-de-ruta)

---

## ✨ Características

| Área | Qué hace |
|---|---|
| 🔒 **Acceso privado** | Solo responde a los IDs numéricos de Telegram autorizados (`ALLOWED_TELEGRAM_USER_IDS`) en chats 1-a-1. |
| 🎙️ **Texto y voz** | Entiende mensajes de texto y notas de voz `.ogg`. Responde en texto plano limpio (sin marcas Markdown). |
| 📅 **Lectura de calendario** | Lista eventos por rango de fechas y calcula espacios libres dentro de tu horario laboral (`computeFreeSlots`). |
| ✅ **Escritura con confirmación** | Crear, editar o eliminar eventos genera una acción pendiente (expira en **15 min**) que debes aprobar con los botones **Confirmar** / **Cancelar**. |
| 🧠 **Memoria a corto plazo** | Guarda una ventana acotada de mensajes recientes (`maxHistoryMessages`) y tus preferencias: zona horaria, duración de eventos y horario laboral. |
| 🔌 **IA intercambiable** | Interfaz `AIProvider` con `GeminiProvider` (`gemini-3.5-flash` por defecto). Se pueden añadir otros modelos (Groq, Ollama…) sin tocar la lógica central. |
| 🚨 **Errores claros** | Te avisa en Telegram si se agota la cuota de IA (`429` / `RESOURCE_EXHAUSTED`), falla la autenticación o cae la conexión con Gemini, Google Calendar, Telegram o D1. |
| 🧪 **Probado** | Tipos estrictos (`tsc --noEmit`) y pruebas con Vitest: espacios libres, confirmación/cancelación, historial, limpieza de Markdown y errores. |
| 🔀 **Doble ejecución** | Local en tu PC (*long polling* + JSON) o 24/7 sin servidor (Cloudflare Workers + D1). |

> **Estado:** Fase 1 (MVP) completada y desplegada. Mira la [hoja de ruta](#-hoja-de-ruta) para lo que viene.

---

## 🧩 Cómo funciona

El proyecto usa una arquitectura de **puertos y adaptadores**: el canal, la IA, el calendario y el almacenamiento son piezas independientes que se pueden cambiar por separado.

```mermaid
flowchart LR
  User["Usuario en Telegram (texto / voz)"] -->|"Polling (PC) o Webhook (Cloudflare)"| Channel["Canal Telegram"]
  Channel --> Core["AssistantOrchestrator"]
  Core -->|"AIProvider"| AI["GeminiProvider"]
  Core -->|"CalendarProvider"| Cal["GoogleCalendarProvider"]
  Core -->|"StorageProvider"| Store["LocalFileStorage (PC) / D1Storage (Cloudflare)"]
  Cal -->|"OAuth 2.0"| GCal["Google Calendar API"]
  AI -->|"REST"| Gemini["Gemini API"]
```

| Pieza | Contrato | Implementaciones actuales |
|---|---|---|
| **Canal** | — | Telegram (polling local y webhook en Cloudflare) |
| **IA** | `AIProvider` | `GeminiProvider` |
| **Calendario** | `CalendarProvider` | `GoogleCalendarProvider` |
| **Almacenamiento** | `StorageProvider` | `LocalFileStorage` (JSON) · `D1Storage` (Cloudflare D1) |

---

## 🚀 Inicio rápido (local)

### Requisitos

- **Node.js 22+** y **npm**
- Cuentas gratuitas en **Telegram**, **Google** (AI Studio y Cloud Console) y **Cloudflare** (solo para producción, sin tarjeta de crédito)

### 1. Clonar e instalar

```bash
git clone <url-de-tu-repositorio>
cd asistentePersonal
npm install
```

### 2. Crear el bot de Telegram

1. En Telegram abre **[@BotFather](https://t.me/BotFather)**, envía `/newbot` y guarda el **token**.
   Puedes crear un bot para pruebas y otro para producción.
2. Abre **[@userinfobot](https://t.me/userinfobot)**, pulsa **Start** y copia tu **`Id`** numérico. Será el candado que hace que el bot solo te responda a ti.

### 3. Obtener la API Key de Gemini

Entra a [Google AI Studio](https://aistudio.google.com/), ve a **Get API key → Create API key** (capa gratuita) y guarda la clave.

### 4. Configurar OAuth 2.0 de Google Calendar

1. En [Google Cloud Console](https://console.cloud.google.com/) crea un proyecto (ej. `asistente-personal`).
2. Ve a **APIs y servicios → Biblioteca**, busca **Google Calendar API** y pulsa **Habilitar**.
3. En **Google Auth Platform → Público** (o **Pantalla de consentimiento de OAuth**):
   - Tipo de usuario: **Externo**.
   - Elige una opción:
     - **Prueba:** agrega tu correo en *Usuarios de prueba*. El permiso caduca cada 7 días.
     - **Publicar app:** sin enviarla a verificación formal. El permiso no caduca; al iniciar sesión entra por **Configuración avanzada → Ir a la app (no seguro) → Continuar**.
4. En **Credenciales → Crear credenciales → ID de cliente de OAuth**, elige **Aplicación web**.
5. En **URIs de redireccionamiento autorizados** agrega:
   - Local: `http://localhost:8787/oauth/google/callback`
   - Producción (después del despliegue): `https://<nombre-worker>.<tu-subdominio>.workers.dev/oauth/google/callback`
6. Guarda el **Client ID** y el **Client Secret**.

### 5. Variables de entorno y ejecución

```bash
cp .env.example .env        # En PowerShell: Copy-Item .env.example .env
```

Completa `.env` con los valores que obtuviste (ver la [tabla de configuración](#-configuración)). No uses comillas ni espacios después del `=`.

```bash
npm run dev
```

### 6. Conectar tu calendario

1. En Telegram envía `/start` y luego `/conectar` a tu bot.
2. Abre el enlace **en el navegador de tu PC** (`localhost:8787`) hasta ver **"Google Calendar conectado ✅"**.
3. ¡Listo! Prueba con texto o notas de voz, por ejemplo: *"¿Qué tengo mañana?"* o *"Agéndame una reunión el viernes a las 3 pm"*.

---

## ⚙️ Configuración

Variables de entorno (`.env` en local, `wrangler secret` en producción):

| Variable | Obligatoria | Descripción |
|---|:---:|---|
| `TELEGRAM_BOT_TOKEN` | ✅ | Token del bot entregado por @BotFather. |
| `ALLOWED_TELEGRAM_USER_IDS` | ✅ | ID(s) numérico(s) autorizados (de @userinfobot). |
| `GEMINI_API_KEY` | ✅ | API key de Google AI Studio. |
| `GOOGLE_CLIENT_ID` | ✅ | Client ID del cliente OAuth. |
| `GOOGLE_CLIENT_SECRET` | ✅ | Client Secret del cliente OAuth. |
| `GOOGLE_REDIRECT_URI` | Producción | URL de callback OAuth del Worker (`.../oauth/google/callback`). |
| `TELEGRAM_WEBHOOK_SECRET` | Producción | Cadena aleatoria para validar el webhook de Telegram. |
| `DEFAULT_TIMEZONE` | ➖ | Zona horaria por defecto. |
| `DEFAULT_EVENT_DURATION_MIN` | ➖ | Duración por defecto de un evento, en minutos. |
| `DEFAULT_WORK_START` / `DEFAULT_WORK_END` | ➖ | Inicio y fin de tu horario laboral. |

### Comandos del bot

| Comando | Acción |
|---|---|
| `/start` | Inicia la conversación con el asistente. |
| `/conectar` | Genera el enlace para autorizar Google Calendar. |

---

## ☁️ Despliegue 24/7 en Cloudflare

Corre el asistente sin servidor con **Cloudflare Workers + D1**, en el plan gratuito.

> [!WARNING]
> No ejecutes `npm run dev` con el mismo token de bot mientras el webhook de Cloudflare esté activo: ambos competirían por los mensajes.

**1. Iniciar sesión y crear la base de datos**

```bash
npx wrangler login
npx wrangler d1 create asistente-personal-db
```

**2. Editar `wrangler.toml`**

- Pon un `name` único para tu Worker (ej. `asistente-camilo-cp`).
- Pega el `database_id` generado en `[[d1_databases]]` con `binding = "DB"`.

**3. Migrar y desplegar**

```bash
npm run cf:migrate:remote
npm run cf:deploy
```

Comprueba que `https://<nombre-worker>.<tu-subdominio>.workers.dev/health` responda `ok`.

**4. Registrar la URL de callback en Google**

Agrega `https://<nombre-worker>.<tu-subdominio>.workers.dev/oauth/google/callback` en **URIs de redireccionamiento autorizados** de tu cliente OAuth y guarda.

**5. Subir los secretos de producción**

Usa el token del bot de producción (si creaste uno aparte), una cadena aleatoria para `TELEGRAM_WEBHOOK_SECRET` y el `GOOGLE_REDIRECT_URI` de Cloudflare.

```bash
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put ALLOWED_TELEGRAM_USER_IDS
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put GOOGLE_REDIRECT_URI
```

**6. Registrar el webhook de Telegram**

Reemplaza `<BOT_TOKEN>`, `<WORKER_URL>` y `<WEBHOOK_SECRET>`:

```bash
curl -X POST "https://api.telegram.org/bot<BOT_TOKEN>/setWebhook" \
  -H "Content-Type: application/json" \
  -d '{"url":"<WORKER_URL>/webhook/telegram","secret_token":"<WEBHOOK_SECRET>","allowed_updates":["message","callback_query"]}'
```

**7. Conectar Google Calendar**

Desde tu celular, envía `/start` y `/conectar` al bot de producción, autoriza Google Calendar y listo.

---

## 🛠️ Scripts disponibles

| Comando | Descripción |
|---|---|
| `npm run dev` | Ejecuta el asistente en local con *long polling*. |
| `npm run typecheck` | Verifica tipos de TypeScript (`tsc --noEmit`). |
| `npm test` | Ejecuta las pruebas unitarias con Vitest. |
| `npm run cf:dev` | Prueba el Worker en local con Wrangler (copia `.dev.vars.example` como `.dev.vars`). |
| `npm run cf:migrate:remote` | Aplica las migraciones SQL en la base D1 remota. |
| `npm run cf:deploy` | Despliega el Worker a Cloudflare. |

---

## 📂 Estructura del proyecto

```text
.
├── migrations/
│   └── 0001_init.sql          # Esquema: users, oauth_tokens, conversation_messages, pending_actions
└── src/
    ├── index.ts               # Entrada del Worker: /health, /oauth/google/callback, /webhook/telegram
    ├── channels/telegram/     # api.ts · handler.ts · oauth-http.ts · polling.ts
    ├── core/                  # prompt.ts · tools.ts · errors.ts · assistant.ts
    ├── providers/
    │   ├── ai/                # types.ts · gemini.ts · factory.ts
    │   └── calendar/          # types.ts · oauth.ts · google.ts
    └── storage/               # types.ts · local.ts · d1.ts
```

<details>
<summary><b>Detalle de cada módulo</b></summary>

- **`channels/telegram/`**: cliente ligero de la Bot API basado en `fetch` (`api.ts`), enrutador de mensajes y botones con validación de lista blanca (`handler.ts`), callback HTML de OAuth compartido (`oauth-http.ts`) y ejecutor local por *polling* (`polling.ts`).
- **`index.ts`**: expone `GET /health`, `GET /oauth/google/callback` y `POST /webhook/telegram` (validado con secreto).
- **`core/`**: prompt del sistema y limpieza de texto plano (`prompt.ts`), herramientas de calendario y ejecución tras confirmar (`tools.ts`), errores tipados con mensajes seguros para el usuario (`errors.ts`) y orquestador de turnos con herramientas (`assistant.ts`).
- **`providers/ai/`**: contrato `AIProvider`, adaptador `GeminiProvider` y fábrica `createAIProvider`.
- **`providers/calendar/`**: contrato `CalendarProvider`, flujo OAuth 2.0 con renovación automática de tokens y cliente REST de Google Calendar con `computeFreeSlots`.
- **`storage/`**: contrato `StorageProvider`, persistencia local en JSON para pruebas y adaptador para Cloudflare D1.
- **`migrations/0001_init.sql`**: esquema relacional ya indexado por `user_id` para soportar varios usuarios.

</details>

---