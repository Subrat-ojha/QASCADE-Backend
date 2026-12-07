# Deploying QASCADE as a private beta

QASCADE is now a multi-user private beta:

- Next.js web/API with Neon Auth (email/password + Google)
- Neon Postgres for accounts, runs, worker jobs, cases and findings
- A separate Chromium/FFmpeg worker container
- A Postgres-backed job queue (`qa_jobs`)
- Per-run fixtures
- Per-user ownership checks and quotas
- Artifacts and live frames shared through a Docker volume

The web app never launches Chromium. The worker does.

```
Browser → Next.js web/API → Neon Postgres
                         → shared data volume
                         → queue jobs
                                      ↓
                              worker container (Chromium + FFmpeg)
                                      ↓
                              model provider / mail.tm
```

## 1. Neon project and Auth

The repository is linked to a Neon project with Auth enabled (`neon.ts` declares `auth: true`). If you are setting up a fresh project:

```bash
neon projects create --name qa-agent-prod --region-id aws-ap-southeast-1
neon link --project-id <project-id> --no-env-pull
neon deploy --no-env-pull -y
neon env pull --file .env.neon
```

Merge the Neon variables into `.env.local` (or copy `.env.example` and fill them). Keep the values out of source control.

Generate the cookie secret:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Set `NEON_AUTH_COOKIE_SECRET` to that value.

Apply the schema:

```bash
npm run db:migrate
```

## 2. Auth domains

Add every origin users will open:

```bash
neon neon-auth domain add http://localhost:3211
neon neon-auth domain add https://your-domain.example
```

Localhost ports are usually pre-approved, but adding them explicitly is harmless.

## 3. Google sign-in

Google is enabled on the Neon Auth branch with Neon's shared development OAuth app. The shared app is for development only and shows Neon branding.

For production, create a Google Cloud OAuth client:

1. Create an OAuth 2.0 Web application.
2. Add the redirect URI: `<NEON_AUTH_BASE_URL>/callback/google` (the exact Auth base URL is in `NEON_AUTH_BASE_URL`).
3. Add the app origin as an authorized JavaScript origin.
4. Replace the shared provider:

```bash
neon neon-auth oauth-provider add \
  --provider-id google \
  --oauth-client-id <google-client-id> \
  --oauth-client-secret <google-client-secret>
```

You can also add the credentials in the Neon console.

## 4. Run locally without Docker

Terminal 1:

```bash
npm run build
npm start
```

Terminal 2:

```bash
npm run worker
```

The web app expects `RUNNER_MODE=queue`; the worker claims queued runs from Postgres. If you set `RUNNER_MODE=inline`, the web process runs orchestration itself and no worker is needed (useful for quick local development).

Open `http://localhost:3211` (or the port configured in `.env.local`).

## 5. Run with Docker

One-time migration:

```bash
docker compose --profile tools run --rm migrate
```

Start web and worker:

```bash
docker compose up --build -d
docker compose logs -f web worker
```

- Web: `http://localhost:3211`
- Worker: polls Neon and writes artifacts/frames to the `qa-data` volume
- Named volume: `qa-data` (Postgres data stays in Neon)

Start a second worker if you want more queue capacity:

```bash
docker compose up -d --scale worker=2
```

Stop without deleting the volume:

```bash
docker compose down
```

Delete all artifacts/frames (does not delete Neon data):

```bash
docker compose down -v
```

## 6. Put it on the internet from a laptop

### Option A — Cloudflare Quick Tunnel (fastest)

```bash
cloudflared tunnel --url http://localhost:3211
```

Copy the generated `https://…trycloudflare.com` URL and add it as a Neon Auth trusted domain:

```bash
neon neon-auth domain add https://<generated-host>
```

Open the URL, sign up, and use the app. Quick Tunnel URLs change when restarted.

### Option B — Cloudflare Named Tunnel (stable hostname)

1. Create a tunnel in the Cloudflare dashboard.
2. Point the public hostname at `http://web:3000` if the tunnel runs in Compose, or `http://localhost:3211` if it runs on the host.
3. Set `CLOUDFLARE_TUNNEL_TOKEN` in your shell.
4. Start the tunnel profile:

```bash
docker compose --profile tunnel up -d
```

Add the public hostname to Neon Auth as a trusted domain.

### Direct LAN access

Do not expose port 3211 directly to the internet. If you only need LAN access, use the host firewall to restrict the port to trusted devices. Terminate HTTPS at a reverse proxy or tunnel; Neon Auth cookies should not travel over plain HTTP outside localhost.

