# Architecture

```
Browser (React SPA)
   │  httpOnly session cookie + X-CSRF-Token header
   ▼
nginx (TLS, static files, /api proxy)            ── production only
   ▼
FastAPI  (127.0.0.1:8000)
   ├── auth        sessions, RBAC, Google ID-token verification
   ├── chat        conversations, SSE streaming ──► AI provider adapters
   ├── voice       agents, calls, transcripts   ──► Exotel (calls, audio WebSocket) ↔ Gemini Live
   ├── whatsapp    inbox, templates, automation ──► Meta WhatsApp Cloud API
   ├── os          connections, approvals, audit ─► external ERP / business APIs
   ├── tracker     projects, tasks, subtasks, activity
   └── settings    server-side app settings, integration status
   ▼
PostgreSQL (SQLAlchemy 2 + Alembic)
```

## Backend layout (`backend/app`)

| Path | Contents |
| --- | --- |
| `core/` | Settings (`config.py`), password hashing, encryption, error format |
| `database/` | Engine, session, `Base`, UTC datetime type |
| `models/` | SQLAlchemy models per module |
| `schemas/` | Pydantic request/response models |
| `auth/` | Session handling, CSRF, permissions, Google verification, admin bootstrap |
| `services/` | Business logic (AI registry, WhatsApp, OS execution, settings, activity) |
| `integrations/` | HTTP clients for external systems |
| `api/` | Routers mounted under `/api` |
| `cli.py` | `set-password`, `bootstrap` |

## Frontend layout (`frontend/src`)

| Path | Contents |
| --- | --- |
| `layouts/` | App shell: desktop sidebar, tablet rail, mobile drawer, header |
| `components/ui/` | Shared UI primitives (buttons, forms, modal, table, menu…) |
| `components/auth/` | Route guards, Google button |
| `modules/<name>/` | One folder per module; each tab is a lazy-loaded route |
| `services/` | Axios API clients per module |
| `stores/` | Zustand stores (auth, UI, tracker, toasts, app settings) |
| `hooks/`, `utils/`, `types/` | Shared helpers and types |

## Responsive layout

| Width | Navigation |
| --- | --- |
| < 768 px | Header hamburger opens a slide-out drawer; it closes after navigation |
| 768–1023 px | Icon rail; the menu button opens the full drawer |
| ≥ 1024 px | Sidebar, collapsible to an icon rail (remembered per browser) |

Navigation items use 4 px corner radius, equal height and spacing, light-gray active state and subtle hover. Tables scroll horizontally inside their card; modals become bottom sheets on mobile; the app height follows `visualViewport` so the chat composer stays above the on-screen keyboard.

## Key flows

- **Chat streaming**: `POST /api/chat` returns `text/event-stream` with `meta`, `delta`, `done` and `error` events. Stopping aborts the request; the partial reply is saved as *stopped*.
- **OS actions**: GET requests by a user run immediately. POST/PUT/PATCH/DELETE requests and every AI-planned request are stored as *pending* and run only after approval; DELETE needs a typed confirmation. Each step is written to the OS audit log.
- **WhatsApp**: inbound messages arrive at `POST /api/whatsapp/webhook` (HMAC-verified). Free-form replies are allowed only within the 24-hour service window; outside it, approved templates are required.
