# New Voice Agent — implementation and validation report

Status: **the independent builder and sandbox are implemented; the full production upgrade is not complete.** The missing production features are listed explicitly below and labeled unavailable in the application. Publishing this module does not enable those unfinished integrations.

## Architecture and implementation plan

The existing application uses React/TypeScript with theme-aware UI primitives, a cookie/CSRF-authenticated FastAPI API, SQLAlchemy/Alembic, server-side AI provider adapters, and a Gemini Live client. The legacy Exotel bridge persists directly into legacy call tables, so routing new agents through that bridge would violate the isolation requirement.

The implementation follows this sequence:

1. Register an independent `/new-voice` frontend route and `/api/new-voice` API namespace. Add the sidebar entry immediately after Voice Agent.
2. Add separate agent, document, run/audit and memory tables through an additive migration.
3. Reuse shared form, card, button, modal, typography and theme components. Keep configuration left and testing right on large screens; stack on smaller screens.
4. Implement owner-scoped agent configuration, text knowledge retrieval, real AI chat requests, a fixed internal-function allowlist, explicit mocks, simulations, structured extraction and approved memory.
5. Reuse `LiveSession` directly through a new authenticated browser WebSocket. Do not invoke the legacy call bridge, phone dispatch or WhatsApp services.
6. Validate authorization and isolation using temporary databases and provider test doubles; run browser checks; verify the production frontend build. Apply only the additive migration to the confirmed local development database.

## Completed features

| Area | Implemented behavior |
| --- | --- |
| Navigation and isolation | Separate sidebar entry, route, API, components and tables. Legacy source files and theme files are unchanged. |
| Basic configuration | Name, description, chat provider/model, instructions, greeting, English/Tamil/automatic language, Gemini voice and readiness status. Inactive drafts can be tested. Active is a readiness flag; it does not enable phone dispatch. |
| Advanced configuration | Ten collapsible sections. Implemented controls are validated and persisted. Unsupported features are described rather than shown as working controls. |
| Functions | Create/enable named functions with parameters and descriptions. The chat model can select an enabled function. Cached internal system status requires `os.manage`; customer/appointment operations accept explicit sandbox mocks only. Unknown, disabled or unexpected-parameter tool requests are blocked. Tool results and audit events are recorded. |
| Knowledge | Upload/list/delete UTF-8 TXT, Markdown and JSON documents, up to 200 KB each and 50 per agent. Store business information and knowledge instructions. Keyword-ranked retrieval includes source names in chat results. |
| Chat testing | Real requests through existing Gemini, OpenAI-compatible or local provider adapters; configured model override; optional fallback provider; conversation reset; variables, mock results and tool execution output. No hardcoded production replies. |
| Browser audio | Microphone capture using AudioWorklet, 16 kHz PCM upstream, Gemini Live audio playback, mute/unmute, microphone amplitude visualization, elapsed time, interruptions, input/output transcripts, configurable duration and silence limits, disconnect cleanup and persisted test history. No Exotel call or audio recording. |
| Speech | Gemini provider and server-managed Live model fallback order. Voice, language, tone and response-behavior instructions. Interruption handling is provider controlled. |
| Cost | Optional per-minute rate and currency, displayed as an estimate and recorded in audio history. Not token-based usage accounting or a provider invoice. |
| Simulations | Up to ten independent scenarios per run, real AI requests, case-insensitive expected-text checks, pass/fail, execution time and errors. Save/load scenarios with variables and mocks as a test suite. |
| Extraction | Explicitly extract structured JSON from current chat or audio transcripts. Configurable fields; unspecified facts return null; unexpected keys are removed; invalid JSON produces an error. Results are recorded. |
| Memory | Explicit approval required; enable/disable retrieval; customer test keys; review/update/delete preferences or summaries; configurable retention. Expired memories are deleted on access and excluded from retrieval. |
| Security | Existing session and CSRF enforcement; `voice.manage`; owner isolation; WebSocket Origin/CSRF checks and periodic session revalidation; bounded inputs; no arbitrary HTTP tools; production-write blocking; basic email/phone string redaction in stored logs and approved memory. Provider credentials remain in existing server configuration. No new credential fields are accepted. |
| Audit/history | Agent changes, document changes, chat/tool results, simulations, audio sessions, extraction and memory approval/deletion events. Latest 100 records available in the UI. Agent deletion also deletes its own history. |

