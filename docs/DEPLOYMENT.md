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
SMTP_FROM=Ai Voice Vision <no-reply@<domain>>
SMTP_SECURITY=starttls
```

## External console settings

- **Google Cloud** → OAuth client (Web): authorized JavaScript origin `https://<domain>`. For redirect mode, set the redirect URI to `https://<domain>/api/auth/google/callback`.
- **Meta for Developers** → WhatsApp webhook: callback URL `https://<domain>/api/whatsapp/webhook`, verify token = `WHATSAPP_VERIFY_TOKEN`, subscribe to `messages`.
- **Exotel** → save the account in Voice → Settings, which shows the two URLs to use: the Voicebot applet URL (`wss://<domain>/api/voice/exotel/stream/<token>`) for the inbound flow, and the status callback. Outbound calls need Exotel's Connect Voice AI enabled on the account, or a flow (App ID) containing that Voicebot applet. The WebSocket needs the `/api/voice/exotel/stream/` location from `deploy/nginx/aios.conf`; the automatic deploy does not change nginx, so add it by hand once.

## Updating

Pushing to `main` on GitHub deploys automatically, through `.github/workflows/deploy.yml`. The scripts target the production server's layout: code in `/opt/aivoiceagent` and the `aivoiceagent-backend` service.

1. **Build and check** runs on every push and pull request. It runs `npm ci` and `npm run build` for the frontend. For the backend it installs the requirements, compiles, runs `alembic upgrade head` on a throwaway SQLite database, and imports the app.
2. **Deploy to production** runs only for `main`, after the build passes. It sends the commit as a git bundle over SSH to the server user `aiosdeploy`, whose key can run nothing but `deploy <commit id>`. On the server, `/usr/local/sbin/aios-deploy` (source: `deploy/server/aios-deploy`) then:
   - refuses to deploy if the commit is not a fast-forward of the deployed one, or if the server checkout has local changes;
   - installs backend requirements (wheels only) or frontend packages, but only when their files changed;
   - builds the frontend into `dist.new`, as the app user;
   - waits until no phone call is going, because restarting the API cuts live calls off. It asks the running API (`/api/voice/live-calls`, answered only on the server itself, not through nginx) for the calls it is carrying and the outgoing calls still ringing. It waits before the migrations and again before the restart, for 12 minutes in all; if calls are still going then, the deploy fails and the previous version keeps running, so run it again later;
   - runs migrations as the app user, swaps in the new build (the previous one stays in `dist.prev`), restarts the API and checks `/api/system/health`;
   - if any step fails, restores the previous code and build. Database migrations are not rolled back.

   A call that comes in during the few seconds the API takes to restart still fails to connect.

   Every run is logged in `/var/log/aios-deploy.log`. To deploy again without a new commit, go to Actions → Build and deploy → Run workflow on `main`.

Repository secrets (Settings → Secrets and variables → Actions):

| Secret | Value |
| --- | --- |
| `DEPLOY_HOST` | Server IP address or hostname |
| `DEPLOY_SSH_KEY` | Private half of the `aiosdeploy` deploy key (ed25519, no passphrase) |
| `DEPLOY_KNOWN_HOSTS` | `<host> ssh-ed25519 <key>`, taken from the server's `/etc/ssh/ssh_host_ed25519_key.pub` |

One-time server setup, as root (already done on the production server):

```bash
install -m 0755 deploy/server/aios-deploy /usr/local/sbin/aios-deploy
install -m 0755 deploy/server/aios-deploy-ssh /usr/local/bin/aios-deploy-ssh
useradd --system --home-dir /var/lib/aiosdeploy --create-home --shell /bin/sh aiosdeploy
usermod -p '*' aiosdeploy
install -m 0755 -d /var/lib/aiosdeploy/.ssh      # root-owned: the deploy user cannot change its keys
echo 'restrict,command="/usr/local/bin/aios-deploy-ssh" <public key>' > /var/lib/aiosdeploy/.ssh/authorized_keys
echo 'aiosdeploy ALL=(root) NOPASSWD: /usr/local/sbin/aios-deploy' > /etc/sudoers.d/aiosdeploy
chmod 0440 /etc/sudoers.d/aiosdeploy && visudo -c
install -o aivoiceagent -g aivoiceagent -d /var/cache/aios-deploy /var/cache/aios-deploy/npm
```

After changing a file in `deploy/server/`, install it on the server again. The server does not update its own copies.

## Version label

The version in the bottom-right corner is set when the frontend is built: `<base>.<build>`.

- `base` (major.minor.patch) is in `frontend/version.json`. Change it for a new release line; the build number then restarts at 0.
- `build` counts the commits made since `frontend/version.json` last changed, so every commit raises it by one.

Commit before building, and build from a full git clone (not a shallow one or a copy without `.git`), or the build number is wrong. To set the version by hand, run the build with `APP_VERSION=1.2.3.4`. The local dev server works out the version when it starts, so restart it to see a new number.
