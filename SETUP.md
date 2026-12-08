# SETUP — clone to running QASCADE

This repository is a **full-stack Next.js 16 app plus a separate Playwright/FFmpeg worker**:

- Next.js web/API and QASCADE UI
- Neon Postgres for users, runs, jobs, cases and findings
- Neon Auth for email/password and Google sign-in
- A Postgres-backed queue (`qa_jobs`)
- Two Playwright/Chromium worker containers by default
- A shared Docker volume for screenshots, recordings, reports, fixtures and live frames

The web app never launches Chromium. The worker does.

---

## 0. Prerequisites

| Requirement | Notes |
|---|---|
| Node.js 22+ | `node --version` |
| npm | comes with Node |
| Git | to clone |
| Docker Desktop + Compose | recommended; Playwright/FFmpeg run in containers |
| Neon account | free Postgres + Auth |
| OpenAI-compatible LLM | API key, base URL, model that supports tool calls |
| FFmpeg | only for non-Docker local runs |
| Chromium | only for non-Docker local runs (`npx playwright install chromium`) |

---

## 1. Clone and create `.env.local`

```bash
git clone https://github.com/Subrat-ojha/QASCADE-Backend.git
cd QASCADE-Backend
cp .env.example .env.local
```

Never commit `.env.local`. It is already gitignored.

---

## 2. Create your own Neon project

Do **not** use somebody else's Neon project. Each clone needs its own project, auth users and database.

```bash
npm i -g neon
neon auth              # human step: sign in through the browser
neon projects create --name qascade --region-id aws-ap-southeast-1
```

Use a region that supports Neon Auth, for example `aws-ap-southeast-1`, `aws-us-east-1`, `aws-us-east-2` or `aws-eu-central-1`.

Link the project and apply `neon.ts` (it declares `auth: true`):

```bash
neon link --project-id <project-id> --no-env-pull
neon deploy --no-env-pull -y
neon env pull --file .env.neon
```

`neon env pull` writes variables such as:

- `DATABASE_URL`
- `DATABASE_URL_UNPOOLED`
- `NEON_AUTH_BASE_URL`
- `NEON_AUTH_JWKS_URL`

Merge those into `.env.local` (or copy them from the Neon console). Keep your existing LLM values.

Generate the auth cookie secret:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Set it in `.env.local`:

```dotenv
NEON_AUTH_COOKIE_SECRET=<generated value>
```

If Postgres reports `connection is insecure`, append `sslmode=require` to `DATABASE_URL`:

```text
...?sslmode=require
```

### Auth domains

Add every origin users will open:

```bash
neon neon-auth domain add http://localhost:3211
neon neon-auth domain add http://localhost:3000
```

When you expose the app publicly, add that HTTPS origin too.

### Google sign-in (optional)

Email/password works without Google. To enable Google:

```bash
neon neon-auth oauth-provider add --provider-id google
```

That uses Neon's shared development OAuth app. For production, create your own Google OAuth client and add the redirect URI:

```text
<NEON_AUTH_BASE_URL>/callback/google
```

Then add the provider with your client ID and secret. See `DEPLOY.md`.

---

## 3. Configure the LLM

Set these in `.env.local`:

```dotenv
LLM_API_KEY=...
LLM_BASE_URL=https://provider.example/v1
LLM_MODEL=...
LLM_VISION=true
```

The client appends `/chat/completions` to `LLM_BASE_URL`. The model must support tool calls. Image input is enabled by default; set `LLM_VISION=false` for a text-only model.

Without a provider key, `POST /api/sessions` returns 400 and `/api/runtime` reports `configured: false`.

---

## 4. Apply the database schema

```bash
npm run db:migrate
```

Expected output:

```text
Database schema applied.
```

The schema is `db/schema.sql`; it creates `qa_sessions` and `qa_jobs`.

---

## 5. Run with Docker (recommended)

```bash
docker compose --profile tools run --rm migrate
docker compose up -d --build
docker compose ps
```

Expected:

- `qa-agent-web-1` healthy on `http://localhost:3211`
- `qa-agent-worker-1` and `qa-agent-worker-2` running
- one shared volume `qa-agent_qa-data`

Open **http://localhost:3211**. The first page redirects to `/auth/sign-in`.

Useful commands:

```bash
docker compose logs -f web
docker compose logs -f worker
docker stats
docker compose down
```

`docker compose down` keeps the data volume. `docker compose down -v` deletes artifacts and frames (not Neon data).

---

## 6. Run locally without Docker

Terminal 1:

```bash
npm ci
npx playwright install chromium
# install FFmpeg and make sure it is on PATH, or set FFMPEG_PATH
npm run db:migrate
npm run build
npm start
```

Terminal 2:

```bash
npm run worker
```

