import { getDiscogs } from "../services/discogs.service.js";
import { allowMethods, queryString } from "./http.js";

/**
 * GET /api/discogs?path=/artists/1/releases&sort=year&page=1
 *
 * The browser's Discogs reads (releases, masters and their versions,
 * artists and their discographies), signed with the app's key and secret.
 * Discogs stopped answering unauthenticated requests on 1 December 2025,
 * so the browser can no longer call it directly.
 *
 * Only the paths and query parameters the app uses are passed on, so this
 * is no open proxy for the key. The key's 60 a minute are shared by every
 * user, so answers are cached at the CDN: anyone reading the same release
 * or discography after the first costs Discogs nothing. Discogs's 429 is
 * passed on with its Retry-After; the client waits and tries again.
 */

const ID = "\\d{1,10}";
const PAGING = ["page", "per_page", "sort", "sort_order"];
export const ROUTES = [
  { pattern: new RegExp(`^/releases/${ID}$`), params: [] },
  { pattern: new RegExp(`^/masters/${ID}$`), params: [] },
  { pattern: new RegExp(`^/masters/${ID}/versions$`), params: PAGING },
  { pattern: new RegExp(`^/artists/${ID}$`), params: [] },
  { pattern: new RegExp(`^/artists/${ID}/releases$`), params: PAGING },
];
/** Short words (sort keys and orders) or small numbers (pages). */
const VALUE = /^(?:[a-z_]{1,20}|\d{1,4})$/;

export const HIT_CACHE = "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800";
export const MISS_CACHE = "public, s-maxage=86400";

/**
 * The Discogs path and parameters a query asks for, or null when it isn't
 * one the app makes. Unknown parameters are dropped, not refused.
 */
export const discogsRequest = (query = {}) => {
  const path = queryString(query.path);
  const route = ROUTES.find((r) => r.pattern.test(path));
  if (!route) return null;
  const params = {};
  for (const name of route.params) {
    const value = queryString(query[name]);
    if (!value) continue;
    if (!VALUE.test(value)) return null;
    params[name] = value;
  }
  return { path, params };
};

export const createDiscogsHandler =
  ({ getClient = getDiscogs } = {}) =>
  async (req, res) => {
    if (!allowMethods(req, res, ["GET", "HEAD"])) return;
    const request = discogsRequest(req.query);
    if (!request) {
      res.status(400).json({ error: "Not a Discogs path this app reads" });
      return;
    }
    let client;
    try {
      client = getClient();
    } catch (error) {
      console.error("Discogs client unavailable:", error.message);
      res.status(500).json({ error: "Discogs is not configured" });
      return;
    }
    try {
      const { data, rateLimitRemaining } = await client.get(request.path, request.params);
      if (rateLimitRemaining) res.setHeader("X-Ratelimit-Remaining", rateLimitRemaining);
      res.setHeader("Cache-Control", HIT_CACHE);
      res.status(200).json(data);
    } catch (error) {
      console.log("Discogs error:", { path: request.path, status: error.status, rateLimitRemaining: error.rateLimitRemaining });
      if (error.status === 429) {
        res.setHeader("Retry-After", String(Number(error.retryAfter) || 30));
        res.setHeader("Cache-Control", "no-store");
        res.status(429).json({ error: "Discogs is busy" });
        return;
      }
      if (error.status === 404) {
        res.setHeader("Cache-Control", MISS_CACHE);
        res.status(404).json({ error: "Not found on Discogs" });
        return;
      }
      if (error.status === 401 || error.status === 403) {
        console.error("Discogs refused the app's key: check CONSUMER_KEY and CONSUMER_SECRET");
      }
      res.setHeader("Cache-Control", "no-store");
      res.status(502).json({ error: "Discogs didn't answer" });
    }
  };

export default createDiscogsHandler();
