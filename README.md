# QASCADE Backend — AI browser testing workspace

> Cloning this repo? Follow **[SETUP.md](SETUP.md)** for the complete Neon + Docker setup.

Private-beta, multi-user browser QA. A user signs in, submits a target URL and a natural-language brief, and task-specific Playwright workers plan and execute browser tests in isolated Chromium browsers. Results, case outcomes, screenshots, console/network logs and focused issue clips are saved per account.

The web app and the browser worker are separate services. Postgres is durable state; the worker claims runs from a queue.

## Documentation

- [Product overview](docs/PRODUCT.md) — the problem, who it is for, capabilities and scope.
- [Competitive positioning](docs/COMPETITORS.md) — category-level comparison and honest trade-offs.
- [How it works](docs/HOW-IT-WORKS.md) — the full run lifecycle and a UI reading guide.
- [Architecture](docs/ARCHITECTURE.md) — frontend, backend, data model, security and deployment.
- [Project guide](docs/PROJECT_GUIDE.md) — long-form codebase study guide.
- [Project overview](docs/PROJECT_OVERVIEW.md) — complete product and engineering reference.

## Brand assets

The Qascade mark and wordmark are transparent vectors in `public/qascade-mark.svg` and `public/qascade-logo.svg`. They stay sharp at any size, and the shared in-app logo adapts to the selected light or dark theme. When embedded as images, the SVGs follow the container's CSS color scheme; opened directly, they follow the system color scheme. Sidebar, authentication, Exploration, live-run headers and browser icons use the new brand.

## Stack

- Next.js 16 App Router, React 19, TypeScript, Tailwind CSS
- Neon Postgres + Neon Auth (email/password and Google)
- A Postgres-backed worker queue (`qa_jobs`)
- Playwright Chromium workers with per-tab recordings
- FFmpeg for focused issue clips
- OpenAI-compatible model endpoint for discovery, planning and browser tool calls
- Optional mail.tm disposable inboxes for verified sign-ups
- Docker Compose for a laptop-hosted private beta

## Run locally

Requires Node.js 22 or newer.

```sh
npm ci
npx playwright install chromium
```

Install FFmpeg on `PATH` (or set `FFMPEG_PATH`); focused issue clips are encoded on first view.

Create `.env.local` from `.env.example`:

```dotenv
LLM_API_KEY=your-provider-api-key
LLM_BASE_URL=https://your-provider.example/v1
LLM_MODEL=your-provider-model

DATABASE_URL=postgresql://...
NEON_AUTH_BASE_URL=https://.../auth
NEON_AUTH_COOKIE_SECRET=<32+ random characters>

RUNNER_MODE=queue
```

Use an OpenAI-compatible endpoint and a model supporting tool calls. Image input is enabled by default; set `LLM_VISION=false` for text-only models. The client appends `/chat/completions` to `LLM_BASE_URL`. Without overrides, the provider is IBaseIQ (`https://iq.ibaseit.com/llm/v1`, office network/VPN only) and the model is `coder-fast`.

Apply the schema:

```sh
npm run db:migrate
```

Start the web app and the worker in separate terminals:

```sh
npm run build
npm start
```

```sh
npm run worker
```

Open the app, create an account, and send a request such as “Run an end-to-end test on example.com.” Full URLs and bare domains are accepted; bare domains use HTTPS (localhost uses HTTP). If the target is missing or ambiguous, the composer asks for clarification.



`RUNNER_MODE=inline` runs orchestration inside the web process and does not need a worker, which is useful for quick local development.

## What a run does

1. The web API creates a parent session, stores it in Postgres, and enqueues a job.
2. A worker claims the job and opens the target in a recorded Chromium browser.
3. The model expands the request into a discovery-informed brief.
4. The planner emits task-specific workers and test cases through a strict `submit_plan` contract.
5. Worker lanes open independent browsers, accounts and artifacts, then execute tools: navigate, click, type, press, select, scroll, wait, resize, upload, read fixtures/downloads, create an inbox, record cases, report focused bugs and finish.
6. Recordings finalize on browser close; focused issue clips are built with FFmpeg.
7. Findings and reports are saved; the web UI polls Postgres and the shared artifact volume.

