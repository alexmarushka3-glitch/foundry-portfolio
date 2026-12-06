import { afterEach, describe, expect, it } from "vitest";
import { POST as login } from "@/app/api/admin/login/route";
import { MemoryLiveBrake } from "@/lib/server/liveBrake";
import { MemoryLoginBrake } from "@/lib/server/loginBrake";
import { LiveLimiter, browserKey } from "@/lib/server/rateLimit";
import { hashVisitor } from "@/lib/server/runLog";
import { addressKey, visitorAddress } from "@/lib/server/runApi";
import { MemoryShareBrake } from "@/lib/server/shareBrake";
import { resetServerState } from "@/lib/server/state";

// Security pass, December 2026, finding F: one IPv6 customer usually holds a whole /64 block (18 million million
// million addresses), so a limit that counts single IPv6 addresses limits nothing. Every limit that counts by
// address now counts an IPv6 address by its /64 block.

describe("addressKey", () => {
  const SAME_KEY: [string, string[], string][] = [
    [
      "one address written in different ways",
      [
        "2001:db8::1",
        "2001:DB8::1",
        "2001:0db8:0000:0000:0000:0000:0000:0001",
        "2001:db8:0:0:0:0:0:1",
        "2001:db8:0:0::1",
        "2001:db8::0:1",
        "  2001:db8::1  ",
        "[2001:db8::1]",
        "[2001:db8::1]:443",
        "2001:db8::1%eth0",
        "[2001:db8::1%25eth0]:8080",
        "2001:db8::0.0.0.1",
      ],
      "2001:db8:0:0::/64",
    ],
    [
      "two addresses in one /64",
      [
        "2001:db8:aa:bb::1",
        "2001:db8:aa:bb:ffff:ffff:ffff:ffff",
        "2001:0DB8:00AA:00BB:1234:5678:9abc:def0",
        "2001:db8:aa:bb::",
      ],
      "2001:db8:aa:bb::/64",
    ],
    ["the loopback address", ["::1", "0:0:0:0:0:0:0:1"], "0:0:0:0::/64"],
    ["the unspecified address", ["::"], "0:0:0:0::/64"],
    ["a link-local address with a zone", ["fe80::1%eth0", "FE80::abcd%wlan0"], "fe80:0:0:0::/64"],
    [
      "an IPv4 address carried inside IPv6",
      ["::ffff:192.0.2.1", "::FFFF:192.0.2.1", "::ffff:c000:201", "0:0:0:0:0:ffff:192.0.2.1"],
      "192.0.2.1",
    ],
    ["[::ffff:192.0.2.1]:443 in brackets with a port", ["[::ffff:192.0.2.1]:443"], "192.0.2.1"],
  ];
  for (const [name, spellings, key] of SAME_KEY) {
    it(`${name}: one key`, () => {
      for (const spelling of spellings) expect(addressKey(spelling), spelling).toBe(key);
    });
  }

  it("different /64 blocks get different keys", () => {
    const keys = [
      "2001:db8:aa:bb::1",
      "2001:db8:aa:bc::1",
      "2001:db8:ab:bb::1",
      "2001:db9:aa:bb::1",
      "2002:db8:aa:bb::1",
      "2001:db8:aa::1",
      "2001:db8::aa:bb:0:0:1",
    ].map(addressKey);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("leaves an IPv4 address as it is", () => {
    for (const address of ["192.0.2.1", "203.0.113.254", "10.0.0.1", "0.0.0.0", "255.255.255.255"])
      expect(addressKey(address)).toBe(address);
    expect(addressKey("  192.0.2.1 ")).toBe("192.0.2.1");
  });

  it("an IPv4 address and the same address carried inside IPv6 are one key", () => {
    expect(addressKey("::ffff:203.0.113.7")).toBe(addressKey("203.0.113.7"));
  });

  it("returns anything that is not an address unchanged, lower-cased and trimmed", () => {
    const ODD: [string, string][] = [
      ["unknown", "unknown"],
      ["Unknown", "unknown"],
      ["", ""],
      ["   ", ""],
      [" Some-Proxy ", "some-proxy"],
      ["192.0.2.1:8080", "192.0.2.1:8080"],
      ["1.2.3", "1.2.3"],
      [":", ":"],
      [":::", ":::"],
      ["2001:db8", "2001:db8"],
      ["2001:db8::1::2", "2001:db8::1::2"],
      ["1:2:3:4:5:6:7:8:9", "1:2:3:4:5:6:7:8:9"],
      ["1:2:3:4:5:6:7::8", "1:2:3:4:5:6:7::8"],
      ["2001:db8::12345", "2001:db8::12345"],
      ["2001:db8::xyz", "2001:db8::xyz"],
      ["2001:DB8::XYZ", "2001:db8::xyz"],
      ["::ffff:999.0.2.1", "::ffff:999.0.2.1"],
      ["::ffff:1.2.3", "::ffff:1.2.3"],
      ["[2001:db8::1", "[2001:db8::1"],
      ["[2001:db8::1]junk", "[2001:db8::1]junk"],
      ["[2001:db8::1]:port", "[2001:db8::1]:port"],
      ["[192.0.2.1]", "[192.0.2.1]"],
      ["a:b:c:d:e:f:1.2.3.4:5", "a:b:c:d:e:f:1.2.3.4:5"],
    ];
    for (const [input, expected] of ODD) expect(addressKey(input), input).toBe(expected);
  });

  it("never throws, whatever it is given", () => {
    for (const input of ["%", "[", "]", "[]", "[]:", "::%", ":".repeat(50), "\u0000", "::ffff:"])
      expect(() => addressKey(input)).not.toThrow();
  });
});

describe("visitorAddress counts an IPv6 visitor by /64", () => {
  it("returns the block for IPv6 and the address itself for IPv4", () => {
    const from = (value: string) => visitorAddress(new Headers({ "x-forwarded-for": value }));
    expect(from("2001:DB8:1:2:3:4:5:6, 10.0.0.1")).toBe("2001:db8:1:2::/64");
    expect(from("192.0.2.1, 10.0.0.1")).toBe("192.0.2.1");
    expect(from("::ffff:192.0.2.1")).toBe("192.0.2.1");
    expect(visitorAddress(new Headers({ "x-real-ip": "2001:db8:1:2::9" }))).toBe(
      "2001:db8:1:2::/64",
    );
    expect(visitorAddress(new Headers())).toBe("unknown");
  });

  it("the run log's visitor hash is one per /64, so one IPv6 household is one visitor", () => {
    const hash = (value: string) =>
      hashVisitor(visitorAddress(new Headers({ "x-forwarded-for": value })));
    expect(hash("2001:db8:1:2::1")).toBe(hash("2001:db8:1:2:aaaa:bbbb:cccc:dddd"));
    expect(hash("2001:db8:1:2::1")).not.toBe(hash("2001:db8:1:3::1"));
    expect(hash("192.0.2.1")).not.toBe(hash("192.0.2.2"));
  });
});

describe("limits count two addresses in one /64 together", () => {
  const key = (value: string) => visitorAddress(new Headers({ "x-forwarded-for": value }));
  const A = "2001:db8:1:2::1";
  const B = "2001:db8:1:2:aaaa:bbbb:cccc:dddd";
  const OTHER = "2001:db8:1:3::1";

  afterEach(() => {
    delete process.env.ADMIN_TOKEN;
    resetServerState();
  });

  it("sign-in tries, through the route", async () => {
    process.env.ADMIN_TOKEN = "correct horse battery staple";
    resetServerState();
    const attempt = (address: string) =>
      login(
        new Request("http://t/api/admin/login", {
          method: "POST",
          headers: { "content-type": "application/json", "x-forwarded-for": address },
          body: JSON.stringify({ token: "nope" }),
        }),
      );
    for (let i = 0; i < 5; i++) expect((await attempt(`2001:db8:1:2::${i + 1}`)).status).toBe(401);
    expect((await attempt(B)).status).toBe(429);
    expect((await attempt(OTHER)).status).toBe(401);
  });

  it("sign-in tries, in the memory brake", async () => {
    const brake = new MemoryLoginBrake();
    for (let i = 0; i < 5; i++) expect(await brake.hit(key(`2001:db8:1:2::${i + 1}`))).toBe(true);
    expect(await brake.hit(key(B))).toBe(false);
    expect(await brake.hit(key(OTHER))).toBe(true);
  });

  it("the live-run network limit, with a different browser each time", async () => {
    const brake = new MemoryLiveBrake(
      new LiveLimiter({ perHour: 2, perNetworkHour: 3, perDay: 100 }),
    );
    expect(await brake.check(key(A), "browser-1")).toBeNull();
    expect(await brake.check(key(B), "browser-2")).toBeNull();
    expect(await brake.check(key("2001:db8:1:2::77"), "browser-3")).toBeNull();
    expect(await brake.check(key("2001:db8:1:2::78"), "browser-4")).toMatch(/Your network/);
    expect(await brake.check(key(OTHER), "browser-5")).toBeNull();
  });

  it("the live-run browser limit when no browser id was sent (the key is built from the address)", async () => {
    expect(browserKey(key(A))).toBe(browserKey(key(B)));
    expect(browserKey(key(A))).not.toBe(browserKey(key(OTHER)));
    const brake = new MemoryLiveBrake(
      new LiveLimiter({ perHour: 2, perNetworkHour: 50, perDay: 100 }),
    );
    expect(await brake.check(key(A))).toBeNull();
    expect(await brake.check(key(B))).toBeNull();
    expect(await brake.check(key("2001:db8:1:2::77"))).toMatch(/2 live runs this hour/);
    expect(await brake.check(key(OTHER))).toBeNull();
  });

  it("link making", async () => {
    const brake = new MemoryShareBrake({ perHour: 2, perDay: 100 });
    expect(await brake.check(key(A))).toBeNull();
    expect(await brake.check(key(B))).toBeNull();
    expect(await brake.check(key("2001:db8:1:2::77"))).toMatch(/2 links this hour/);
    expect(await brake.check(key(OTHER))).toBeNull();
  });
});
