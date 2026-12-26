// Replaced with package.json's version when build.mjs bundles the command.
declare const __OKIBA_VERSION__: string | undefined;

export const VERSION = typeof __OKIBA_VERSION__ === "string" ? __OKIBA_VERSION__ : "dev";