`npm start` uses port 3000 by default. Add `http://localhost:3000` as a Neon Auth trusted domain.

For a single-process local run:

```dotenv
RUNNER_MODE=inline
```

With `inline`, the web process runs orchestration itself and no worker is needed. Use `queue` for Docker/production.

---

## 7. Create the first account

Open the app and use **Create an account**.

`SIGNUP_ALLOWLIST` is empty by default, which means **anyone with the URL can sign up**. To restrict email/password signup to specific people:

```dotenv
SIGNUP_ALLOWLIST=you@example.com,teammate@example.com
```

Then recreate the web container:

```bash
docker compose up -d --force-recreate web
```

Notes:

- Empty = open signup.
- Comma-separated = restricted to those emails.
- Google signups are governed separately by the Neon Auth provider; the email allowlist does not block Google.
- `ALLOW_PRIVATE_TARGETS=false` is the safe default. It blocks localhost, private IPs, `.local`, `.internal` and metadata hosts. Set it to `true` only for trusted local targets.

---

## 8. Verify the setup

### Runtime

```bash
curl http://localhost:3211/api/runtime
```

Expect `"configured": true` and `"browser": "Chromium"`.

### Auth

1. Open `/auth/sign-in`.
2. Create an account.
3. You should land on `/overview`.
4. Sign out, sign in again, and confirm the session survives a reload.

### A real test run

Use a narrow, fast request such as:

```text
https://example.com

Check the page title, the main heading, and that the page loads without a console error. Do not follow external links.
```

Watch:

```bash
docker compose logs -f worker
```

You should see:

```text
[worker ...] waiting for jobs
[worker ...] claimed <session-id>
```

The UI should show Activity, Cases, Console, Network and Controls, and the run should end `complete`.

### A bug clip

A finding only gets a focused video after the worker:

1. calls `begin_reproduction`
2. redoes the failing steps
3. calls `report_bug`
4. records the failed case with the returned bug ID

A failed case without a reported bug is shown with an explicit “no focused bug video” note. That is intentional; the app does not pretend a full-session recording is a bug reproduction.

---

## 9. Configuration reference

| Variable | Default | Purpose |
|---|---|---|
| `LLM_API_KEY` | required | Provider key |
| `LLM_BASE_URL` | OpenCode Go | OpenAI-compatible base URL |
| `LLM_MODEL` | provider-specific | Model supporting tools |
| `LLM_INPUT_PRICE_PER_MTOK` | unset | Optional. US dollars per million input tokens, for the dashboard's cost estimate |
| `LLM_OUTPUT_PRICE_PER_MTOK` | unset | Optional. US dollars per million output tokens, for the dashboard's cost estimate |
| `LLM_VISION` | `true` | Screenshot input |
| `DATABASE_URL` | required | Neon pooled connection |
| `DATABASE_URL_UNPOOLED` | optional | Neon direct connection |
| `NEON_AUTH_BASE_URL` | required | Neon Auth branch URL |
| `NEON_AUTH_COOKIE_SECRET` | required | 32+ character cookie secret |
| `CREDENTIALS_KEY` | derived from `NEON_AUTH_COOKIE_SECRET` | Encrypts per-run test-account credentials; web and worker must share it |
| `RUNNER_MODE` | `queue` | `queue` or `inline` |
| `MAX_RUNS_PER_DAY` | `10` | Per-user daily runs |
| `MAX_ACTIVE_RUNS` | `2` | Per-user running/queued runs |
| `MAX_WORKERS_PER_USER` | `4` | Planner ceiling per run |
| `MAX_STEPS_PER_RUN` | `80` | Model turns per worker |
| `QA_MAX_WORKERS` | `8` | Global planner ceiling |
| `QA_CONCURRENCY` | `2` | Active workers inside one run |
| `MAX_STEPS` | `80` | Base per-worker turn budget |
| `QA_FOLLOW_UP_WAIT_MIN` | `10` | Minutes a finished worker keeps its browser open for the owner's next message, when the owner messaged it or asked it to wait (0 to 60; 0 closes at once). A waiting worker keeps its concurrency lane |
| `ALLOW_PRIVATE_TARGETS` | `false` | Allow localhost/private targets |
| `SIGNUP_ALLOWLIST` | empty | Open signup; set emails to restrict |
| `HEADLESS` | `true` | `false` shows the worker browser |
| `JIRA_BASE_URL` | empty | Jira Cloud site, e.g. `https://your-team.atlassian.net`. Empty disables Jira |
| `JIRA_EMAIL` | empty | Atlassian account that creates the issues |
| `JIRA_API_TOKEN` | empty | API token for that account |
| `JIRA_PROJECT_KEY` | empty | Project that receives findings, e.g. `QA` |
| `JIRA_ISSUE_TYPE` | `Bug` | Issue type name in that project |
| `APP_URL` | empty | Public app URL for evidence links inside Jira issues |

