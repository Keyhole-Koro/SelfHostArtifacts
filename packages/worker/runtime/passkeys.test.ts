import { useRealSite } from "./real.ts";

// Among other things, what works once: an invite, a sign-in link, the answer of a passkey.
useRealSite();
await import("../test/passkeys.test.ts");
