-- Index verified race results by circuit, mode and player for global rankings.
CREATE INDEX IF NOT EXISTS idx_race_results_leaderboards
  ON RaceResults(track_id, mode, status, player_id, verified_at);
