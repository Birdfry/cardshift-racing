-- CardShift Racing global limited-edition backend (Cloudflare D1 / SQLite).
--
-- Tables: Players, CardDesigns, CardEditions, CardInstances, RaceResults,
-- ClaimRecords. CardEditions.issued is the per-edition allocation counter;
-- the trigger below increments it inside the same SQL statement that inserts a
-- CardInstance, so serial allocation is atomic and capped at total supply.

CREATE TABLE IF NOT EXISTS Players (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL DEFAULT 'Racer',
  token_hash TEXT NOT NULL UNIQUE,
  total_points INTEGER NOT NULL DEFAULT 0 CHECK (total_points >= 0),
  races_completed INTEGER NOT NULL DEFAULT 0 CHECK (races_completed >= 0),
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS CardDesigns (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  series TEXT NOT NULL,
  rarity TEXT NOT NULL,
  total_supply INTEGER NOT NULL CHECK (total_supply > 0),
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS CardEditions (
  id TEXT PRIMARY KEY,
  design_id TEXT NOT NULL REFERENCES CardDesigns(id),
  label TEXT NOT NULL,
  supply INTEGER NOT NULL CHECK (supply > 0),
  issued INTEGER NOT NULL DEFAULT 0 CHECK (issued >= 0),
  created_at INTEGER NOT NULL,
  UNIQUE (design_id, label),
  CHECK (issued <= supply)
);

CREATE INDEX IF NOT EXISTS idx_card_editions_design ON CardEditions(design_id);

CREATE TABLE IF NOT EXISTS CardInstances (
  id TEXT PRIMARY KEY,
  design_id TEXT NOT NULL REFERENCES CardDesigns(id),
  edition_id TEXT NOT NULL REFERENCES CardEditions(id),
  serial INTEGER NOT NULL CHECK (serial >= 1),
  owner_id TEXT NOT NULL REFERENCES Players(id),
  source TEXT NOT NULL DEFAULT 'Race reward',
  note TEXT NOT NULL DEFAULT '',
  claim_id TEXT,
  acquired_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (design_id, serial),
  UNIQUE (edition_id, serial),
  UNIQUE (claim_id)
);

CREATE INDEX IF NOT EXISTS idx_card_instances_owner ON CardInstances(owner_id);
CREATE INDEX IF NOT EXISTS idx_card_instances_design ON CardInstances(design_id);

CREATE TABLE IF NOT EXISTS RaceResults (
  id TEXT PRIMARY KEY,
  player_id TEXT NOT NULL REFERENCES Players(id),
  mode TEXT NOT NULL,
  track_id TEXT NOT NULL,
  card_id TEXT NOT NULL REFERENCES CardDesigns(id),
  position INTEGER CHECK (position IS NULL OR (position BETWEEN 1 AND 6)),
  total_time REAL,
  best_lap REAL,
  drift_score INTEGER,
  laps INTEGER,
  challenge_token_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'rejected')),
  verification TEXT NOT NULL DEFAULT '',
  reward_eligible INTEGER NOT NULL DEFAULT 0 CHECK (reward_eligible IN (0, 1)),
  claimed_at INTEGER,
  started_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  verified_at INTEGER,
  client_result_id TEXT,
  UNIQUE (player_id, client_result_id)
);

CREATE INDEX IF NOT EXISTS idx_race_results_player ON RaceResults(player_id);
CREATE INDEX IF NOT EXISTS idx_race_results_status ON RaceResults(status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_race_results_token ON RaceResults(challenge_token_hash);

CREATE TABLE IF NOT EXISTS ClaimRecords (
  id TEXT PRIMARY KEY,
  player_id TEXT NOT NULL REFERENCES Players(id),
  idempotency_key TEXT NOT NULL,
  race_result_id TEXT NOT NULL REFERENCES RaceResults(id),
  design_id TEXT NOT NULL REFERENCES CardDesigns(id),
  edition_id TEXT NOT NULL REFERENCES CardEditions(id),
  instance_id TEXT NOT NULL REFERENCES CardInstances(id),
  serial INTEGER NOT NULL CHECK (serial >= 1),
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed')),
  created_at INTEGER NOT NULL,
  UNIQUE (player_id, idempotency_key),
  UNIQUE (race_result_id)
);

CREATE INDEX IF NOT EXISTS idx_claim_records_player ON ClaimRecords(player_id);
CREATE INDEX IF NOT EXISTS idx_claim_records_instance ON ClaimRecords(instance_id);

-- Atomic allocation accounting: every inserted CardInstance advances its
-- edition's issued counter in the same transaction. The INSERT ... SELECT in
-- the Worker checks issued < supply and the design total cap before inserting.
CREATE TRIGGER IF NOT EXISTS trg_card_instances_issued
AFTER INSERT ON CardInstances
BEGIN
  UPDATE CardEditions SET issued = issued + 1 WHERE id = NEW.edition_id;
END;

-- Seed the six launch designs with the same supplies as src/data/cards.js.
-- Each design gets one limited print edition whose supply is the full cap.
INSERT OR IGNORE INTO CardDesigns (id, name, series, rarity, total_supply, created_at) VALUES
  ('strawberry-cloud', 'Strawberry Cloud', 'Sweet Dreams', 'Starter', 100, CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  ('midnight-cat', 'Midnight Cat', 'Neon Nocturne', 'Starter', 250, CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  ('ocean-melody', 'Ocean Melody', 'Tidal Symphony', 'Starter', 500, CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  ('sakura-dream', 'Sakura Dream', 'Blossom Reverie', 'Launch', 500, CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  ('clockwork', 'Clockwork', 'Brass & Steam', 'Launch', 300, CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  ('paper-crane', 'Paper Crane', 'Folded Sky', 'Launch', 750, CAST(strftime('%s', 'now') AS INTEGER) * 1000);

INSERT OR IGNORE INTO CardEditions (id, design_id, label, supply, issued, created_at) VALUES
  ('strawberry-cloud-launch', 'strawberry-cloud', 'Limited Edition', 100, 0, CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  ('midnight-cat-launch', 'midnight-cat', 'Limited Edition', 250, 0, CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  ('ocean-melody-launch', 'ocean-melody', 'Limited Edition', 500, 0, CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  ('sakura-dream-launch', 'sakura-dream', 'Limited Edition', 500, 0, CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  ('clockwork-launch', 'clockwork', 'Limited Edition', 300, 0, CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  ('paper-crane-launch', 'paper-crane', 'Limited Edition', 750, 0, CAST(strftime('%s', 'now') AS INTEGER) * 1000);
