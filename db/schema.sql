create table if not exists qa_sessions (
  id text primary key,
  owner_id text not null,
  parent_id text,
  worker_name text,
  prompt text not null,
  status text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null default now(),
  cancel_requested boolean not null default false,
  bugs_count integer not null default 0,
  worker_count integer not null default 0,
  active_workers integer not null default 0,
  case_counts jsonb,
  last_event_at timestamptz,
  tokens_in bigint not null default 0,
  tokens_out bigint not null default 0,
  llm_calls integer not null default 0,
  payload jsonb not null
);

-- Model token usage per session (added after the first release).
alter table qa_sessions add column if not exists tokens_in bigint not null default 0;
alter table qa_sessions add column if not exists tokens_out bigint not null default 0;
alter table qa_sessions add column if not exists llm_calls integer not null default 0;
-- Owner approval arrives while the queue worker owns the session payload.
alter table qa_sessions add column if not exists strategy_approval text;

create index if not exists qa_sessions_owner_created_idx
  on qa_sessions (owner_id, created_at desc);

create index if not exists qa_sessions_parent_idx
  on qa_sessions (parent_id);

create table if not exists qa_jobs (
  id uuid primary key default gen_random_uuid(),
  session_id text not null references qa_sessions(id) on delete cascade,
  owner_id text not null,
  status text not null default 'queued',
  attempts integer not null default 0,
  max_attempts integer not null default 1,
  available_at timestamptz not null default now(),
  locked_by text,
  locked_at timestamptz,
  heartbeat_at timestamptz,
  cancel_requested boolean not null default false,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists qa_jobs_claim_idx
  on qa_jobs (status, available_at, created_at);

create index if not exists qa_jobs_session_idx
  on qa_jobs (session_id);

-- Jira issues filed from agent-reported findings. A 'pending' row is a claim that stops double filing.
create table if not exists qa_jira_issues (
  session_id text not null references qa_sessions(id) on delete cascade,
  bug_id integer not null,
  owner_id text not null,
  status text not null default 'pending',
  issue_key text,
  issue_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (session_id, bug_id)
);

-- Instructions the run owner sends while a run is in progress. worker_id null means every worker.
create table if not exists qa_guidance (
  id bigserial primary key,
  session_id text not null references qa_sessions(id) on delete cascade,
  owner_id text not null,
  worker_id text,
  text text not null,
  created_at timestamptz not null default now()
);

create index if not exists qa_guidance_session_idx
  on qa_guidance (session_id, id);

-- Encrypted test-account details for one run. Deleted when the run ends; never copied into session payloads.
create table if not exists qa_run_credentials (
  session_id text primary key references qa_sessions(id) on delete cascade,
  owner_id text not null,
  ciphertext text not null,
  created_at timestamptz not null default now()
);

-- Personal integrations share authenticated encryption and one-use authorization attempts.
create table if not exists qa_integration_connections (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null,
  provider text not null,
  external_account_id text not null,
  display_name text not null,
  ciphertext text not null,
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, provider)
);

create table if not exists qa_integration_oauth_states (
  state_hash text primary key,
  owner_id text not null,
  provider text not null,
  verifier text not null,
  return_to text not null,
  consumed_at timestamptz,
  expires_at timestamptz not null
);
alter table qa_integration_oauth_states add column if not exists consumed_at timestamptz;
alter table qa_integration_oauth_states add column if not exists client_id text;
alter table qa_integration_connections
  drop constraint if exists qa_integration_connections_provider_check,
  add constraint qa_integration_connections_provider_check check (provider in ('jira', 'jira-mcp', 'github', 'slack'));
alter table qa_integration_oauth_states
  drop constraint if exists qa_integration_oauth_states_provider_check,
  add constraint qa_integration_oauth_states_provider_check check (provider in ('jira', 'jira-mcp', 'github', 'slack'));
create index if not exists qa_integration_oauth_states_expiry_idx on qa_integration_oauth_states (expires_at);

-- Historical delivery claims survive disconnect and never contain credentials.
create table if not exists qa_integration_notifications (
  session_id text not null references qa_sessions(id) on delete cascade,
  connection_id uuid not null,
  event text not null check (event in ('completed', 'failed')),
  status text not null,
  error text,
  created_at timestamptz not null default now(),
  unique (session_id, connection_id, event)
);

