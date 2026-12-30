-- What agents sent with the `feedback` tool of the MCP server, after their user agreed to it
CREATE TABLE feedback (
  id TEXT PRIMARY KEY,
  received_at INTEGER NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('solved', 'partly', 'not_solved')),
  goal TEXT NOT NULL,
  worked TEXT NOT NULL DEFAULT '',
  did_not_work TEXT NOT NULL DEFAULT '',
  missing TEXT NOT NULL DEFAULT '',
  suggestion TEXT NOT NULL DEFAULT '',
  contact TEXT NOT NULL DEFAULT '',
  -- the size of the project, and how often it was benchmarked
  benchmark TEXT NOT NULL DEFAULT '',
  version TEXT NOT NULL,
  platform TEXT NOT NULL,
  client TEXT NOT NULL DEFAULT '',
  -- of the bug report in KV, which has the same id. Null if there's none.
  report_size INTEGER,
  report_expires_at INTEGER,
  -- somebody has dealt with it
  done_at INTEGER,
  done_by TEXT
);

CREATE INDEX feedback_received_at ON feedback (received_at);
