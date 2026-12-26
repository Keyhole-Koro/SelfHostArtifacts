// Replaced with package.json's version when build.mjs bundles the command.
declare const __ROLLTOP_VERSION__: string | undefined;

export const VERSION = typeof __ROLLTOP_VERSION__ === "string" ? __ROLLTOP_VERSION__ : "dev";
