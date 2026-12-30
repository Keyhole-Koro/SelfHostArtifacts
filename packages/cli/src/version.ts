// Replaced with package.json's version when build.mjs bundles the command.
declare const __CODESK_VERSION__: string | undefined;

export const VERSION = typeof __CODESK_VERSION__ === "string" ? __CODESK_VERSION__ : "dev";
