import { PRIORITY_NAMES } from "@codesk/shared";
import type { Zod } from "../operation.ts";

/** What several of the tools on issues take. */

export const key = (z: Zod) => z.string().describe('Its key ("HAR-12") or address');

export const keys = (z: Zod) => z.array(z.string()).optional();

export const links = (z: Zod) => z.array(z.strictObject({ url: z.string(), title: z.string().optional() })).optional();

export const pictures = (z: Zod) =>
  z
    .array(z.string())
    .optional()
    .describe(
      "Absolute paths of local PNG, JPEG, WebP or GIF files to show in the text: write ![what it shows](file name) where each goes, or it goes to the end",
    );

export const priority = (z: Zod) => z.enum(PRIORITY_NAMES).optional();

/** What makes a question one that is answered with a tap. */
export const answers = (z: Zod) => ({
  choices: z
    .array(z.string())
    .max(8)
    .optional()
    .describe(
      "For a question that can be answered by choosing, which most can: two to four answers, each short enough for a button",
    ),
  recommended: z
    .string()
    .optional()
    .describe("The one of the choices that you would take, word for word. The question says why"),
  for_owner: z
    .boolean()
    .optional()
    .describe(
      "For a question that only the owner of the site can decide, whoever receives the issue: about production, costs, secrets or access",
    ),
});
