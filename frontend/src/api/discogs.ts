import { sleep } from "./abort";

/**
 * Discogs reads from the browser go through the app's own /api/discogs,
 * which signs them with the app's key: Discogs has refused unauthenticated
 * requests since 1 December 2025. The key's 60 a minute are shared by every
 * user, so a 429 (with Retry-After) is a real possibility: calls wait and
 * try again a few times before failing.
 */

/** Tries after a 429 before giving up. */
export const BUSY_RETRIES = 3;
/** Wait when a 429 names none, and the most waited at once. */
const DEFAULT_RETRY_S = 20;
const MAX_RETRY_S = 60;

/**
 * The app's URL for a Discogs API path, e.g. discogsProxyUrl("/releases/1")
 * or discogsProxyUrl("/artists/2/releases", { page: "1" }).
 */
export const discogsProxyUrl = (
  path: string,
  params: Record<string, string> = {},
): string => `/api/discogs?${new URLSearchParams({ path, ...params })}`;

/** Seconds to wait after a 429, from its Retry-After. */
export const retryAfterSeconds = (response: Response): number => {
  const value = Number(response.headers?.get?.("Retry-After"));
  return Number.isFinite(value) && value > 0
    ? Math.min(value, MAX_RETRY_S)
    : DEFAULT_RETRY_S;
};

/**
 * Fetches a Discogs path through the app, waiting out up to BUSY_RETRIES
 * 429s. Resolves with the last response, ok or not, like fetch.
 */
export async function discogsFetch(
  path: string,
  params: Record<string, string> = {},
  signal?: AbortSignal,
): Promise<Response> {
  const url = discogsProxyUrl(path, params);
  for (let attempt = 0; ; attempt++) {
    const response = await (signal ? fetch(url, { signal }) : fetch(url));
    if (response.status !== 429 || attempt >= BUSY_RETRIES) return response;
    await sleep(retryAfterSeconds(response) * 1000, signal);
  }
}
