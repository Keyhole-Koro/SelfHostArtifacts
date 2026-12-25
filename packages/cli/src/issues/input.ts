import { PRIORITY_NAMES } from "@artifact/shared";
import type { Zod } from "../operation.ts";

/** What several of the tools on issues take. */

export const key = (z: Zod) => z.string().describe('Its key ("HAR-12") or address');

export const keys = (z: Zod) => z.array(z.string()).optional();

export const links = (z: Zod) => z.array(z.object({ url: z.string(), title: z.string().optional() })).optional();

export const pictures = (z: Zod) =>
  z
    .array(z.string())
    .optional()
    .describe(
      "Absolute paths of local PNG, JPEG, WebP or GIF files to show in the text: write ![what it shows](file name) where each goes, or it goes to the end",
    );

export const priority = (z: Zod) => z.enum(PRIORITY_NAMES).optional();

export const choices = (z: Zod) => z.array(z.string()).max(8).optional();
