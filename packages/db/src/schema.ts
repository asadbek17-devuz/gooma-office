// PostgreSQL sxemasi (bundle ichida ham ishlashi uchun TS satr sifatida).
export const SCHEMA_SQL = `CREATE TABLE IF NOT EXISTS projects (
  id text PRIMARY KEY,
  name text NOT NULL,
  path text NOT NULL,
  team jsonb NOT NULL DEFAULT '{}',
  permission_mode text NOT NULL DEFAULT 'worker',
  saver_mode text NOT NULL DEFAULT 'balanced',
  report_interval text NOT NULL DEFAULT '30m',
  status text NOT NULL DEFAULT 'running',
  created_at timestamptz NOT NULL DEFAULT now(),
  last_active_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS agents (
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  id text NOT NULL,
  role text NOT NULL,
  name text NOT NULL,
  session_id text,
  memory_offset integer NOT NULL DEFAULT 0,
  PRIMARY KEY (project_id, id)
);
CREATE TABLE IF NOT EXISTS tasks (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title text NOT NULL,
  role text NOT NULL,
  assignee_id text,
  prompt text NOT NULL,
  depends_on text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'queued',
  progress integer NOT NULL DEFAULT 0,
  output text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tasks_project_idx ON tasks(project_id);
CREATE TABLE IF NOT EXISTS events (
  id bigserial PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  at timestamptz NOT NULL DEFAULT now(),
  who text NOT NULL,
  text text NOT NULL,
  color text
);
CREATE INDEX IF NOT EXISTS events_project_idx ON events(project_id, id);
CREATE TABLE IF NOT EXISTS reports (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  at timestamptz NOT NULL DEFAULT now(),
  summary text[] NOT NULL DEFAULT '{}',
  needs_from_user text[] NOT NULL DEFAULT '{}',
  markdown_path text NOT NULL
);
CREATE TABLE IF NOT EXISTS usage (
  project_id text PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  input_tokens bigint NOT NULL DEFAULT 0,
  output_tokens bigint NOT NULL DEFAULT 0,
  cache_read_tokens bigint NOT NULL DEFAULT 0,
  saved_tokens bigint NOT NULL DEFAULT 0,
  limit_used_pct real NOT NULL DEFAULT 0
);
`;
