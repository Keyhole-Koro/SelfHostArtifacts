/** Mermaid, from the CDN in one version: its address with the hash of the file, and what we use of it. */
import type { Library } from "../document.ts";

/** All kinds of diagrams in one file, which is large: it is loaded only where there is a diagram. */
export const MERMAID: Library = {
  url: "https://cdn.jsdelivr.net/npm/mermaid@13.0.0/dist/mermaid.min.js",
  integrity: "sha384-TxQHtmX41zT7+Usuq2Lc2q3Scx8O5jnvSSzQp9Gc4i6ikEsihcZ8gi3eLehP3b5F",
};

export interface Mermaid {
  /** With an `availableWidth` it draws narrower what it can. `config` counts for this drawing only. */
  render(
    id: string,
    source: string,
    options: { availableWidth: number; config: object },
  ): Promise<{ svg: string; width: number; height: number }>;
}

/** What it throws for a text that is no diagram. */
export interface MermaidError extends Error {
  /** What is wrong, and often how to mend it, in one line. */
  shortMessage: string;
  /** 0 when it is not about a line. */
  line: number;
}
