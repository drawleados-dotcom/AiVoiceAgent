# Deployment (AWS EC2): not yet performed

Target: EC2 instance **AIOSSERVER**, region **ap-south-1**, Ubuntu, **t3.micro** (2 vCPU burstable, 1 GB RAM).

The layout is a single host: nginx serves the built SPA and proxies `/api` to uvicorn on `127.0.0.1:8000`, with PostgreSQL on the same instance (or Amazon RDS).

## Constraints on t3.micro

- 1 GB RAM: run **one** uvicorn worker (see `deploy/systemd/aios-backend.service`, `MemoryMax=450M`).
- Do not run local AI models on this instance. Use hosted providers, or point `LOCAL_LLM_BASE_URL` at a separate machine.
- Add a 1–2 GB swap file and tune PostgreSQL for low memory (`shared_buffers=128MB`, `max_connections=20`).
- Build the frontend on a workstation or in CI and copy `frontend/dist`, rather than running `npm run build` on the instance.

## Security group

| Port | Source | Purpose |
| --- | --- | --- |
| 22 | Your IP only | SSH |
| 80, 443 | 0.0.0.0/0 | nginx |
| 8000, 5432 | **closed** | API and PostgreSQL listen on localhost only |

## Steps

```bash
# 1. System packages
sudo apt update && sudo apt install -y python3.12-venv nginx postgresql certbot python3-certbot-nginx
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab

# 2. Database
sudo -u postgres createuser aios --pwprompt
sudo -u postgres createdb aios -O aios

# 3. App user and code (copy the repository to /opt/aios)
sudo useradd --system --home /opt/aios --shell /usr/sbin/nologin aios
sudo chown -R aios:aios /opt/aios

# 4. Backend
cd /opt/aios/backend
sudo -u aios python3.12 -m venv .venv
sudo -u aios .venv/bin/pip install -r requirements.txt
sudo -u aios cp .env.example .env && sudo chmod 600 .env   # fill in production values
sudo -u aios .venv/bin/alembic upgrade head
sudo -u aios .venv/bin/python -m app.cli set-password --email <admin-email> --temporary

# 5. Services
sudo cp /opt/aios/deploy/systemd/aios-backend.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now aios-backend
sudo cp /opt/aios/deploy/nginx/aios.conf /etc/nginx/sites-available/aios
sudo ln -s /etc/nginx/sites-available/aios /etc/nginx/sites-enabled/aios
sudo certbot --nginx -d <domain>
sudo nginx -t && sudo systemctl reload nginx
```

Production `backend/.env` essentials:

```
APP_ENV=production
SECRET_KEY=<new random value>
DATABASE_URL=postgresql+psycopg://aios:<password>@localhost:5432/aios
CORS_ORIGINS=https://<domain>
TRUSTED_HOSTS=<domain>
PUBLIC_API_URL=https://<domain>
FRONTEND_URL=https://<domain>
COOKIE_SECURE=true
ADMIN_BOOTSTRAP_PASSWORD=
# Required for email verification codes, unless an admin sets them in Settings → Email
SMTP_HOST=<smtp server>
SMTP_PORT=587
SMTP_USERNAME=<user>
SMTP_PASSWORD=<password>
SMTP_FROM=AIOS <no-reply@<domain>>
SMTP_SECURITY=starttls
```

## External console settings

- **Google Cloud** → OAuth client (Web): authorized JavaScript origin `https://<domain>`. For redirect mode, set the redirect URI to `https://<domain>/api/auth/google/callback`.
- **Meta for Developers** → WhatsApp webhook: callback URL `https://<domain>/api/whatsapp/webhook`, verify token = `WHATSAPP_VERIFY_TOKEN`, subscribe to `messages`.

## Updating

```bash
cd /opt/aios/backend && sudo -u aios .venv/bin/pip install -r requirements.txt && sudo -u aios .venv/bin/alembic upgrade head
sudo systemctl restart aios-backend
# replace /opt/aios/frontend/dist with the new build
```

## Version label

The version in the bottom-right corner is set when the frontend is built: `<base>.<build>`.

- `base` (major.minor.patch) is in `frontend/version.json`. Change it for a new release line; the build number then restarts at 0.
- `build` counts the commits made since `frontend/version.json` last changed, so every commit raises it by one.

Commit before building, and build from a full git clone (not a shallow one or a copy without `.git`), or the build number is wrong. To set the version by hand, run the build with `APP_VERSION=1.2.3.4`. The local dev server works out the version when it starts, so restart it to see a new number.