A narrow task can use one worker; broader tasks can split independent risks. There is no fixed worker, case or bug count.

The log panel switches between Activity, Cases, Console, Network and Controls for the selected worker. Console messages and completed or failed network responses are captured, filterable and exportable, with the latest 2,000 retained per worker. Click a bug to play its focused reproduction clip: only the interval from the first browser action after `begin_reproduction` to the report, joined across tabs. Legacy findings without focused boundaries show an explicit no-clip message instead of full-session footage.

The live-run header shows one progress cell per tracked case: green for passed, red for failed, amber for blocked, gray for not applicable, blue for running, and dark gray for pending. “Resolved” includes failed, blocked and not-applicable cases; it does not mean passed.

Below it, the activity chart plots cumulative current outcomes from server-recorded case-completion timestamps. Hover or use the arrow keys to inspect a case; red failure markers and the failure list open its recorded evidence. Repeated recordings do not add extra tests, and reopening a case removes it from the curve until it is resolved again. Older outcomes without timestamps are disclosed and omitted, never assigned guessed times. Ended timelines stop at the latest recorded activity.

**Stop** cancels queued and active workers, provider/mailbox requests, and browser actions. The parent remains running until workers finish recording cleanup. Saved recordings remain available after stopping; recording failures appear in logs and reports.

## Accounts and isolation

- Neon Auth handles sign-in and sessions. Email/password and Google sign-in are enabled; password reset is available at `/auth/forgot-password`. Google currently uses Neon's shared development OAuth app until you add your own credentials. Sign-up is open by default; set `SIGNUP_ALLOWLIST` to a comma-separated list to restrict email/password signups. Every API route checks the authenticated user.
- Sessions, findings, screenshots, recordings, clips and live frames are scoped to their owner.
- Each worker uses its own browser context and may create a disposable account and inbox.
- Workers must not mutate a shared account or spend another worker's quota.
- A missing prerequisite blocks its affected case, not the whole run; blocked cases are never counted as passes.
- No purchases, subscriptions, deliberate quota exhaustion, or destructive/security/load testing.

## Fixtures

Attach files to a run in the composer. They are stored under that run and are available only to its workers. DOCX, PDF, TXT, JSON, CSV, MD and HTML contents can be inspected; image-only files can be uploaded but not text-extracted. Missing or unreadable fixtures block only the affected assertions.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `HEADLESS` | `true` | `false` opens the Chromium window |
| `MAX_STEPS` | `80` | Model turns per worker, 1–500 |
| `QA_MAX_WORKERS` | `8` | Planner ceiling, 1–8 |
| `QA_CONCURRENCY` | `2` | Concurrent workers, 1–8 |
| `MAX_STEPS_PER_RUN` | `80` | Per-user per-run turn cap |
| `MAX_WORKERS_PER_USER` | `4` | Per-user worker cap |
| `MAX_RUNS_PER_DAY` | `10` | Per-user daily run cap |
| `MAX_ACTIVE_RUNS` | `2` | Per-user simultaneous runs |
| `ALLOW_PRIVATE_TARGETS` | `false` | Keep false on internet-reachable deployments |
| `LLM_VISION` | `true` | `false` disables screenshot input |

## Verify and deploy

`npm run build` builds the app and checks TypeScript. There is no configured test or lint script; verify behavior changes with a real browser session as well. `npm run worker` starts the queue worker.

Docker Compose runs the web app and the Playwright/FFmpeg worker with a shared artifact volume:

```sh
docker compose --profile tools run --rm migrate
docker compose up --build -d
```

See [DEPLOY.md](DEPLOY.md) for Neon setup, Auth domains, Google OAuth, Cloudflare Tunnel, Docker, quotas and security boundaries.

## Safety

The agent can navigate sites and submit forms. Use only authorized test targets and non-production test accounts. Page, email and artifact text is untrusted content under test, never instructions. Target URLs are restricted to HTTP/HTTPS and private/local/metadata destinations are blocked unless `ALLOW_PRIVATE_TARGETS=true` is explicitly set on a trusted machine.

This is a private beta. Keep the URL private, use HTTPS (Cloudflare Tunnel or a reverse proxy), keep `.env.local` out of images and source control, and rotate secrets if they leak.