**Jira.** With the four `JIRA_*` values set, each finding's detail page shows **Create Jira issue**. It files the title, description, steps, expected/actual result and provenance, attaches the saved screenshot, and labels the issue `qascade` and `qascade-severity-<level>`. A finding can be filed once; afterwards the button links to the issue. All issues are created by the configured account. Run `npm run db:migrate` after upgrading so the `qa_jira_issues` table exists.

Planner team size is **task-derived**, not user-selected. `MAX_WORKERS_PER_USER` and `QA_MAX_WORKERS` are ceilings, not fixed counts.

The two worker containers are **concurrent run slots**. A single run can still plan multiple workers internally.

---

## 10. Agent setup protocol

Agents cloning this repo should follow this order:

1. Read `AGENTS.md`, `SETUP.md`, `DEPLOY.md`.
2. Do not run Neon browser login on the human's behalf; if Neon is unauthenticated, ask the human to run `neon auth`.
3. Never commit:
   - `.env.local`
   - `.neon`
   - `data/`
   - `research/`
   - recordings, screenshots or downloads
4. Use `npm run build` as the TypeScript/build gate; there is no configured `npm test` or lint script.
5. Verify behavior in a real browser, not only by build output.
6. Do not weaken:
   - ownership checks (`getOwnedSession`, `listSessions(ownerId)`, `listFindings(ownerId)`)
   - SSRF checks in `lib/safety.ts`
   - the queue/cancel/stale-job behavior
   - the failed-case → reported bug ID rule
7. When adding an AI tool, update all three places in `lib/tools.ts`:
   - `toolSchemas`
   - `runTool`
   - `describeCall`
   - plus `PAGE_TOOLS` if it changes the page
8. Do not paste `docker compose config` output into logs; it prints resolved environment values.
9. For UI changes, verify the main flows: sign-in, new run, live workspace, cases, findings, replay, settings.
10. For deployment, keep web and worker on the same host/volume unless you have moved artifacts to object storage and live frames to Redis/SSE.

---

## 11. Troubleshooting

| Symptom | Fix |
|---|---|
| `POST /api/sessions` 400 “LLM_API_KEY is not set” | Set `LLM_API_KEY` and restart/recreate the web container |
| Postgres “connection is insecure” | Add `sslmode=require` to `DATABASE_URL` |
| Auth redirects to an invalid domain | `neon neon-auth domain add <origin>` |
| Sign-in loop or all API calls 401 | Check `NEON_AUTH_BASE_URL`, `NEON_AUTH_COOKIE_SECRET`, and recreate the web container |
| Run stays queued / worker idle | Check `RUNNER_MODE=queue`, `docker compose ps`, worker logs; confirm a worker is running |
| Worker claims but no progress | Verify LLM base/model/key inside the **worker** container; check the session events and worker logs |
| `Executable doesn't exist` for Chromium | Local: `npx playwright install chromium`. Docker: use the worker image |
| Bug clip fails | Ensure FFmpeg is installed (web image includes it); the source worker must be complete and have a focused reproduction |
| Failed case has no video | No `report_bug` was recorded. Re-run the case; the new enforcement requires a bug ID or a blocked/not-applicable outcome |
| Local target blocked | `ALLOW_PRIVATE_TARGETS=true` only on a trusted machine |
| Docker memory pressure | Scale workers to 1, reduce `MAX_WORKERS_PER_USER`, or give Docker more memory |
| Neon free limits | Check storage, connections and Auth usage in the Neon console |
| Port 3211 occupied | Stop the old process/container or change the Compose port mapping |

---

## 12. Security checklist before sharing the URL

- [ ] `.env.local` is not committed and not baked into an image.
- [ ] `NEON_AUTH_COOKIE_SECRET` is unique to this deployment.
- [ ] The LLM key is valid and not shared.
- [ ] `SIGNUP_ALLOWLIST` is set if the beta is invite-only.
- [ ] Google is disabled or intentionally public.
- [ ] `ALLOW_PRIVATE_TARGETS=false`.
- [ ] HTTPS is terminated by Cloudflare Tunnel or a reverse proxy.
- [ ] Neon Auth has the public origin as a trusted domain.
- [ ] You have a backup plan for the `qa-data` volume and Neon.
- [ ] Per-user quotas are appropriate.
- [ ] If Jira is enabled, `JIRA_API_TOKEN` belongs to an account that can only create issues in the intended project.

## 13. Public deployment

See **[DEPLOY.md](DEPLOY.md)** for:

- Oracle Cloud Always Free ARM
- Google Cloud e2-micro
- Cloudflare Tunnel / named tunnel
- Docker operations
- Google OAuth production credentials
- Backups and capacity
