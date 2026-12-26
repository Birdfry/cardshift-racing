# CardShift Racing backend (Cloudflare Workers + D1)

This folder contains the free global limited-edition backend for CardShift
Racing. It runs on the Cloudflare Workers free plan with one D1 SQLite
database and has no npm dependencies or build step.

## What it does

- **Players** — anonymous players register with a device-generated bearer
  token; only a SHA-256 hash of the token is stored.
- **CardDesigns / CardEditions / CardInstances** — six launch designs, each
  with one limited print edition whose `supply` equals the design total supply
  (100 / 250 / 500 / 500 / 300 / 750). Every claimed card is a unique
  `CardInstances` row with a globally allocated serial.
- **Atomic allocation** — `POST /api/rewards/claim` inserts the instance with a
  single `INSERT ... SELECT` that computes `SUM(issued) + 1` only while both
  the edition and design caps have room. An `AFTER INSERT` trigger advances
  `CardEditions.issued` in the same statement, and `UNIQUE(design_id, serial)`
  protects against duplicate serials.
- **Idempotent claims** — `ClaimRecords` has `UNIQUE(player_id,
  idempotency_key)` and `UNIQUE(race_result_id)`. Repeating a claim with the
  same key returns the original instance even after a lost response; a
  concurrent duplicate rolls back the whole D1 batch and re-reads the winner.
- **Server-side verification of challenge cards** — every race challenge
  records the selected `cardId`/mode/track and a hashed random challenge token
  in `RaceResults`. Completion verifies the token, expiry, that the selected
  challenge card is a known `CardDesigns` row, that the submitted mode/track/
  card match, and that the finish position, lap count, lap times and total
  time (or drift score) are internally consistent. Only a verified podium
  `RaceResults` row can be used to claim a reward, and the claim also verifies
  the requested reward card belongs to the matching `REWARD_VAULTS` pool.
- **Client source of truth** — `GET /api/sync` returns the player's official
  `CardInstances`, `ClaimRecords` and per-design issued counts. The game
  replaces its server-origin cards with that list and updates reward supply
  counters. When the API is unreachable, the game keeps working offline and
  any claimed reward is saved locally as a clearly marked Preview Edition.
- **Card trading** — an owner offers one official `CardInstances` row under a
  short 6-character trade code (`TradeOffers`). Another player previews the
  code (recorded in `TradeInterests` so it shows up in their received offers)
  and accepts it with one of their own official cards. `POST /api/trades/accept`
  swaps both owners in a single atomic D1 batch gated on a `TradeSwaps` insert
  with `UNIQUE(offer_id)` and `UNIQUE(receiver_id, idempotency_key)`, so
  retries return the original swap and stale or unowned offers change nothing.
  Preview Editions exist only on the device and are never part of trades.
- **Cloud save & recovery code** — the anonymous player identity is the device
  token; Settings shows a grouped Base32 recovery code derived from it. Entering
  that code on another device replaces the local token and runs a sync so
  official cards and claims follow. `PlayerCloudSaves` stores Time Trial and
  Drift records plus Championship trophies, merged best-wise by
  `POST /api/records` on every sync. Local preview editions stay on the device
  and remain marked as Preview Editions.
- **Global leaderboards** — `GET /api/leaderboards` ranks verified Time Trial,
  Drift Challenge and Race results per player and track, supports 50-entry
  pagination, and optionally returns the authenticated player's rank. A
  composite RaceResults index keeps the rankings responsive as results grow.

## Files

- `src/index.js` — Worker fetch handler and API routes.
- `migrations/0001_init.sql` — schema, indexes, trigger and six seeded designs.
- `migrations/0002_trades.sql` — trade offer, interest and swap tables.
- `migrations/0003_cloud_save.sql` — player cloud records and trophies table.
- `migrations/0004_leaderboards.sql` — leaderboard query index on verified race results.
- `wrangler.toml` — Worker + D1 binding configuration.

## Deploying (one-time)

From a computer with Wrangler, in this `backend/` folder:

```sh
wrangler d1 create cardshift-racing-db
# paste the printed database_id into wrangler.toml
wrangler d1 migrations apply cardshift-racing-db --remote
wrangler deploy
```

Or from GitHub Actions: push the repository to GitHub, replace the
`REPLACE_WITH_YOUR_D1_DATABASE_ID` placeholder in `wrangler.toml`, add
`CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` repository secrets, then
run the **Deploy backend** workflow.

After deploying, edit `backend-config.js` at the project root and set:

```js
window.CARDSHIFT_API_BASE = 'https://cardshift-backend.<your-subdomain>.workers.dev';
```

Leave it empty to use the game origin's `/api` path (for example if a Worker
route is bound to the game domain). When no backend is reachable the game
simply stays in offline preview mode.

Set `ALLOWED_ORIGIN` in `wrangler.toml` to the game's published origin for a
tighter CORS policy once you are done testing (`*` works during development).

## API

All authenticated routes use `Authorization: Bearer <playerToken>` and JSON
bodies. Responses are JSON with no-store caching and CORS headers.

| Route | Purpose |
| --- | --- |
| `GET /api/health` | Health check. |
| `POST /api/players` | Idempotently register/look up the player from the bearer token. |
| `POST /api/challenges` | Validate the challenge card design and issue a one-time race challenge token (`mode`, `trackId`, `cardId`). |
| `POST /api/challenges/:id/verify` | Verify challenge token, expiry and result bounds/card identity; returns `raceResultId`, `verified`, `rewardEligible` and `rewardVault`. |
| `POST /api/rewards/claim` | Idempotent reward claim (`idempotencyKey`, `raceResultId`, `cardId`, `source`, `note`). Allocates the next serial or returns the original claim. |
| `GET /api/sync` | Returns player profile, design supply counters, official instances and claims. |
| `GET /api/designs` | Public design supply snapshot. |
| `GET /api/trades` | Lists the player's open sent offers and received offers (codes they previewed). |
| `POST /api/trades` | Creates (or returns) a short-code offer for one owned official instance (`instanceId`). |
| `POST /api/trades/preview` | Previews a trade `code`, records interest and reports whether this player can accept it. |
| `POST /api/trades/accept` | Atomically swaps the offered instance for the caller's `giveInstanceId`; idempotent via `idempotencyKey`. |
| `POST /api/records` | Merges Time Trial / Drift records and Championship trophies into the player's cloud save and returns the merged copy. |
| `GET /api/leaderboards?trackId=<id>&mode=<mode>&page=<n>&pageSize=50` | Public verified per-player bests for a track and mode, page totals, and the authenticated player's rank/entry when a bearer token is supplied. |

Verification rules live in `verifyResult()` in `src/index.js` and the reward
vault lists in `REWARD_VAULTS` mirror `rewards.json`; keep both in sync with
the game's card supplies and reward catalog when those change.
