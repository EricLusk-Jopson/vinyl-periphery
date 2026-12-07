import { discogsFetch, discogsProxyUrl, retryAfterSeconds } from "./discogs";

const reply = (status: number, retryAfter?: string) =>
  ({
    ok: status < 400,
    status,
    headers: new Headers(retryAfter ? { "Retry-After": retryAfter } : {}),
    json: async () => ({ status }),
  }) as unknown as Response;

describe("discogsProxyUrl", () => {
  it("names the Discogs path and its parameters", () => {
    expect(discogsProxyUrl("/releases/1")).toBe(
      "/api/discogs?path=%2Freleases%2F1",
    );
    expect(discogsProxyUrl("/artists/2/releases", { page: "3" })).toBe(
      "/api/discogs?path=%2Fartists%2F2%2Freleases&page=3",
    );
  });
});

describe("retryAfterSeconds", () => {
  it("follows Retry-After, capped, with a default", () => {
    expect(retryAfterSeconds(reply(429, "5"))).toBe(5);
    expect(retryAfterSeconds(reply(429, "600"))).toBe(60);
    expect(retryAfterSeconds(reply(429))).toBe(20);
    expect(retryAfterSeconds(reply(429, "soon"))).toBe(20);
  });
});

describe("discogsFetch", () => {
  beforeAll(() => jest.useFakeTimers());
  afterAll(() => jest.useRealTimers());

  it("waits out a 429 and tries again", async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(reply(429, "2"))
      .mockResolvedValueOnce(reply(200));
    global.fetch = fetchMock;
    const result = discogsFetch("/releases/1");
    await jest.advanceTimersByTimeAsync(1_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1_000);
    expect((await result).status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("gives up after a few 429s, returning the last", async () => {
    const fetchMock = jest.fn().mockResolvedValue(reply(429, "1"));
    global.fetch = fetchMock;
    const result = discogsFetch("/releases/1");
    await jest.advanceTimersByTimeAsync(10_000);
    expect((await result).status).toBe(429);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("returns other failures at once", async () => {
    const fetchMock = jest.fn().mockResolvedValue(reply(502));
    global.fetch = fetchMock;
    expect((await discogsFetch("/releases/1")).status).toBe(502);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("stops waiting when cancelled", async () => {
    global.fetch = jest.fn().mockResolvedValue(reply(429, "30"));
    const controller = new AbortController();
    const result = discogsFetch("/releases/1", {}, controller.signal);
    const caught = result.catch((e) => e);
    await jest.advanceTimersByTimeAsync(1_000);
    controller.abort();
    expect((await caught).name).toBe("AbortError");
  });
});
