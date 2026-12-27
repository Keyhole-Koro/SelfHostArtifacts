import { useRealSite } from "./real.ts";

// A new key of a collection comes with all that belongs to it or not at all, and it is D1 that takes back a batch.
useRealSite();
await import("../test/vault.test.ts");
await import("../test/vault-push.test.ts");
