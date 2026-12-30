/** Vega-Lite and what it stands on, from the CDN in one version each, and what we use of them. */
import type { Library } from "../document.ts";

/** In this order: the second one asks for the first as soon as it runs. */
export const VEGA: Library = {
  url: "https://cdn.jsdelivr.net/npm/vega@6.4.6/build/vega.min.js",
  integrity: "sha384-HS3Nswt4ochZIyaRyOexVo9UqEKgCfZrUDOW5x60YaRX9vlaQr/7IWPz9gPbH86I",
};
export const VEGA_LITE: Library = {
  url: "https://cdn.jsdelivr.net/npm/vega-lite@6.5.0/build/vega-lite.min.js",
  integrity: "sha384-pV2l7nzmyxZh02knvUH7N8zvtyCYsYiGt+SsE/emG/dFiBI6G0YJZFZ2FzEX72P3",
};

/** Hears what they would otherwise write into the console. Each of these gives the logger back. */
export type Logger = Record<"level" | "error" | "warn" | "info" | "debug", (...said: unknown[]) => Logger>;

/** Gets what a chart has by its address. */
export interface Loader {
  load(address: string): Promise<string>;
  /** For pictures and links in it. */
  sanitize(address: string): Promise<{ href: string }>;
}

export interface VegaLite {
  /** Throws when the text describes no chart. */
  compile(chart: object, options: { config: object; logger: Logger }): { spec: object };
}
export interface Vega {
  /** Gives a range of colours a name for the charts. */
  scheme(name: string, colours: (share: number) => string): void;
  interpolateColors(colours: string[], space: "lab"): (share: number) => string;
  parse(chart: object): object;
  View: new (
    parsed: object,
    options: { renderer: "none"; loader: Loader; logger: Logger },
  ) => { toSVG(): Promise<string>; finalize(): void };
}