## Pending features — require further implementation

These are **not implemented**, not merely hidden behind missing credentials:

- Independent Exotel inbound/outbound call automation, caller ID configuration, its own call state/callback handling, recording consent and recording access, provider hangup and human handover. The legacy bridge cannot safely be reused unchanged for new-table persistence.
- Production customer/appointment lookup, record creation and updates. Current customer/appointment functions are sandbox mocks; real writes are blocked. Approved internal endpoint contracts, mapping and a separate production approval/execution workflow must be added.
- Webhook configuration and dispatch, authentication/signatures, event delivery, retry scheduling and delivery logs.
- MCP server configuration, authentication, approved discovery, tool permissions, connection tests and execution history.
- Exact speech-speed control, configurable provider voice activity detection, and a user-selectable Live model per agent. Live models currently come from the existing server configuration.
- Automatic post-call extraction and automatic summary saving. Extraction is explicitly initiated; memory is explicitly reviewed and approved.
- Multi-turn customer simulation generation. Current scenarios are independent single-prompt tests with deterministic text-match assertions, not an LLM judge.
- PDF/DOCX parsing, embeddings/vector retrieval, scheduled memory-retention cleanup, audio customer-memory retrieval, token-metered costs, and immutable long-term audit storage.
- Shared/team access policy beyond owner-only access, distributed concurrency/rate controls, and end-to-end live-provider/telephony validation.

Prompt instructions are defense in depth, not a guarantee against prompt injection. The actual enforcement boundary is the fixed tool allowlist, owner/role checks and absence of production action dispatch. Pattern redaction is not comprehensive PII detection. Use dummy information in variables and mocks; saved test-suite fixtures are intentionally preserved verbatim for reproducibility.

## New files

- `backend/app/api/new_voice.py`
- `backend/app/models/new_voice.py`
- `backend/app/schemas/new_voice.py`
- `backend/app/services/new_voice.py`
- `backend/app/services/new_voice_audio.py`
- `backend/migrations/versions/20261214_a18d37e9b501_new_voice.py`
- `backend/tests/test_new_voice.py`
- `backend/tests/test_new_voice_migration.py`
- `backend/tests/browser_new_voice.py`
- `frontend/src/modules/new-voice/AgentBuilder.tsx`
- `frontend/src/modules/new-voice/TestPanel.tsx`
- `frontend/src/modules/new-voice/JsonEditor.tsx`
- `frontend/src/modules/new-voice/useBrowserAudio.ts`
- `frontend/src/modules/new-voice/types.ts`
- `frontend/public/new-voice-pcm.js`
- `docs/NEW_VOICE_AGENT.md`

## Shared files modified

Application registration changes:

- `frontend/src/layouts/navigation.ts`: sidebar entry.
- `frontend/src/App.tsx`: lazy component and route.
- `backend/app/api/__init__.py`: register the new API router.
- `backend/app/models/__init__.py`: register/export the new models for metadata and migrations.

Deployment preparation, authorized separately on December 14, 2026:

- `.github/workflows/deploy.yml`: run the backend regression suite before deployment.
- `deploy/nginx/aios.conf`: dedicated New Voice Agent audio WebSocket location; legacy locations unchanged.
- The microphone AudioWorklet is served from a same-origin file so the existing production Content Security Policy needs no relaxation.

No changes to existing Voice Agent components, services, routes, schemas or tables; no changes to AI Chat, WhatsApp, OS Manager, Tracker, global CSS, theme settings or dependency manifests.

