-- Cloud save records for recovery-code restore (Cloudflare D1 / SQLite).
--
-- PlayerCloudSaves stores a player's personal bests (Time Trial laps/totals
-- and Drift Challenge scores) and Championship trophies keyed by player id.
-- The Worker merges incoming records best-wise before upserting, so restoring
-- a recovery code on another device brings the player's records along without
-- overwriting better local results. Official CardInstances and ClaimRecords
-- already live in their own tables; preview editions stay on the device.

CREATE TABLE IF NOT EXISTS PlayerCloudSaves (
  player_id TEXT PRIMARY KEY REFERENCES Players(id),
  records_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
