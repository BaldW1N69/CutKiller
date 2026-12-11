import { describe, expect, it } from "vitest";
import { fetchTimed, isPrivateAddress, publicHttpsUrl } from "../src/net";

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
});
