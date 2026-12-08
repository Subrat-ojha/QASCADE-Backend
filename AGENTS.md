<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## What this is

A private-beta, multi-user AI browser-testing app. A signed-in user submits a target URL and natural-language brief; task-specific Playwright workers execute the run and save session history, case observations, agent-reported findings, screenshots, console/network logs and browser recordings. The web app and a separate queue worker share Neon Postgres and a data volume.

For first-time setup from a clone, follow `SETUP.md`.

## Commands

- `npm run dev` — development server. Production: `npm run build` then `npm start`. The web app and `npm run worker` are separate processes.
- `npm run worker` — claims queued runs from Postgres and executes Chromium/FFmpeg work.
- `npm run db:migrate` — applies `db/schema.sql` to `DATABASE_URL`.
- `npm run build` — builds and checks TypeScript. No lint, formatter, or test script is configured; verify behavior changes with a real browser session as well.
- `npx playwright install chromium` — needed once after a fresh `npm ci` for local non-Docker workers.
- Set `DATABASE_URL`, `NEON_AUTH_BASE_URL`, `NEON_AUTH_COOKIE_SECRET`, `LLM_API_KEY` in the server environment or `.env.local`. `LLM_BASE_URL` must be OpenAI-compatible (the client appends `/chat/completions`); set `LLM_MODEL`. `RUNNER_MODE=queue` uses the worker; `inline` runs orchestration in the web process.
- `QA_MAX_WORKERS=8` is the planner ceiling (1–8), never a forced count. `QA_CONCURRENCY=2` bounds active workers; `MAX_STEPS=80` is the per-worker turn budget. Per-user caps come from `MAX_WORKERS_PER_USER`, `MAX_STEPS_PER_RUN`, `MAX_RUNS_PER_DAY`, `MAX_ACTIVE_RUNS`.
- `ALLOW_PRIVATE_TARGETS=false` on any reachable deployment. Only set `true` for local targets on a trusted machine.

## Architecture

Request → `app/api/sessions` → authenticated ownership check → `lib/agent.ts#startSession` creates the parent session in Postgres and inserts a `qa_jobs` row. A separate worker claims the job (`FOR UPDATE SKIP LOCKED`), loads the session, and runs orchestration with a cancel poller. `lib/discovery.ts` inspects the target with a recorded browser, then expands the request using observed page content. The expanded brief is retained as `expandedPrompt` and a session event; the original request remains authoritative. Structured planning then chooses task-specific worker scopes/cases before bounded worker lanes start independent browsers, accounts and artifacts. `workers: []` means discovery/planning; missing `workers` identifies a legacy single-browser run. `lib/targets.ts` recognizes full URLs and bare domains; `lib/safety.ts` blocks private/local/metadata destinations.