## 7. Environment variables

| Variable | Purpose |
|---|---|
| `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL` | OpenAI-compatible model provider |
| `LLM_VISION` | `false` disables screenshot input |
| `DATABASE_URL`, `DATABASE_URL_UNPOOLED` | Neon Postgres connection strings |
| `NEON_AUTH_BASE_URL` | Neon Auth branch URL |
| `NEON_AUTH_COOKIE_SECRET` | 32+ character cookie-signing secret |
| `RUNNER_MODE` | `queue` (worker) or `inline` (single process) |
| `SIGNUP_ALLOWLIST` | Empty allows anyone to sign up; a comma-separated email list restricts email/password signups |
| `MAX_RUNS_PER_DAY` | Per-user daily run limit (default 10) |
| `MAX_ACTIVE_RUNS` | Per-user simultaneous runs (default 2) |
| `MAX_WORKERS_PER_USER` | Per-run worker ceiling (default 4) |
| `MAX_STEPS_PER_RUN` | Per-run model-turn ceiling (default 80) |
| `ALLOW_PRIVATE_TARGETS` | Keep `false` on any internet-reachable deployment |
| `HEADLESS` | `false` opens the worker browser window |
| `WORKER_ID` | Optional worker identity in Postgres |
| `LOAD_ENV_FILE` | `false` when Docker injects environment variables |

## 8. Security boundaries

- **Ownership**: every session, finding, file, frame, replay and stop request is checked against the authenticated Neon Auth user.
- **SSRF**: target URLs are limited to HTTP/HTTPS; localhost, private/reserved IPs, `.local`, `.internal` and metadata hostnames are rejected. The worker browser also blocks private destinations for page loads, redirects and subresources. Set `ALLOW_PRIVATE_TARGETS=false` unless you are testing local targets on a trusted machine.
- **Browser isolation**: the worker runs in a container and never receives the web app's source or secrets beyond its environment.
- **Quotas**: daily runs, active runs, workers per run and model turns are capped per user.
- **Artifacts**: served only through authenticated, ownership-checked API routes.
- **Secrets**: keep `.env.local` out of images and source control. Never share the output of `docker compose config`; it prints resolved environment values. Rotate the Neon Auth cookie secret and provider keys if leaked.
- **Open signup**: `SIGNUP_ALLOWLIST` is empty, so anyone with the URL can create an email/password account and consume their per-user quota. Keep the URL private until you add global rate limits, abuse monitoring or billing. Set `SIGNUP_ALLOWLIST` to a comma-separated email list to restrict email/password signups. Google signups are governed by the Neon Auth provider; disable Google or use an approved identity provider if you need to restrict them too.

## 9. Operations

- **Backups**: artifacts/frames live in the `qa-data` Docker volume; Postgres lives in Neon (use Neon backups/branching). Back up the volume if recordings matter.
- **Restarts**: queued and running jobs are in Postgres. A worker restart marks stale running jobs as errors after the heartbeat window; the web app does not silently pass unfinished cases.
- **Capacity**: one worker container processes one run at a time. This beta is scaled to **2 workers**, so two runs execute concurrently and later runs stay queued in Postgres until a worker frees up. Five users are fine: the first two run and the rest wait. `MAX_ACTIVE_RUNS` is 2 per account; set it to 1 if you want five users to share the two slots fairly. Each run can have up to two active Chromium workers; monitor `docker stats` on a 4 GB Docker allocation and reduce capacity if memory pressure appears. Scale with `docker compose up -d --scale worker=2`.
- **Scaling**: the worker is stateless apart from the shared volume. Multiple workers can claim jobs with `FOR UPDATE SKIP LOCKED`. For multi-host workers, replace the shared data volume with S3-compatible object storage and Redis/SSE for live frames.
- **Cost control**: every user has run, worker and turn caps. Watch model and browser usage; the private beta has no billing.

## 10. Known limitations

- One shared data volume; multi-host workers need object storage.
- Live frames are throttled JPEGs on the shared volume, not a WebSocket stream.
- Console/network logs retain the latest 2,000 entries per worker; the UI shows the latest 1,000.
- The queue is single-attempt for stale workers; a crash marks the run failed rather than resuming it.
- No billing or plan enforcement beyond the quotas above.
- The agent is AI-driven; findings are agent-reported and require human review.
