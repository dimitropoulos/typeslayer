-- One row for every page that the Worker sent to somebody. There's no address in here, and nothing else that says who it was.
CREATE TABLE views (
  id INTEGER PRIMARY KEY,
  time INTEGER NOT NULL,
  -- without what's after the `?`
  path TEXT NOT NULL,
  status INTEGER NOT NULL,
  -- the same for one browser on one day, see `salts`. Bots don't have one.
  visitor TEXT,
  -- another website, without `www.`, and what it says about where on it
  referrer_host TEXT,
  referrer_path TEXT,
  -- or another page of this one
  from_path TEXT,
  utm_source TEXT,
  utm_medium TEXT,
  utm_campaign TEXT,
  country TEXT,
  region TEXT,
  city TEXT,
  -- who runs the network, like a company or an internet provider
  network TEXT,
  language TEXT,
  browser TEXT,
  browser_version TEXT,
  os TEXT,
  device TEXT,
  -- its name and what it's for, or null for people
  bot TEXT,
  bot_kind TEXT,
  -- where the Worker ran, and how many milliseconds it needed
  colo TEXT,
  duration INTEGER NOT NULL
);

CREATE INDEX views_time ON views (time);

-- A random text for each day (in UTC) that's mixed into `views.visitor`, and deleted after that day. Without it, nobody
-- can find out which address a visitor had, or that somebody came back on another day.
CREATE TABLE salts (
  day TEXT PRIMARY KEY,
  salt TEXT NOT NULL
);
