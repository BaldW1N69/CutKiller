import { describe, expect, it } from "vitest";
import { commonsJson, fetchTimed, isPrivateAddress, publicHttpsUrl, retryAfterS } from "../src/net";

describe("third-party URL guard", () => {
  it("knows private, local and metadata addresses", () => {
    for (const ip of [
      "127.0.0.1",
      "10.1.2.3",
      "172.20.0.1",
      "192.168.1.1",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "::1",
      "fd00::1",
      "fe80::1",
      "::ffff:127.0.0.1",
      // IPv4 inside IPv6, as URL parsing writes it (hex): mapped, compatible, NAT64, 6to4.
      "::ffff:7f00:1",
      "::ffff:a9fe:a9fe",
      "::7f00:1",
      "64:ff9b::a9fe:a9fe",
      "2002:c0a8:101::1",
      "::",
      "ff02::1",
      "not-an-ip",
    ])
      expect(isPrivateAddress(ip), ip).toBe(true);
    for (const ip of ["93.184.216.34", "172.66.153.86", "2606:4700::6810:1101", "::ffff:5db8:d822"])
      expect(isPrivateAddress(ip), ip).toBe(false);
  });

  it("accepts https to a public host, refuses everything else", async () => {
    const publicDns = async () => ["93.184.216.34"];
    const privateDns = async () => ["10.0.0.7"];
    await expect(publicHttpsUrl("https://upload.wikimedia.org/a.webm", publicDns)).resolves.toContain(
      "wikimedia",
    );
    await expect(publicHttpsUrl("http://upload.wikimedia.org/a.webm", publicDns)).rejects.toThrow();
    await expect(publicHttpsUrl("file:///etc/passwd", publicDns)).rejects.toThrow();
    await expect(publicHttpsUrl("https://intranet.example/a.mp4", privateDns)).rejects.toThrow();
    await expect(publicHttpsUrl("https://127.0.0.1/a.mp4", publicDns)).rejects.toThrow();
    // A literal IPv6 host is normalised to hex by URL parsing: still refused.
    await expect(publicHttpsUrl("https://[::ffff:127.0.0.1]/a.mp4", publicDns)).rejects.toThrow();
    await expect(publicHttpsUrl("https://[::ffff:169.254.169.254]/latest", publicDns)).rejects.toThrow();
  });
});

describe("fetchTimed", () => {
  const silent: typeof fetch = (_url, init) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
    });

  it("gives up on a server that never answers", async () => {
    await expect(fetchTimed(silent, "https://api.example.org/", {}, 20)).rejects.toThrow(/20|0\.02/);
  });

  it("returns the response of a server that answers", async () => {
    const ok: typeof fetch = async () => new Response("ok");
    expect(await (await fetchTimed(ok, "https://api.example.org/", {}, 20)).text()).toBe("ok");
  });

  it("waits as long as the server asks when it is sent too many requests", async () => {
    const waits: number[] = [];
    const sleep = async (ms: number) => void waits.push(ms);
    const limited = (times: number, header?: string) => {
      let n = 0;
      return (async () =>
        n++ < times
          ? new Response("slow down", {
              status: 429,
              ...(header ? { headers: { "Retry-After": header } } : {}),
            })
          : new Response("ok")) as typeof fetch;
    };
    const get = (f: typeof fetch) => fetchTimed(f, "https://api.example.org/", {}, 1000, sleep);
    expect(await (await get(limited(2, "5"))).text()).toBe("ok");
    expect(waits).toEqual([5000, 7000]);
    // Still refused after three more tries, or told to come back much later: the refusal is returned.
    expect((await get(limited(9))).status).toBe(429);
    waits.length = 0;
    expect((await get(limited(1, "3600"))).status).toBe(429);
    expect(waits).toEqual([]);
    // Another error is not a reason to insist.
    const broken = (async () => new Response("", { status: 500 })) as typeof fetch;
    expect((await get(broken)).status).toBe(500);
    expect(waits).toEqual([]);
  });

  it("does not take « search is too busy » for « nothing found », and asks Commons one thing at a time", async () => {
    const waits: number[] = [];
    const sleep = async (ms: number) => void waits.push(ms);
    let open = 0;
    let most = 0;
    let n = 0;
    const commons = (async () => {
      most = Math.max(most, ++open);
      await Promise.resolve();
      open--;
      return Response.json(
        n++ === 0 ? { error: { code: "cirrussearch-too-busy-error" } } : { query: { pages: {} } },
      );
    }) as typeof fetch;
    const url = "https://commons.wikimedia.org/w/api.php";
    const both = await Promise.all([1, 2].map(() => commonsJson(commons, url, {}, sleep)));
    expect(both).toEqual([{ query: { pages: {} } }, { query: { pages: {} } }]);
    expect(waits).toHaveLength(1);
    expect(most).toBe(1);
    const wrong = (async () => Response.json({ error: { code: "badvalue" } })) as typeof fetch;
    await expect(commonsJson(wrong, url, {}, sleep)).rejects.toThrow("badvalue");
  });

  it("reads Retry-After as seconds or as a date", () => {
    const now = Date.parse("2026-01-01T00:00:00Z");
    expect(retryAfterS("11", now)).toBe(11);
    expect(retryAfterS("Thu, 01 Jan 2026 00:00:08 GMT", now)).toBe(8);
    expect(retryAfterS(null, now)).toBe(2);
    expect(retryAfterS("soon", now)).toBe(2);
  });
});
