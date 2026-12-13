<div align="center">

# 🤖 Personal Virtual Assistant

**Manage your Google Calendar from Telegram using text and voice notes.**
Built with Node.js + TypeScript and designed to run at **\$0 cost**.

![Node.js](https://img.shields.io/badge/Node.js-22%2B-339933?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers%20%2B%20D1-F38020?logo=cloudflare&logoColor=white)
![Tests](https://img.shields.io/badge/tests-Vitest-6E9F18?logo=vitest&logoColor=white)
![Cost](https://img.shields.io/badge/cost-%240-success)

**English** · [Español](README.es.md)

</div>

---

## 📑 Table of Contents

- [Features](#-features)
- [How It Works](#-how-it-works)
- [Quick Start (Local)](#-quick-start-local)
- [Configuration](#-configuration)
- [24/7 Deployment on Cloudflare](#-247-deployment-on-cloudflare)
- [Available Scripts](#-available-scripts)
- [Project Structure](#-project-structure)
- [Roadmap](#-roadmap)

---

## ✨ Features

| Area | What it does |
|---|---|
| 🔒 **Private access** | Only responds to authorized numeric Telegram user IDs (`ALLOWED_TELEGRAM_USER_IDS`) in 1-to-1 chats. |
| 🎙️ **Text & voice** | Understands text messages and `.ogg` voice notes. Replies in clean plain text (no Markdown markers). |
| 📅 **Calendar reads** | Lists events in a date range and computes free slots within your working hours (`computeFreeSlots`). |
| ✅ **Confirmed writes** | Creating, updating, or deleting events creates a pending action (expires in **15 min**) that you approve with **Confirm** / **Cancel** buttons. |
| 🧠 **Short-term memory** | Keeps a bounded window of recent messages (`maxHistoryMessages`) plus your preferences: timezone, default event duration, and working hours. |
| 🔌 **Swappable AI** | `AIProvider` interface with `GeminiProvider` (`gemini-3.5-flash` by default). Add other models (Groq, Ollama…) without touching core logic. |
| 🚨 **Clear errors** | Notifies you in Telegram when AI quota is exhausted (`429` / `RESOURCE_EXHAUSTED`), auth fails, or connections to Gemini, Google Calendar, Telegram, or D1 break. |
| 🧪 **Tested** | Strict types (`tsc --noEmit`) and Vitest tests: free slots, confirm/cancel flows, history, Markdown sanitization, and error handling. |
| 🔀 **Dual runtime** | Local on your PC (long polling + JSON file) or 24/7 serverless (Cloudflare Workers + D1). |

> **Status:** Phase 1 (MVP) is complete and deployed. See the [roadmap](#-roadmap) for what's next.

---

## 🧩 How It Works

The project follows a **ports-and-adapters** architecture: channel, AI, calendar, and storage are independent pieces that can evolve separately.

```mermaid
flowchart LR
  User["Telegram user (text / voice)"] -->|"Polling (PC) or Webhook (Cloudflare)"| Channel["Telegram channel"]
  Channel --> Core["AssistantOrchestrator"]
  Core -->|"AIProvider"| AI["GeminiProvider"]
  Core -->|"CalendarProvider"| Cal["GoogleCalendarProvider"]
  Core -->|"StorageProvider"| Store["LocalFileStorage (PC) / D1Storage (Cloudflare)"]
  Cal -->|"OAuth 2.0"| GCal["Google Calendar API"]
  AI -->|"REST"| Gemini["Gemini API"]
```

| Piece | Contract | Current implementations |
|---|---|---|
| **Channel** | — | Telegram (local polling and Cloudflare webhook) |
| **AI** | `AIProvider` | `GeminiProvider` |
| **Calendar** | `CalendarProvider` | `GoogleCalendarProvider` |
| **Storage** | `StorageProvider` | `LocalFileStorage` (JSON) · `D1Storage` (Cloudflare D1) |

---

## 🚀 Quick Start (Local)

### Prerequisites

- **Node.js 22+** and **npm**
- Free accounts on **Telegram**, **Google** (AI Studio and Cloud Console), and **Cloudflare** (production only, no credit card required)

### 1. Clone & install

```bash
git clone <your-repo-url>
cd asistentePersonal
npm install
```

### 2. Create your Telegram bot

1. In Telegram, open **[@BotFather](https://t.me/BotFather)**, send `/newbot`, and save the **token**.
   You can create one bot for testing and another for production.
2. Open **[@userinfobot](https://t.me/userinfobot)**, tap **Start**, and copy your numeric **`Id`**. This is the lock that makes the bot respond only to you.

### 3. Get a Gemini API key

Go to [Google AI Studio](https://aistudio.google.com/), open **Get API key → Create API key** (free tier), and save the key.

### 4. Set up Google Calendar OAuth 2.0

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project (e.g., `asistente-personal`).
2. Go to **APIs & Services → Library**, search for **Google Calendar API**, and click **Enable**.
3. Open **Google Auth Platform → Audience** (or **OAuth consent screen**):
   - User type: **External**.
   - Pick one:
     - **Testing:** add your Gmail under *Test users*. Tokens expire every 7 days.
     - **Publish App:** without submitting for formal verification. Tokens don't expire; when logging in, click **Advanced → Go to app (unsafe) → Continue**.
4. Go to **Credentials → Create Credentials → OAuth client ID** and choose **Web application**.
5. Under **Authorized redirect URIs**, add:
   - Local: `http://localhost:8787/oauth/google/callback`
   - Production (after deploying): `https://<worker-name>.<your-subdomain>.workers.dev/oauth/google/callback`
6. Save the **Client ID** and **Client Secret**.

### 5. Environment variables & run

```bash
cp .env.example .env        # On PowerShell: Copy-Item .env.example .env
```

Fill in `.env` with the values you collected (see the [configuration table](#-configuration)). No quotes or spaces after `=`.

```bash
npm run dev
```

### 6. Connect your calendar

1. In Telegram, send `/start` and then `/conectar` to your bot.
2. Open the link **in your PC browser** (`localhost:8787`) until you see **"Google Calendar conectado ✅"**.
3. Done! Try text or voice notes, for example: *"What do I have tomorrow?"* or *"Schedule a meeting Friday at 3 pm"*.

---

## ⚙️ Configuration

Environment variables (`.env` locally, `wrangler secret` in production):

| Variable | Required | Description |
|---|:---:|---|
| `TELEGRAM_BOT_TOKEN` | ✅ | Bot token from @BotFather. |
| `ALLOWED_TELEGRAM_USER_IDS` | ✅ | Authorized numeric user ID(s) (from @userinfobot). |
| `GEMINI_API_KEY` | ✅ | Google AI Studio API key. |
| `GOOGLE_CLIENT_ID` | ✅ | OAuth client ID. |
| `GOOGLE_CLIENT_SECRET` | ✅ | OAuth client secret. |
| `GOOGLE_REDIRECT_URI` | Production | The Worker's OAuth callback URL (`.../oauth/google/callback`). |
| `TELEGRAM_WEBHOOK_SECRET` | Production | Random string used to verify Telegram webhook calls. |
| `DEFAULT_TIMEZONE` | ➖ | Default timezone. |
| `DEFAULT_EVENT_DURATION_MIN` | ➖ | Default event duration in minutes. |
| `DEFAULT_WORK_START` / `DEFAULT_WORK_END` | ➖ | Start and end of your working hours. |

### Bot commands

| Command | Action |
|---|---|
| `/start` | Starts the conversation with the assistant. |
| `/conectar` | Generates the link to authorize Google Calendar. |

---

## ☁️ 24/7 Deployment on Cloudflare

Run the assistant serverless on **Cloudflare Workers + D1**, using the free tier.

> [!WARNING]
> Don't run `npm run dev` with the same bot token while the Cloudflare webhook is active: both would compete for messages.

**1. Log in and create the database**

```bash
npx wrangler login
npx wrangler d1 create asistente-personal-db
```

**2. Edit `wrangler.toml`**

- Set a unique Worker `name` (e.g., `asistente-camilo-cp`).
- Paste the generated `database_id` under `[[d1_databases]]` with `binding = "DB"`.

**3. Migrate and deploy**

```bash
npm run cf:migrate:remote
npm run cf:deploy
```

Verify that `https://<worker-name>.<your-subdomain>.workers.dev/health` returns `ok`.

**4. Register the callback URL in Google**

Add `https://<worker-name>.<your-subdomain>.workers.dev/oauth/google/callback` to **Authorized redirect URIs** in your OAuth client and save.

**5. Upload production secrets**

Use the production bot token (if you created a separate one), a random string for `TELEGRAM_WEBHOOK_SECRET`, and the Cloudflare `GOOGLE_REDIRECT_URI`.

```bash
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put ALLOWED_TELEGRAM_USER_IDS
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put GOOGLE_REDIRECT_URI
```

**6. Register the Telegram webhook**

Replace `<BOT_TOKEN>`, `<WORKER_URL>`, and `<WEBHOOK_SECRET>`:

```bash
curl -X POST "https://api.telegram.org/bot<BOT_TOKEN>/setWebhook" \
  -H "Content-Type: application/json" \
  -d '{"url":"<WORKER_URL>/webhook/telegram","secret_token":"<WEBHOOK_SECRET>","allowed_updates":["message","callback_query"]}'
```

**7. Connect Google Calendar**

From your phone, send `/start` and `/conectar` to the production bot, authorize Google Calendar, and you're live.

---

## 🛠️ Available Scripts

| Command | Description |
|---|---|
| `npm run dev` | Runs the assistant locally with long polling. |
| `npm run typecheck` | Runs TypeScript type checking (`tsc --noEmit`). |
| `npm test` | Runs all Vitest unit tests. |
| `npm run cf:dev` | Tests the Worker locally with Wrangler (copy `.dev.vars.example` to `.dev.vars`). |
| `npm run cf:migrate:remote` | Applies SQL migrations to the remote D1 database. |
| `npm run cf:deploy` | Deploys the Worker to Cloudflare. |

---

## 📂 Project Structure

```text
.
├── migrations/
│   └── 0001_init.sql          # Schema: users, oauth_tokens, conversation_messages, pending_actions
└── src/
    ├── index.ts               # Worker entry: /health, /oauth/google/callback, /webhook/telegram
    ├── channels/telegram/     # api.ts · handler.ts · oauth-http.ts · polling.ts
    ├── core/                  # prompt.ts · tools.ts · errors.ts · assistant.ts
    ├── providers/
    │   ├── ai/                # types.ts · gemini.ts · factory.ts
    │   └── calendar/          # types.ts · oauth.ts · google.ts
    └── storage/               # types.ts · local.ts · d1.ts
```

<details>
<summary><b>Module details</b></summary>

- **`channels/telegram/`**: minimal `fetch`-based Bot API client (`api.ts`), message/callback router with allowlist check (`handler.ts`), shared OAuth callback HTML (`oauth-http.ts`), and local polling runner (`polling.ts`).
- **`index.ts`**: exposes `GET /health`, `GET /oauth/google/callback`, and secret-verified `POST /webhook/telegram`.
- **`core/`**: system prompt and plain-text sanitizer (`prompt.ts`), calendar tool schemas and confirmed-action executor (`tools.ts`), typed errors with safe user messages (`errors.ts`), and multi-round tool-calling orchestrator (`assistant.ts`).
- **`providers/ai/`**: `AIProvider` contract, `GeminiProvider` adapter, and `createAIProvider` factory.
- **`providers/calendar/`**: `CalendarProvider` contract, OAuth 2.0 flow with automatic token refresh, and Google Calendar REST client with `computeFreeSlots`.
- **`storage/`**: `StorageProvider` contract, local JSON persistence for testing, and Cloudflare D1 adapter.
- **`migrations/0001_init.sql`**: relational schema already keyed by `user_id` to support multiple users.

</details>

---