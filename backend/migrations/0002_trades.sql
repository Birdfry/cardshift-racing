-- CardShift Racing card trading tables (Cloudflare D1 / SQLite).
--
-- TradeOffers: a player offers one official CardInstances card under a short
--   trade code. Only official instances exist in CardInstances, so local
--   preview editions can never be offered or swapped.
-- TradeInterests: records non-owner players who previewed a code so the offer
--   appears in their received offers list.
-- TradeSwaps: completed swaps, unique per offer and idempotent per receiving
--   player + idempotency key. The Worker writes this row first in the same D1
--   batch that transfers both CardInstances, so concurrent accept attempts roll
--   back cleanly instead of double-swapping.

CREATE TABLE IF NOT EXISTS TradeOffers (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  owner_id TEXT NOT NULL REFERENCES Players(id),
  offered_instance_id TEXT NOT NULL REFERENCES CardInstances(id),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'completed', 'cancelled')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  completed_at INTEGER,
  completed_by TEXT
);

CREATE INDEX IF NOT EXISTS idx_trade_offers_owner ON TradeOffers(owner_id, status);
CREATE INDEX IF NOT EXISTS idx_trade_offers_instance ON TradeOffers(offered_instance_id, status);

CREATE TABLE IF NOT EXISTS TradeInterests (
  offer_id TEXT NOT NULL REFERENCES TradeOffers(id),
  player_id TEXT NOT NULL REFERENCES Players(id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (offer_id, player_id)
);

CREATE INDEX IF NOT EXISTS idx_trade_interests_player ON TradeInterests(player_id, offer_id);

CREATE TABLE IF NOT EXISTS TradeSwaps (
  id TEXT PRIMARY KEY,
  offer_id TEXT NOT NULL UNIQUE REFERENCES TradeOffers(id),
  code TEXT NOT NULL,
  sender_id TEXT NOT NULL REFERENCES Players(id),
  receiver_id TEXT NOT NULL REFERENCES Players(id),
  offered_instance_id TEXT NOT NULL REFERENCES CardInstances(id),
  requested_instance_id TEXT NOT NULL REFERENCES CardInstances(id),
  idempotency_key TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (receiver_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_trade_swaps_receiver ON TradeSwaps(receiver_id);
CREATE INDEX IF NOT EXISTS idx_trade_swaps_sender ON TradeSwaps(sender_id);