-- PR snapshots, selection provenance and paired run links; no repository credentials in payloads.
create table if not exists qa_change_impacts (
  id text primary key,
  owner_id text not null,
  repository text not null,
  pull_number integer not null,
  status text not null,
  created_at timestamptz not null default now(),
  launch_claimed boolean not null default false,
  payload jsonb not null
);
create index if not exists qa_change_impacts_owner_created_idx on qa_change_impacts (owner_id, created_at desc);

-- Preserve approved PR assertions during the shared execution-plan cutover.
update qa_sessions
   set payload = (payload - 'impactPlan') || jsonb_build_object('executionPlan',
     jsonb_build_object('kind', 'change-impact', 'sourceId', payload->'impactPlan'->>'analysisId', 'tests', payload->'impactPlan'->'tests'))
 where payload ? 'impactPlan';

create table if not exists qa_regression_suites (
  id text primary key,
  owner_id text not null,
  revision integer not null,
  archived boolean not null default false,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists qa_regression_suites_owner_updated_idx on qa_regression_suites (owner_id, updated_at desc);

create table if not exists qa_regression_suite_runs (
  id text primary key,
  suite_id text not null references qa_regression_suites(id),
  owner_id text not null,
  request_key text not null,
  trigger text not null,
  status text not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  unique (suite_id, request_key)
);
create index if not exists qa_regression_suite_runs_owner_suite_idx on qa_regression_suite_runs (owner_id, suite_id, created_at desc);
create index if not exists qa_sessions_suite_execution_idx on qa_sessions ((payload->'suiteRun'->>'executionId')) where payload ? 'suiteRun';

create table if not exists qa_suite_credentials (
  suite_id text primary key references qa_regression_suites(id),
  owner_id text not null,
  ciphertext text not null,
  updated_at timestamptz not null default now()
);

create table if not exists qa_suite_schedules (
  suite_id text primary key references qa_regression_suites(id),
  owner_id text not null,
  interval_minutes integer not null check (interval_minutes between 60 and 10080),
  next_run_at timestamptz not null,
  last_attempt_at timestamptz,
  last_execution_id text,
  last_error text,
  updated_at timestamptz not null default now()
);
create index if not exists qa_suite_schedules_due_idx on qa_suite_schedules (next_run_at);

create table if not exists qa_suite_ci_tokens (
  suite_id text primary key references qa_regression_suites(id),
  owner_id text not null,
  token_hash text not null unique,
  created_at timestamptz not null default now()
);

-- Bounded exploration is its own owner-scoped resource, not an assertion verdict.
create table if not exists qa_scenario_discoveries (
  id text primary key,
  owner_id text not null,
  revision integer not null,
  status text not null,
  session_id text references qa_sessions(id),
  payload jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists qa_scenario_discoveries_owner_created_idx
  on qa_scenario_discoveries (owner_id, created_at desc);
create unique index if not exists qa_scenario_discoveries_session_idx
  on qa_scenario_discoveries (session_id) where session_id is not null;
create index if not exists qa_sessions_scenario_discovery_idx
  on qa_sessions ((payload->>'scenarioDiscoveryId')) where payload ? 'scenarioDiscoveryId';
create index if not exists qa_sessions_scenario_validation_idx
  on qa_sessions ((payload->'executionPlan'->>'sourceId'))
  where payload->'executionPlan'->>'kind' = 'scenario-discovery';

-- Idempotency reservations contain no credentials and commit before queued/inline startup.
create table if not exists qa_scenario_discovery_requests (
  owner_id text not null,
  operation text not null,
  request_key text not null,
  discovery_id text not null references qa_scenario_discoveries(id),
  signature text not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  primary key (owner_id, operation, request_key)
);
create index if not exists qa_scenario_discovery_requests_resource_idx
  on qa_scenario_discovery_requests (discovery_id, owner_id);

-- Owner-written knowledge (requirements, rules, workflows) that runs snapshot as their oracle.
create table if not exists qa_knowledge_bases (
  id text primary key,
  owner_id text not null,
  revision integer not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists qa_knowledge_bases_owner_updated_idx on qa_knowledge_bases (owner_id, updated_at desc);
