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
  payload jsonb not null
);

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
