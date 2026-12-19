# StockZoro Digital Shop — 100% Standalone Open-Source Full-Stack Edition

Complete self-hostable digital storefront with:
- Obsidian Black Storefront Website (`/`)
- Telegram Mini App (`/app`)
- Reseller Portal (`/reseller`)
- Admin Control Vault (`/ctrl-vault-9x7k2m4q`)
- Automated 24/7 Telegram Bot (webhook + DB deduplication)
- Automated USDT BEP20 payment & custom deposit verification

Zero platform lock-in. Runs as **one single all-in-one server** serving both the React frontend and Express API + Bot + BscScan watcher.

---

## Option 1: Deploy on Railway (Easiest All-in-One)
1. Push this repo to GitHub.
2. In Railway, create a new project -> **Add PostgreSQL**.
3. Click **Add Service -> GitHub Repo** and select this repository (`railway.toml` + `Dockerfile` are detected automatically).
4. Set environment variables: `DATABASE_URL` (link from Railway Postgres), `PUBLIC_APP_URL` (`https://yourdomain.com`), `SESSION_SECRET`, `TELEGRAM_BOT_TOKEN`, `BSCSCAN_API_KEY`.
5. Attach your Cloudflare custom domain in Railway Settings -> Domains.

## Option 2: Deploy on Render (1-Click Blueprint)
1. Push this repo to GitHub.
2. In Render, click **New -> Blueprint** and select this repository (`render.yaml` provisions both PostgreSQL and the Docker Web Service automatically).
3. Enter `PUBLIC_APP_URL`, `TELEGRAM_BOT_TOKEN`, and `BSCSCAN_API_KEY`.

## Option 3: Deploy on Any Linux VPS with Docker (1 Command)
```bash
cp .env.example .env
# Edit .env with your domain, TELEGRAM_BOT_TOKEN, SESSION_SECRET, POSTGRES_PASSWORD
docker compose up -d --build
```
Point your Cloudflare DNS or Cloudflare Tunnel to `http://localhost:8080`.
