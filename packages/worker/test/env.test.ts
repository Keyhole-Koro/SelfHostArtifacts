import { describe, expect, it } from "@rolltop/testing";
import { atOrigin, type Env, loadConfig } from "../src/core/env.ts";

type Vars = {
  [K in
    | "APP_HOST"
    | "FORMER_HOSTS"
    | "NEXT_HOST"
    | "DEV_LOGIN"
    | "KEEP_VERSIONS"
    | "TRASH_DAYS"
    | "SESSION_SECRET"
    | "CONTENT_TOKEN_SECRET"]?: string | undefined;
};

/** loadConfig over a valid deployment's variables, with some replaced. It never reads the bindings (DB, BLOBS). */
function config(vars: Vars = {}) {
  const base = {
    APP_HOST: "rolltop.example.com",
    SESSION_SECRET: "session-secret",
    CONTENT_TOKEN_SECRET: "content-secret",
  };
  return loadConfig({ ...base, ...vars } as unknown as Env);
}

describe("loadConfig", () => {
  it("refuses DEV_LOGIN on any host but this computer, however it is written", () => {
    for (const host of [
      "rolltop.example.com",
      "localhost.example.com",
      "127.0.0.1.nip.io",
      "rolltop.example.com:8787",
    ]) {
      expect(() => config({ APP_HOST: host, DEV_LOGIN: "true" }), host).toThrow(
        "DEV_LOGIN is only allowed when APP_HOST is localhost",
      );
    }
    expect(() => config({ DEV_LOGIN: " TRUE " })).toThrow("DEV_LOGIN is only allowed when APP_HOST is localhost");
  });

  it("allows DEV_LOGIN on localhost, 127.0.0.1 and [::1], served over http", () => {
    for (const [host, origin] of [
      ["localhost:8787", "http://localhost:8787"],
      ["127.0.0.1:8787", "http://127.0.0.1:8787"],
      ["[::1]:8787", "http://[::1]:8787"],
      ["LOCALHOST:8787", "http://localhost:8787"],
      ["localhost", "http://localhost"],
    ] as const) {
      expect(config({ APP_HOST: host, DEV_LOGIN: "true" }), host).toMatchObject({ devLogin: true, origin });
    }
    expect(config({ APP_HOST: "localhost:8787", DEV_LOGIN: "true" }).rpId).toBe("localhost");
  });

  it('leaves DEV_LOGIN off unless it is "true"', () => {
    expect(config({ APP_HOST: "localhost:8787" })).toMatchObject({ devLogin: false, origin: "http://localhost:8787" });
    for (const value of ["", "false", "1", "yes"]) expect(config({ DEV_LOGIN: value }).devLogin, value).toBe(false);
  });

  it("serves any other host over https, with the host name without the port as the passkey rpId", () => {
    expect(config({ APP_HOST: " Rolltop.Example.com " })).toEqual({
      host: "rolltop.example.com",
      origin: "https://rolltop.example.com",
      origins: ["https://rolltop.example.com"],
      signInOrigins: ["https://rolltop.example.com"],
      rpId: "rolltop.example.com",
      keepVersions: 0,
      trashDays: 30,
      devLogin: false,
    });
    expect(config({ APP_HOST: "rolltop.example.com:8443" })).toMatchObject({
      host: "rolltop.example.com:8443",
      origin: "https://rolltop.example.com:8443",
      rpId: "rolltop.example.com",
    });
  });

  it("refuses to start without APP_HOST or either secret", () => {
    expect(() => config({ APP_HOST: undefined })).toThrow("APP_HOST is not set");
    expect(() => config({ APP_HOST: "  " })).toThrow("APP_HOST is not set");
    const missing = "SESSION_SECRET and CONTENT_TOKEN_SECRET must be set";
    expect(() => config({ SESSION_SECRET: undefined })).toThrow(missing);
    expect(() => config({ SESSION_SECRET: "" })).toThrow(missing);
    expect(() => config({ CONTENT_TOKEN_SECRET: undefined })).toThrow(missing);
    expect(() => config({ CONTENT_TOKEN_SECRET: "" })).toThrow(missing);
  });

  it("reads KEEP_VERSIONS and TRASH_DAYS as non-negative integers, empty meaning the default", () => {
    expect(config({ KEEP_VERSIONS: "5", TRASH_DAYS: "0" })).toMatchObject({ keepVersions: 5, trashDays: 0 });
    expect(config({ KEEP_VERSIONS: "", TRASH_DAYS: "" })).toMatchObject({ keepVersions: 0, trashDays: 30 });
    for (const value of ["-1", "1.5", "x"]) {
      expect(() => config({ KEEP_VERSIONS: value }), value).toThrow(
        `KEEP_VERSIONS must be a non-negative integer, got "${value}"`,
      );
      expect(() => config({ TRASH_DAYS: value }), value).toThrow(
        `TRASH_DAYS must be a non-negative integer, got "${value}"`,
      );
    }
  });

  it("knows the addresses that the site had before, the present one first", () => {
    const origins = (FORMER_HOSTS?: string, APP_HOST = "rolltop.example.com") =>
      config({ FORMER_HOSTS, APP_HOST }).origins;
    for (const none of [undefined, "", "  ", " , "]) expect(origins(none)).toEqual(["https://rolltop.example.com"]);
    expect(origins("pages.example.com")).toEqual(["https://rolltop.example.com", "https://pages.example.com"]);
    expect(origins(" Pages.Example.com ,, old.example.com:8443,pages.example.com")).toEqual([
      "https://rolltop.example.com",
      "https://pages.example.com",
      "https://old.example.com:8443",
    ]);
    // On this computer each is served as it is there.
    expect(origins("127.0.0.1:8787, pages.example.com", "localhost:8787")).toEqual([
      "http://localhost:8787",
      "http://127.0.0.1:8787",
      "https://pages.example.com",
    ]);
  });

  it("knows the address that the site is about to have, where nobody can have signed in yet", () => {
    const hosts = {
      APP_HOST: "pages.example.com",
      FORMER_HOSTS: "old.example.com",
      NEXT_HOST: " Rolltop.example.com ",
    };
    const signIn = ["https://pages.example.com", "https://old.example.com"];
    expect(config(hosts)).toMatchObject({ origins: [...signIn, "https://rolltop.example.com"], signInOrigins: signIn });
    expect(config({ NEXT_HOST: " " }).origins).toEqual(["https://rolltop.example.com"]);
    for (const wrong of ["https://a.example.com", "a.example.com:443", "a.example.com, b.example.com"])
      expect(() => config({ NEXT_HOST: wrong }), wrong).toThrow(
        `NEXT_HOST must be a host name such as "rolltop.example.com", got "${wrong}"`,
      );
    for (const taken of ["pages.example.com", "OLD.example.com"])
      expect(() => config({ ...hosts, NEXT_HOST: taken }), taken).toThrow("NEXT_HOST names a host that the site has");
  });

  it("refuses a former address that is no host name, or is the present one", () => {
    for (const wrong of [
      "https://pages.example.com",
      "pages.example.com/",
      "pages example.com",
      "a@b.example",
      "*.b.example",
    ])
      expect(() => config({ FORMER_HOSTS: `old.example.com, ${wrong}` }), wrong).toThrow(
        `FORMER_HOSTS must be host names separated by commas, such as "pages.example.com", got "${wrong}"`,
      );
    expect(() => config({ FORMER_HOSTS: "old.example.com, Rolltop.example.com" })).toThrow(
      'FORMER_HOSTS names the present host itself (APP_HOST): "rolltop.example.com"',
    );
  });

  it("refuses a host that no browser names so: with the port that goes without saying, or one that cannot be", () => {
    // The first of these is the present host. With the others nobody could sign in, and nothing would have said why.
    for (const wrong of [
      "rolltop.example.com:443",
      "pages.example.com:443",
      "pages.example.com:99999",
      "xn--a.example",
    ]) {
      expect(() => config({ FORMER_HOSTS: wrong }), wrong).toThrow(
        `FORMER_HOSTS must be host names separated by commas, such as "pages.example.com", got "${wrong}"`,
      );
      expect(() => config({ APP_HOST: wrong }), wrong).toThrow(
        `APP_HOST must be a host name such as "rolltop.example.com", got "${wrong}"`,
      );
    }
    expect(() => config({ APP_HOST: "https://rolltop.example.com" })).toThrow("APP_HOST must be a host name");
  });

  it("is that of a former address there, which it still knows for one", () => {
    const present = config({ FORMER_HOSTS: "pages.example.com:8443", KEEP_VERSIONS: "5" });
    expect(atOrigin(present, "https://pages.example.com:8443")).toEqual({
      ...present,
      host: "pages.example.com:8443",
      origin: "https://pages.example.com:8443",
      rpId: "pages.example.com",
    });
  });
});