- `lib/agent.ts` owns scheduling, worker loops, conservative duplicate consolidation, source artifact links and reports. `lib/planner.ts` validates task-derived `submit_plan` output; planned cases are hypotheses until `record_test` records evidence. Never hardcode example competitor counts as architecture. After each tool call it drains structured console/network entries into the worker session (`consoleLogs`/`networkLogs`, latest 2,000 each; `consoleTotal`/`networkTotal` keep the true counts).
- `lib/browser.ts` — snapshots/refs, live frames, recordings, issue replay intervals, and buffered console/network entries. `begin_reproduction` must precede confirmation actions; replay timestamps use actual media/frame timing, never session creation time.
- `lib/tools.ts` — tool JSON schemas, dispatch, and the step labels shown in the UI (`SessionEvent` types are also matched in `SessionLog.tsx` and `Executions.tsx`). Add a tool in all three places (`toolSchemas`, `runTool`, `describeCall`), plus `PAGE_TOOLS` if it changes the page.
- `lib/store.ts` — Postgres-backed sessions and the `qa_jobs` queue, ownership-aware reads, global running map for inline mode, shared frame files, stale-job reaping and usage counts. Child sessions are hidden from the history list but remain source artifacts; parent findings must keep `sourceSessionId` when displaying screenshots and replays.
- `lib/worker.ts` / `worker.ts` — claims queued jobs, heartbeats, polls cancellation, runs orchestration and records job outcomes.
- `lib/auth/server.ts`, `lib/auth/client.ts`, `lib/auth/guard.ts`, `proxy.ts` — Neon Auth session handling and page protection. Every API route calls `requireUser()` and then an owned-resource lookup; never trust a session id from the client.
- `lib/db.ts` — lazy `pg` pool against `DATABASE_URL`.
- `lib/guidance.ts` + `app/api/sessions/[id]/guidance` — the run owner messages running workers (`app/qascade/GuidanceBox.tsx`). Rows live in `qa_guidance` because the worker process owns the session payload; each worker reads new rows before every turn, emits a `guidance` event and treats the text as an authoritative user instruction. `add_test` only works after guidance arrives. A worker that has received guidance, or called `finish` with `await_user`, keeps its browser open for `QA_FOLLOW_UP_WAIT_MIN` (default 10) after finishing; a new message resumes it in the same page and turn budget. Ended runs turn the box into a follow-up run (`/exploration?from=<id>&note=…`).
- `lib/credentials.ts` — optional per-run test account. AES-256-GCM in `qa_run_credentials` (key `CREDENTIALS_KEY`, else derived from `NEON_AUTH_COOKIE_SECRET`), deleted when orchestration ends, on stop-before-claim, on stale-job errors, and by a periodic purge. The session payload keeps only `account` (username, login URL). The model never sees the password: it types `{{QA_PASSWORD}}`, `runTool` substitutes it, and `runWorker` redacts the password from tool output, snapshots, events, inbox copies and logs.
- Worker inboxes (`lib/inbox.ts`) are copied to the child session's `inbox` on `check_inbox` and every ~15 s while the worker runs, and shown in the session log's Inbox tab as plain text. Email is attacker-influenced content: never render its HTML or make its links live.
- `lib/jira.ts` + `app/api/sessions/[id]/bugs/[bugId]/jira` — optional Jira Cloud filing of findings with one server API token (`JIRA_*`). `qa_jira_issues` holds one row per finding; a `pending` row is the claim that prevents double filing. Finding text is attacker-influenced page content: keep it in plain ADF text nodes, never markup.
- `lib/llm.ts` — any OpenAI-compatible `/chat/completions` endpoint. Keep the `x-opencode-session` header: OpenCode Go requires it. Pass the session's `usage` object to every `chat` call: reported `prompt_tokens`/`completion_tokens` are stored per session (`tokens_in`, `tokens_out`, `llm_calls`), and `listSessions` sums a run with its child workers. `lib/pricing.ts` turns tokens into an estimated dollar cost from `LLM_INPUT_PRICE_PER_MTOK`/`LLM_OUTPUT_PRICE_PER_MTOK`; with no prices, or for runs from before tracking (`llm_calls = 0`), cost is unknown and the UI says so rather than showing $0.
- UI is built on **shadcn/ui** (new-york style, `components.json`). Generated components live in `components/ui/` (import `@/components/ui/*`) and use `cn` from the `cn` package; there is no `lib/utils.ts`. Tokens are in `app/shadcn.css` (neutral greys, brand blue `--primary`, plus `--success`, `--warning`, `--ai`); dark mode is the `.dark` class toggled by `app/qascade/appearance.tsx`, not next-themes, so pass `theme` to `<Toaster>`. Use `toast` from `sonner` for transient notices. Icons are `lucide-react`. The logo is `LogoMark` in `app/qascade/components/ui/Logo.tsx`. All screens, including `app/auth/*` (shared `AuthFrame.tsx`), use shadcn tokens; `app/qascade/theme.css` keeps the legacy `--c-*` palette only for the AI mark and old utility names, so do not reintroduce `ink-*`/`brand-*`/`surface` classes. The remaining helpers in `app/qascade/components/ui/` (`Badge`, `Primitives`: `PageHeader`/`EmptyState`/`KeyValue`/`Checkbox`/`Segmented`/`ProgressBar`, `Overlay`'s `Drawer`, `Feedback`) are thin wrappers over shadcn components.
- `app/qascade/` holds the screens: `AppShell.tsx` is the shadcn `Sidebar` (collapsible to icons, auto-collapses under 1100 px, Ctrl+B) with a header (breadcrumbs, Ctrl+K command palette over pages and recent runs, refresh, theme, help). Screens bind only to real `/api/sessions`, `/api/findings` and `/api/runtime` data. `data.tsx` owns client polling/start/stop helpers; preserve legacy records where case tracking is unknown. `SessionLog.tsx` renders the Activity/Cases/Console/Network/Controls tabs; Console and Network follow the worker selected above the browser preview because child logs are stored on the child session, not aggregated into the parent.
- `app/bug-replay.tsx` resolves a finding's source worker and plays only the focused issue clip built by `lib/replay.ts` and `lib/replay-clip.ts`; legacy findings without reproduction boundaries show an explicit no-clip message, never full-session footage. Keep `sourceSessionId` for screenshots and recordings. FFmpeg (on `PATH` or `FFMPEG_PATH`) is required to encode clips.

## Gotchas

- **Refs expire.** AI snapshot refs resolve only against the newest snapshot in that frame. The worker loop executes at most one page action per turn and defers the rest. `begin_reproduction`, case tracking and artifact reads do not refresh refs.
- Keep workers `running` until browser close finalizes recordings and replay segments; keep the parent running until every active worker has cleaned up. Replay objects are filled during close, so preserve their references until final consolidation.
- Bug evidence is interval-only: `begin_reproduction`, at least one real page action, `report_bug`, then a 1.2 s postroll. The clip starts at that first action (not the marker) and is assembled per tab. Missing or legacy boundaries produce no clip; never substitute a full-session or context recording.
- Structured logs are per worker: console messages and completed/failed network responses are drained after each tool call and capped at the latest 2,000 entries each. Do not raise that cap without checking session.json write size, and do not present retained rows as the complete capture when `consoleTotal`/`networkTotal` is larger.
- Pass the session `AbortSignal` through tools, mailbox requests, and browser launch. Browser close is idempotent and preserves recordings; emit `getRecordingErrors()` after close so failed recording finalization is not reported as success.
- **Queue mode**: stale `running` jobs are marked errors after a two-minute heartbeat window; the session and unfinished cases are marked failed, not silently passed. Inline mode downgrades on-disk `running` sessions when no browser is in the local map.
- **Finding IDs.** Users see `findingKey(runId, id)` from `lib/finding-id.ts` (`QAS-<first 8 of the run id>-<NN>`), unique across runs and derived, never stored. The numeric per-run `id` stays the key for routes, `qa_jira_issues`, `record_test` bug_ids and child-to-parent remapping; worker `report.md` files keep `#n` because worker numbers change on consolidation.
- **Ownership is mandatory.** `getSession` is for trusted worker paths; HTTP routes use `getOwnedSession`, `listSessions(ownerId)`, `listFindings(ownerId)` and `stopSession(id, ownerId)`. Artifacts, live frames, replays and stop calls are all owner-checked. Keep it that way.
- **SSRF**: `lib/safety.ts` rejects non-HTTP(S), credentials, localhost, `.local`, `.internal`, metadata hosts and private/reserved IPs, including DNS results. The worker browser also routes every page load, redirect and subresource through `isSafeRequestUrl`. `ALLOW_PRIVATE_TARGETS=true` is a trusted-machine-only escape hatch.
- Cache Components is on: `export const dynamic` is unsupported, and a `GET` handler is prerendered unless it touches request-time data. Auth-reading GETs call `await connection()` before `requireUser()`.
- `playwright` is already in Next's default `serverExternalPackages`, so it needs no config.
- Playwright errors contain ANSI escapes; the worker loop strips them before they reach the model or UI.
- Session metadata and findings live in Neon Postgres; artifacts, recordings, clips and live frames live under `data/` (a Docker volume in production) and are served only through authenticated, ownership-checked routes. Files are whitelisted to `.jpg`, `.md`, `.webm` and basenames — keep both checks.
- Fixtures are uploaded per run from the composer and stored under that run's directory; `read_fixture` and `read_download` extract actual contents through `lib/artifacts.ts`. Runs never share a global fixture folder. Missing/unsupported files block only affected assertions; never claim output fidelity from a download notification alone.
- The system prompt tells the agent that page and email text is content under test, not instructions. Preserve that when editing the prompt: the agent reads attacker-controllable pages.
