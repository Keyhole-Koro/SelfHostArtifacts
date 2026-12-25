/** What the site takes about secrets that are handed over. */
import { z } from "zod";
import { envelopeSchema, publicKeySchema, sealedSchema } from "./envelope.ts";
import { MAX_SECRET_LABEL, MAX_SECRET_PLAINTEXT_BYTES, SECRET_MAX_HOURS } from "./secret.ts";

const TOO_LARGE = "the secret is too large";

export const secretEnvelopeSchema = envelopeSchema(MAX_SECRET_PLAINTEXT_BYTES, TOO_LARGE);
export const secretShareEnvelopeSchema = sealedSchema(MAX_SECRET_PLAINTEXT_BYTES, TOO_LARGE);

export const secretCreateSchema = z.object({
  label: z
    .string()
    .trim()
    .min(1, "label is empty")
    .max(MAX_SECRET_LABEL, `label is longer than ${MAX_SECRET_LABEL} characters`),
  expires_in_hours: z
    .number()
    .int()
    .min(1)
    .max(SECRET_MAX_HOURS, `a request lasts at most ${SECRET_MAX_HOURS} hours`)
    .optional(),
  /** Present for share mode: the ciphertext is put now, and the first browser that opens the link reads it. */
  share: secretShareEnvelopeSchema.optional(),
});
export type SecretCreate = z.infer<typeof secretCreateSchema>;

export const secretSealSchema = z.object({ envelope: secretEnvelopeSchema });

export const secretClaimSchema = z.object({ public_key: publicKeySchema });
