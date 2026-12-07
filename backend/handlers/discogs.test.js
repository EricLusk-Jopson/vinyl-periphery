import { test } from "node:test";
import assert from "node:assert/strict";
import { createDiscogsHandler, discogsRequest, HIT_CACHE, MISS_CACHE } from "./discogs.js";
import { mockRequest, mockResponse } from "./testing.js";
import { DiscogsAPIError } from "../services/discogs.service.js";

const quiet = async (fn) => {
  const { log, error } = console;
  console.log = () => {};
  console.error = () => {};
  try {
    return await fn();
  } finally {
    console.log = log;
    console.error = error;
  }
};

const fakeClient = (answer) => {
  const calls = [];
  return {
    calls,
    getClient: () => ({
      get: async (path, params) => {
        calls.push([path, params]);
        return answer(path, params);
      },
    }),
  };
};

const ask = async (handler, query, method = "GET") => {
  const res = mockResponse();
  await quiet(() => handler(mockRequest({ method, query }), res));
  return res;
};

test("passes on only the paths the app reads", () => {
  for (const path of ["/releases/1", "/masters/2", "/masters/2/versions", "/artists/3", "/artists/3/releases"]) {
    assert.deepEqual(discogsRequest({ path }), { path, params: {} }, path);
  }
  for (const path of [
    "",
    "/database/search",
    "/users/me",
    "/releases/1/rating",
    "/releases/x",
    "/releases/12345678901",
    "releases/1",
    "/releases/1/",
    "/artists/3/releases?key=x",
    "/../oauth/identity",
    "//evil.example/releases/1",
  ]) {
    assert.equal(discogsRequest({ path }), null, path);
  }
});

test("keeps the paging parameters a route takes and drops the rest", () => {
  assert.deepEqual(
    discogsRequest({ path: "/artists/3/releases", sort: "year", sort_order: "desc", per_page: "500", page: "2", token: "x" }),
    { path: "/artists/3/releases", params: { sort: "year", sort_order: "desc", per_page: "500", page: "2" } },
  );
  assert.deepEqual(discogsRequest({ path: "/releases/1", page: "2" }), { path: "/releases/1", params: {} });
  assert.equal(discogsRequest({ path: "/artists/3/releases", sort: "year&key=1" }), null);
  assert.equal(discogsRequest({ path: "/artists/3/releases", page: "99999" }), null);
});

test("answers with Discogs's data, cached at the CDN", async () => {
  const { calls, getClient } = fakeClient(() => ({ data: { id: 1 }, rateLimitRemaining: "42" }));
  const handler = createDiscogsHandler({ getClient });
  const res = await ask(handler, { path: "/masters/2/versions", per_page: "5" });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { id: 1 });
  assert.equal(res.headers["cache-control"], HIT_CACHE);
  assert.equal(res.headers["x-ratelimit-remaining"], "42");
  assert.deepEqual(calls, [["/masters/2/versions", { per_page: "5" }]]);
});

test("refuses other paths and methods without calling Discogs", async () => {
  const { calls, getClient } = fakeClient(() => assert.fail("should not call"));
  const handler = createDiscogsHandler({ getClient });
  assert.equal((await ask(handler, { path: "/database/search" })).statusCode, 400);
  assert.equal((await ask(handler, { path: "/releases/1" }, "POST")).statusCode, 405);
  assert.equal(calls.length, 0);
});

test("passes a 429 on with its Retry-After, uncached", async () => {
  const handler = createDiscogsHandler(
    fakeClient(() => {
      const error = new DiscogsAPIError("busy", 429, "0");
      error.retryAfter = "12";
      throw error;
    }),
  );
  const res = await ask(handler, { path: "/releases/1" });
  assert.equal(res.statusCode, 429);
  assert.equal(res.headers["retry-after"], "12");
  assert.equal(res.headers["cache-control"], "no-store");
});

test("caches a 404 for a day and turns other failures into an uncached 502", async () => {
  const notFound = await ask(
    createDiscogsHandler(fakeClient(() => { throw new DiscogsAPIError("missing", 404); })),
    { path: "/releases/1" },
  );
  assert.equal(notFound.statusCode, 404);
  assert.equal(notFound.headers["cache-control"], MISS_CACHE);
  for (const status of [401, 500, 504]) {
    const res = await ask(
      createDiscogsHandler(fakeClient(() => { throw new DiscogsAPIError("no", status); })),
      { path: "/releases/1" },
    );
    assert.equal(res.statusCode, 502, String(status));
    assert.equal(res.headers["cache-control"], "no-store");
  }
});

test("answers 500 when the key isn't configured", async () => {
  const handler = createDiscogsHandler({ getClient: () => { throw new Error("Consumer key and secret are required"); } });
  assert.equal((await ask(handler, { path: "/releases/1" })).statusCode, 500);
});