## Database changes

Migration `a18d37e9b501`, parent `7c3e5a91d2b4`, adds:

- `new_voice_agents`: owner and validated configuration JSON.
- `new_voice_documents`: agent-scoped plain-text knowledge.
- `new_voice_runs`: separate test/audit history and saved test suites.
- `new_voice_memories`: approved customer-keyed memory, unique per agent/customer.

The migration does not alter legacy tables. Downgrade removes only these four new tables (and therefore their data).

The workspace was verified as **development SQLite**, not production PostgreSQL. The migration was applied locally after tests passed. Backup: `backend/aios_dev.before_new_voice.db` (ignored by Git). Hash comparisons verified that every pre-existing table's contents were unchanged after migration. The backup contains application data and should remain local.

The initial implementation tests used SQLite. Deployment preparation subsequently verified the existing production PostgreSQL service and created a restricted server-side backup under `/var/backups/aios-new-voice/` before release. Production migration execution is handled by the established GitHub Actions deployment job; its successful completion and post-release checks are the release evidence.

## Validation results

- `python -m unittest discover -s tests -v`: **23 tests passed**.
- Includes real session/CSRF handling, owner isolation, validation, provider failure, fallback, knowledge retrieval, tool allowlisting, mocked writes, extraction, memory approval/expiry, test-suite persistence, WebSocket authorization and audio history.
- Migration test upgrades a temporary database from the prior revision, checks all legacy table definitions and seeded voice data, then downgrades and verifies only new tables were removed.
- Legacy `/api/agents` regression: response and stored legacy agent data remain unchanged across new-agent create/update/delete operations.
- `npm run build`: **passed**, including strict TypeScript checking and Vite production output.
- Playwright/Chromium with an in-memory backend and a clearly isolated provider fixture: **passed** navigation order, create/save/reload, document upload, chat, simulation, test-suite save, unavailable-audio state, Default/Dark/Multi Theme rendering, 768 px and 390 px overflow checks, and no JavaScript exceptions.
- `git diff --check`: **passed**.

The tests deliberately do not make paid provider requests, real calls or real WhatsApp sends. Browser microphone conversation with a live Gemini account, actual Exotel regression calls, production PostgreSQL and external integrations are **not verified**. TestClient emits an upstream httpx deprecation warning; tests still pass.

## Running and integration requirements

Open `/new-voice` after starting the existing backend and frontend. A user needs `voice.manage`; agents are private to their creator. Save configuration before testing. Chat uses existing server provider credentials and defaults. Browser audio requires HTTPS or localhost, microphone permission, `GEMINI_API_KEY`, valid `GEMINI_LIVE_MODELS`, and an allowed frontend Origin. Both input and output use the existing Gemini Live protocol adapter.

The deployment template includes a dedicated reverse-proxy WebSocket location for `/api/new-voice/agents/<id>/audio`. During deployment preparation, the matching location was installed on `aivoice.drawlead.com`, using its existing backend port 8001, after backing up the site configuration. `nginx -t` passed and nginx was reloaded. Existing legacy stream and callback locations were preserved.

Before completing the remaining integrations, supply approved internal customer/appointment API contracts, authorization/approval roles, webhook destinations and authentication methods, MCP server/tool allowlists, and the independent Exotel call-flow requirements. Do not put credentials in documents or client configuration. The user authorized deployment of the implemented builder/sandbox with these limitations; unfinished production integrations remain unavailable until implemented and validated.

To rerun the optional browser check, install Playwright in a test environment, start Vite on port 5187 with `VITE_API_BASE_URL=http://localhost:8197`, then run `python tests/browser_new_voice.py` from `backend`. It starts its own isolated backend; it never bootstraps or writes to the actual application DB. `PLAYWRIGHT_CHROMIUM_EXECUTABLE` may point to an already installed Chromium binary.
