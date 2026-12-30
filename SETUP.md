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

The schema is `db/schema.sql`; it creates sessions, queue jobs and optional integration tables. Re-run this command after pulling schema changes.

### Personal integrations (optional)

1. Generate a dedicated `INTEGRATIONS_KEY` (at least 32 characters) and set the same value on the web server and every worker. Keep it stable and back it up securely: changing it requires reconnecting integrations. Set `APP_URL` to the public HTTPS application origin (localhost HTTP is allowed for development).
2. Apply `npm run db:migrate`, restart web and worker processes, then open **Settings → Integrations**. Connections belong to the signed-in user; tokens are encrypted at rest, never returned to the browser or sent to the model. There is no shared-credential fallback.
3. **Jira Cloud and optional Jira MCP:**
   - Register an [Atlassian OAuth 2.0 (3LO) app](https://developer.atlassian.com/cloud/jira/platform/oauth-2-3lo-apps/) in the [developer console](https://developer.atlassian.com/console/myapps/). Set the callback to `<APP_URL>/api/integrations/jira/callback`. Add Jira API permissions `read:jira-user`, `read:jira-work` and `write:jira-work`. The app also requests `offline_access` for refresh. Enable sharing for other users. Set `ATLASSIAN_CLIENT_ID` and `ATLASSIAN_CLIENT_SECRET` on web and workers, migrate and restart.
   - Select **Sign in with Atlassian**, use your organization's sign-in, grant access, select the Jira site, **Load projects**, choose the project and issue type, then save. This connects Jira, not the Qascade login. Old API-token connections cannot be used; reconnect and revoke old tokens in Atlassian. Restart any outstanding runs tied to retired connections.
   - For ticket-driven tests select **Connect Jira MCP** separately and authorize the same site. [Atlassian Rovo MCP](https://mcp.atlassian.com/.well-known/oauth-protected-resource/v2/mcp) uses its own client registration and read-only Jira access. Ask the Atlassian admin to allow the callback `<APP_URL>/api/integrations/jira-mcp/callback` if required. Disconnect each grant separately in Settings and revoke access in Atlassian to invalidate it remotely.
   - In **Exploration → Jira**, enter a ticket key from your saved project, e.g. `QA-123`. Provide the deployment URL and test scope in the brief. The ticket summary and description (including acceptance criteria written there) are saved with the run and sent to the model. No comments or attachments are imported. Ticket lookup alone does not file or comment. Enable retesting or filing separately to write results back.
4. **GitHub (personal token, no operator setup):** each user creates a GitHub **fine-grained personal access token** limited to the repositories QASCADE may analyze, with **read-only** Contents, Pull requests and Deployments (Metadata is added automatically), and pastes it under **Settings → Integrations → GitHub**. QASCADE verifies the account, lists only the repositories that token can read, and stores it encrypted with `INTEGRATIONS_KEY`. Classic tokens (`ghp_`) are refused because they cannot be limited to read-only access. Disconnect removes the local copy; the user deletes the token in GitHub to revoke it everywhere. Only `INTEGRATIONS_KEY` is required for this method.
5. **GitHub (optional shared GitHub App):** register a **GitHub App**, set its user authorization callback to `<APP_URL>/api/integrations/github/callback`, and set `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` and `GITHUB_APP_SLUG`. Enable expiring user access tokens. Grant read-only repository permissions for Contents, Pull requests and Deployments (Metadata is mandatory); do not grant write access. Install the App on only the approved repositories. Connect your account from Settings, load the App-accessible repositories, select those QASCADE may analyze, then save. Existing broad-scope OAuth App connections must reconnect; they are never reused. Disconnect revokes the current user access token and removes local credentials, without revoking another QASCADE user's token for the same GitHub account. A provider/network failure keeps the connection for a retry; an already-invalid token or unreadable local ciphertext can still be removed with a warning.
6. **Slack:** create a Slack app with redirect URL `<APP_URL>/api/integrations/slack/callback` and bot scopes `chat:write`, `channels:read`, `groups:read`. **Disable Slack token rotation** before connecting; expiring/rotating grants are rejected rather than saved and then allowed to fail. Set `SLACK_CLIENT_ID` and `SLACK_CLIENT_SECRET`. Connect from Settings, invite the bot to the destination channel, load channels and save your channel/event selection. Completed runs can include findings and do not imply all checks passed; failed notifications mean run errors, not individual failed cases. Stopped runs send nothing, and choosing no events pauses delivery. Disconnect attempts provider revocation and removes local credentials even if remote revocation fails; a warning explains any remaining provider action.

Slack notifications use the connection, channel and event policy captured when a run starts. Later settings edits, disconnecting or reconnecting cannot redirect or silently change an existing run's destination/policy; reconnecting also prevents queued runs from using replacement credentials. A delivery is attempted at most once per run/connection/event; ambiguous network failures are recorded, not retried into duplicate messages. Delivery failures do not change the run's test result. Delivery claims are retained in `qa_integration_notifications`; secrets never enter run payloads or notification error records.

Provider app credentials and the encryption key are deployment configuration. Individual Jira, Jira MCP, GitHub and Slack authorizations are personal settings, not environment variables. If a provider app is unconfigured, its card explains what the operator must configure. GitHub needs no provider app: users can connect with their own read-only fine-grained token.

**Upgrading from the legacy GitHub OAuth connection:** reconnecting does not revoke the former broad-scope OAuth grant. Each affected user should first revoke the old QASCADE OAuth App under GitHub **Settings → Applications → Authorized OAuth Apps**. After taking any required backup and confirming that no remaining deployment uses the legacy tables, the operator can deliberately remove the obsolete encrypted rows with `drop table if exists qa_github_oauth_states; drop table if exists qa_github_connections;`. This cleanup is intentionally not run automatically by `db/schema.sql`.

### GitHub Change Impact

1. Connect GitHub and select allowed repositories under **Settings → Integrations**.
2. Open **Change Impact**, choose a repository and open pull request. QASCADE fetches changes and immutable base/head source snapshots, traces supported JS/TS imports and asks the configured model for a test plan using relevant prior run observations.
3. Review the plan, then run the selected checks. Successful GitHub deployment URLs for the exact commits are filled automatically. If your CI does not publish deployments to GitHub, supply the deployment URLs; QASCADE does not build/deploy repositories. Optional base/changed runs compare recorded case outcomes with evidence links.

Private repository snippets are sent to your configured LLM provider for analysis.

Both browser runs use the normal worker, safety rules and per-user limits. If only one run starts before a capacity/rate limit, its link is saved; wait for capacity and use **Launch remaining deployment** with the same selections and URLs. Recheck account/fixture prerequisites for the remaining run. PR revision changes require a fresh analysis. This is static dependency and semantic impact selection, not instrumented per-test source coverage or pixel-perfect replay; incomplete source evidence and missing results are explicitly reported.

### QA strategy, evidence and reviewed lessons

Run `npm run db:migrate` before updating web and workers. For **Exploration**, enter a target and scope, and attach a Knowledge base for requirement-level traceability. The planner chooses general, e-commerce, banking, healthcare or SaaS heuristics. They suggest checks, not product requirements. See [skill sources](docs/qa-skills-research.md).

- Check **Review QA strategy before testing** to pause after browser discovery. In the live run, inspect questions, exclusions, business risks, techniques and expected results. Answer what you know (no secrets), then **Approve and start testing**. Unanswered questions stay open. Close and stop to decline. After ten minutes without approval the run ends without starting specialists. This waiting time occupies a worker job. Without the checkbox, testing proceeds automatically.
- Each exploratory worker can add up to three related investigations after observed results, within its remaining turn budget. A separate worker slot is reserved when available to recheck up to five findings, most severe first, in a fresh browser without the supplied test account. This costs additional model calls only if findings are present. Missing access can make verification inconclusive. Contradicted or inconclusive checks require manual filing; findings without a second check still follow your normal Jira settings. Fixed suite, scenario and change-impact plans do not branch.
- Open **Quality report** on the completed run for release advice, evidence gaps and requirement coverage. Impact × likelihood is a prioritization estimate, not a probability. No automatic release approval. Use **Save a reviewed lesson** to add your own verified notes to Knowledge; attach that knowledge base to future runs.
- **Use QA memory** is off by default. For a single site, it looks at your 50 most recent completed explorations using the same Knowledge base ID (or none), then takes up to five matching the exact scheme, host and port. Different paths on that origin share history; use separate Knowledge bases for separate apps or tenants. Leave it off for blind benchmarks. No migration or extra provider is required.
- Open **QA strategy** or **Quality report → QA memory** to inspect the frozen history and source links. The planner gets short prior case titles, independently reproduced findings (same title and path counted once per run), technique counts and, for the same linked Jira connection and project, recent fix-check outcomes. These are hints, not current evidence, permissions or approved rules. Review titles for sensitive text before opting in. Turning memory off on a later run does not erase earlier snapshots.
- Compare runs against the [controlled local e-commerce benchmark](docs/qa-benchmark.md). Human scores require real submissions and adjudication.

### Regression suites

1. Re-run `npm run db:migrate`, then restart the web app and worker. The schema preserves existing Change Impact case plans while moving both features onto the shared approved-assertion executor.
2. Open **Regression Suite**, create a named suite and choose its default deployment URL.
3. Add explicit assertions with preconditions, ordered actions and expected outcomes, or use **Test cases → Save to suite** / **Import recorded cases**. Imported observations are draft candidates, not automatically trusted expectations. Review and enable each intended check.
4. Save optional encrypted test-account details and up to five fixture files (10 MiB each). Saved fixtures are versioned by content; a queued run or retry keeps its original file snapshot.
5. Use **Run suite** to execute all enabled checks or a selected subset. Assertions keep stable IDs and are not re-planned or weakened by the model. Each execution retains its suite revision, environment, selected cases and evidence. Cases inside a worker share that worker's browser; provide independent setup per assertion. A supplied account uses one owning worker.
6. **Schedule & CI** enables intervals of 1–168 hours in queue mode. Keep `npm run worker` running: its dispatcher checks due schedules every 30 seconds. Missed intervals do not produce a catch-up burst. A suite cannot overlap itself; quota/capacity/startup failures stay visible instead of becoming green results.
7. Create a suite-scoped CI token, copy it once into your CI secret store, and call `POST /api/regression-suites/<suiteId>/trigger` with a Bearer token and a unique stable `requestKey` per pipeline attempt. Retrying the same key returns the same execution. Poll `GET` on that endpoint with `?executionId=<id>`. Only `execution.result.status = "passed"` is a passing gate; a subset pass is not a full-suite verdict. Rotate/revoke tokens from the UI. Token callers cannot read passwords or change saved credentials.

Failed/blocked retries are separate executions of the original snapshot; the first failure is retained. Missing, skipped, stopped and unverified cases are non-passes. Editing creates a new definition revision; archiving disables future scheduling/CI while preserving run history. No automatic assertion deletion, quarantine, baseline acceptance or deterministic replay is implied.

**Regression Suite → Executions → Visual regression** compares the viewport captured when a case is recorded as passed or failed. Choose a checkpoint and an earlier completed execution of the same target and revision from recent history. The default prefers the most recent passing execution. Input and textarea regions are masked. Red highlights show pixels differing by more than 16 out of 255 in any RGB channel. Review dynamic content and scroll position before treating differences as defects. Missing captures and different viewport sizes are not matches. Visual review does not change functional or CI verdicts.

Suite, schedule, CI-token, Scenario Discovery and Change Impact mutations accept the configured public `APP_URL` origin as well as the internal request origin. This is required for Docker port mapping; foreign and explicitly cross-site origins remain rejected. Keep `APP_URL` set to the browser-facing origin (for this Compose setup, `http://localhost:3211`).

### Scenario Discovery

1. Re-run `npm run db:migrate`, then restart the web app and queue worker. Open **Scenario Discovery** and enter the deployment URL; a goal, requirements and existing discovery are optional context.
2. Set the role, allowed navigation domains, included/excluded paths and finite exploration budgets. Use a disposable staging environment. Discovery restricts actions by default; explicit interaction labels do not authorize purchases, deletion, account/security changes or real outbound messages. Request filtering is a safeguard, not a guarantee that arbitrary websites have no side effects.
3. For a signed-in area, explicitly authorize login and supply a dedicated test account. Credentials are encrypted for that exploration and removed when it ends. Later validation/rediscovery needs credentials again; no authenticated browser state is retained for reuse.
4. Inspect observed states, executed transitions, screenshots, untried actions and blockers. An exhausted budget, inaccessible login or excluded flow stays a visible coverage gap. There is no whole-site coverage percentage or automatic passing verdict.
5. Review candidate setup, ordered actions and expected outcome. Observed behavior is not automatically intended behavior: explicitly approve the expectation before validation or promotion. Hypothesized branches remain labeled; changing an expectation creates a new revision and does not rewrite earlier validation attempts.
6. Validate reviewed candidates through the ordinary browser worker. Results retain stable case IDs, frozen candidate revisions and evidence. Missing or blocked assertions are not passes; retries retain the earlier attempts.
7. Promote reviewed candidates into an existing Regression Suite as disabled drafts, with discovery provenance. Review and explicitly enable them there before scheduled/CI execution. A known-failing or unvalidated regression candidate can be preserved, but promotion itself never proves it passes.
8. Rediscover a scoped area to propose changes without replacing old reviewed assertions. A previously observed candidate missed by a partial crawl is not deleted.

Discovery shares normal run quotas, queue heartbeat/cancellation and artifact ownership checks. Browser/model budgets bound work; provider-reported token usage is retained. This is browser exploration and candidate authoring—not production-user recording, deterministic replay, instrumented code coverage, autonomous assertion healing or visual-baseline comparison.

### Knowledge bases

1. Re-run `npm run db:migrate` (it adds `qa_knowledge_bases`), then restart the web app and worker.
2. Open **Knowledge** and create one knowledge base per application. Fill in the **Requirements** register (ID, requirement, source, draft/approved, priority) and the sections: application map, workflows, business rules, roles and permissions, test data, open questions and testing notes. **Import folder** or **Import files** reads an existing Markdown knowledge folder: `application-map.md`, `workflow-map.md`, `business-rules.md`, `role-permission-matrix.md`, `test-data.md`, `qa-strategy.md` and a `requirements.md` table (`| ID | Requirement | Source | Status | Priority |`, plus its "Open questions" heading). Other Markdown files go to testing notes; `governance-and-evidence.md` is skipped because QASCADE enforces evidence itself. Review the result, then save.
3. In **QASCADE AI**, open **Knowledge** under the request and choose the knowledge base. The run keeps a copy of that revision. Discovery uses it to name in-scope journeys, the planner names cases after requirement IDs (`[REQ-001] …`), and workers judge results against its rules. Behaviour it does not cover is recorded as "not specified in the knowledge base" rather than reported as a defect.
4. Keep it under 24,000 characters (the editor shows the size) and never store passwords or tokens in it: it is sent to the model. Saving refuses obvious tokens; use the run's **Test account** panel for credentials.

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
| `LLM_BASE_URL` | `https://iq.ibaseit.com/llm/v1` (IBaseIQ) | OpenAI-compatible base URL |
| `LLM_MODEL` | `coder-fast` | Model supporting tools (`coder-deep` reasons first and is slower) |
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
| `INTEGRATIONS_KEY` | required for personal integrations | Dedicated 32+ character secret; shared by web and workers |
| `APP_URL` | empty | Public origin for provider callbacks and evidence links |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_APP_SLUG` | empty | Optional read-only GitHub App; users can connect with their own fine-grained token without it |
| `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET` | empty | Slack OAuth application |

**Jira.** Connect your Jira Cloud account under **Settings → Integrations**. Each finding's detail page shows **Create Jira issue** when your connection is available. It files the title, description, steps, expected/actual result and provenance, attaches the saved screenshot, and labels the issue `qascade` and `qascade-severity-<level>`. A finding can be filed once; afterwards the button links to the issue. Issues are created using your personal Jira connection, never deployment-wide credentials.

**Jira-linked runs.** When you have connected Jira, the New test run composer shows a **Jira** panel:

- **Verify fixed issues** loads up to 15 of the most recently updated issues marked Done, optionally only those with a label. Issues resolved as Won't Do, Duplicate, Cannot Reproduce and similar are skipped. A dedicated worker re-checks each fix, and when the run ends QASCADE comments the outcome on each issue (fix verified, fix not verified because the defect still reproduces, or could not be verified), with links to the evidence. Open issues are never retested; they are only used so that a finding matching an open issue is linked to it instead of filed again.
- **File new findings** creates an issue for each finding that doesn't match a known issue, adding the label you chose. At most 15 are filed per run.
- The results appear on the run page once the run ends. Nothing is closed or transitioned in Jira. A person decides that from the comments.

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
| Suite/schedule/CI saves return `403 Cross-origin requests are not allowed` | Set `APP_URL` to the exact browser-facing origin, rebuild the latest web image, and restart web; the app trusts both that origin and the internal request origin |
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
- [ ] `INTEGRATIONS_KEY` is dedicated, stable, backed up securely and identical on web/worker; Jira OAuth is configured for the intended site, Jira MCP is read-only, each GitHub token or the GitHub App is read-only, and Slack token rotation is disabled.

## 13. Public deployment

See **[DEPLOY.md](DEPLOY.md)** for:

- Oracle Cloud Always Free ARM
- Google Cloud e2-micro
- Cloudflare Tunnel / named tunnel
- Docker operations
- Google OAuth production credentials
- Backups and capacity
