# Ai Voice Vision

Artificial Intelligence Perspective Brain OS.

AI Operating System: AI Chat, Voice Agent, WhatsApp Assistant, OS Manager, Progress Tracker and Settings in one authenticated web app.

| Part | Stack |
| --- | --- |
| `frontend/` | React 19, TypeScript, Vite, Tailwind CSS 4, React Router, Zustand, Axios, Lucide |
| `backend/` | FastAPI, SQLAlchemy 2, Alembic, PostgreSQL (SQLite for quick local runs) |
| `deploy/` | nginx and systemd configuration for a single Ubuntu host |
| `docs/` | Architecture, security model and AWS deployment notes |

## Requirements

- Python 3.12+
- Node.js 20.19+ (or 22.12+)
- PostgreSQL 15+ (optional for local development; SQLite works)

## Local development

### 1. Backend

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1          # macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
copy .env.example .env                 # macOS/Linux: cp .env.example .env
```

Edit `backend/.env`:

- `SECRET_KEY`: generate with `python -c "import secrets; print(secrets.token_urlsafe(48))"`
- `DATABASE_URL`: `sqlite:///./aios_dev.db` for a quick start, or a PostgreSQL URL
- `ADMIN_EMAIL`: the first Super Admin account (created at startup while no active Super Admin exists)

Create the schema, set the admin password, and start the API:

```powershell
alembic upgrade head
python -m app.cli set-password --email <admin-email> --temporary
uvicorn app.main:app --host localhost --port 8000
```

`--host localhost` listens on both IPv4 and IPv6 loopback. Add `--reload` while editing backend code; note that reload mode binds IPv4 only, which can add a short delay on Windows.

`set-password` prompts for the password (it is never passed on the command line or stored in plain text). `--temporary` forces a change at first sign-in. Alternatively, set `ADMIN_BOOTSTRAP_PASSWORD` in `backend/.env` for development only; it is applied once, marked for rotation, and rejected when `APP_ENV=production`.

### 2. Frontend

```powershell
cd frontend
npm install
copy .env.example .env                 # VITE_API_BASE_URL=http://localhost:8000
npm run dev
```

Open http://localhost:5173. Use `localhost` (not `127.0.0.1`) so the session cookie and CORS origin match.

| URL | Purpose |
| --- | --- |
| http://localhost:5173 | Web app |
| http://localhost:8000/api | REST API |
| http://localhost:8000/api/docs | OpenAPI docs (disabled in production) |
| http://localhost:8000/api/system/health | Health check |

## External services

Every integration is configured in `backend/.env` only. Until it is configured, the related actions stay disabled and the UI shows a setup-required state.

| Module | Variables |
| --- | --- |
| Google Sign-In | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (optional `GOOGLE_REDIRECT_URI`) |
| Email verification codes | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM`, `SMTP_SECURITY`. In development without SMTP, codes are printed in the backend log |
| AI Chat | `OPENAI_API_KEY` / `GEMINI_API_KEY` / `LOCAL_LLM_BASE_URL`, then pick the provider and model in Settings → AI Models |
| WhatsApp | `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET` |
| Voice calls | Exotel account (SID, API key/token, ExoPhone), saved in Voice → Settings (token encrypted) or `TELEPHONY_*` in `.env`; the AI voice uses `GEMINI_API_KEY` (Gemini Live, models in `GEMINI_LIVE_MODELS`). Needs the nginx WebSocket location in `deploy/nginx/aios.conf` |
| OS Manager | Per-system base URL and credentials, added in the app (encrypted at rest) |

## Production build

```bash
cd frontend && npm ci && npm run build      # outputs frontend/dist, API on same origin (/api)
```

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). Do not deploy until the items in its checklist are done.

## Security notes

- `backend/.env`, `frontend/.env` and local databases are git-ignored. Never commit them.
- No credentials are present in frontend code; all provider calls go through the backend.
- See [docs/SECURITY.md](docs/SECURITY.md) for the authentication, session and approval model.
