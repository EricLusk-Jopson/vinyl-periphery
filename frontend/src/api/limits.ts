/**
 * Pause after each Discogs call. Calls go through /api/discogs with the
 * app's key, whose 60 a minute are shared by every user (the CDN's cached
 * answers don't count), so one browser keeps to 24 a minute and leaves
 * room for others. A 429 is waited out (`discogsFetch`).
 */
export const REQUEST_DELAY_MS = 2500;

/** Discography items per call. Discogs allows up to 500. */
export const DISCOGRAPHY_PAGE_SIZE = 500;

/**
 * Most discography pages read per contributor (2,000 items). Almost everyone
 * fits in one page; the cap keeps a search of several very prolific people
 * within a reasonable time at Discogs's rate limit. Pages come newest
 * first, so the cap drops a person's oldest credits.
 */
export const MAX_DISCOGRAPHY_PAGES = 4;

/** How many of the top search results we read credits from. */
export const MAX_RELEASES = 5;

/**
 * Most versions of one result album read for credits when its row opens:
 * the ones its people are listed on, then the master's main release.
 */
export const MAX_CREDIT_VERSIONS = 3;
