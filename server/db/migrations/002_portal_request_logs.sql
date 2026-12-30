-- Общие логи запросов portal и подсервисов.
CREATE TABLE IF NOT EXISTS request_logs (
  id UUID PRIMARY KEY,
  ts TIMESTAMPTZ NOT NULL,
  app TEXT NOT NULL,
  request_id UUID,
  seq INTEGER NOT NULL DEFAULT 0,
  level TEXT NOT NULL,
  kind TEXT NOT NULL,
  method TEXT NOT NULL DEFAULT '',
  route TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  duration_ms DOUBLE PRECISION,
  outcome TEXT,
  status INTEGER,
  error JSONB
);

CREATE INDEX IF NOT EXISTS request_logs_ts_idx ON request_logs (ts);
CREATE INDEX IF NOT EXISTS request_logs_app_ts_idx ON request_logs (app, ts);
CREATE INDEX IF NOT EXISTS request_logs_request_idx ON request_logs (request_id, ts);
CREATE INDEX IF NOT EXISTS request_logs_list_idx ON request_logs (ts DESC, id DESC)
  WHERE kind = 'request' OR request_id IS NULL;
CREATE INDEX IF NOT EXISTS request_logs_error_idx ON request_logs (ts DESC)
  WHERE level = 'error';
