// Race reward catalogs.
//
// Pool membership for 1st, 2nd and 3rd place and the progress points granted
// for 4th-6th all come from rewards.json at the project root. The file is
// fetched once before the first scene starts; results screens read it
// synchronously from getRewards().

let rewards = null;
let loaded = false;
let pending = null;

function ordinalKey(position) {
  if (position === 1) return '1st';
  if (position === 2) return '2nd';
  if (position === 3) return '3rd';
  return `${position}th`;
}

function normalize(data) {
  if (!data || typeof data !== 'object') return null;
  const pools = {};
  if (data.pools && typeof data.pools === 'object') {
    for (const key of ['1st', '2nd', '3rd']) {
      const pool = data.pools[key];
      if (!pool || typeof pool !== 'object') continue;
      const cards = Array.isArray(pool.cards)
        ? pool.cards.filter((id) => typeof id === 'string')
        : [];
      pools[key] = {
        label: typeof pool.label === 'string' ? pool.label : `${key} place reward`,
        cards
      };
    }
  }
  const progress = {};
  if (data.progress && typeof data.progress === 'object') {
    for (const key of ['4th', '5th', '6th']) {
      const value = Number(data.progress[key]);
      if (Number.isFinite(value) && value > 0) progress[key] = Math.floor(value);
    }
  }
  return { version: data.version ?? 1, pools, progress };
}

/// Fetches rewards.json once and keeps the normalised result. Resolves null
/// when the catalog cannot be loaded, so the game still boots.
export function loadRewards() {
  if (loaded) return Promise.resolve(rewards);
  if (!pending) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    pending = fetch(new URL('../rewards.json', import.meta.url), { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`rewards.json returned ${response.status}`);
        return response.json();
      })
      .then((data) => {
        rewards = normalize(data);
        loaded = true;
        return rewards;
      })
      .catch((error) => {
        console.warn('Reward catalog unavailable:', error);
        rewards = null;
        loaded = true;
        return null;
      })
      .finally(() => clearTimeout(timer));
  }
  return pending;
}

export function getRewards() {
  return rewards;
}

/// The reward pool for a podium finish (1-3), or null when unavailable.
export function rewardPoolFor(position) {
  if (!rewards || position < 1 || position > 3) return null;
  return rewards.pools[ordinalKey(position)] ?? null;
}

/// Progress points granted for a 4th-6th finish, or 0 when unavailable.
export function progressFor(position) {
  if (!rewards || position < 4) return 0;
  return rewards.progress[ordinalKey(position)] ?? 0;
}
