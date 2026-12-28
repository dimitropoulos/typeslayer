-- Who may use the admin site. `email` is always in lower case.
CREATE TABLE people (
  email TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('viewer', 'owner')),
  name TEXT NOT NULL DEFAULT '',
  -- a small JPEG as a data URL, or empty
  picture TEXT NOT NULL DEFAULT '',
  added_at INTEGER NOT NULL,
  added_by TEXT,
  last_seen_at INTEGER
);
