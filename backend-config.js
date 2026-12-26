// CardShift Racing backend endpoint configuration.
//
// Deploy the Cloudflare Worker + D1 backend in backend/ and paste its URL here
// to turn on official global limited editions. Leave empty to use the same
// origin's /api path. When the backend is unreachable the game keeps working
// offline and marks reward cards as local preview editions.
window.CARDSHIFT_API_BASE = 'https://cardshift-backend.cardshift-3074.workers.dev';
