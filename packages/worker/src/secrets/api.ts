import {
  type SecretCreateResponse,
  type SecretListResponse,
  type SecretSummary,
  secretCreateSchema,
  secretSealSchema,
} from "@artifact/shared";
import { Hono } from "hono";
import type { AppEnv } from "../core/app.ts";
import { jsonBody, limitOf } from "../core/request.ts";
import {
  claimedRequest,
  createSecret,
  deleteSecret,
  describeSecret,
  listSecrets,
  secretNamed,
  sendSecret,
  statusOf,
} from "./secrets.ts";

/** The sender's side of a handoff, for a paired device. At /api/v1/secrets. */
export const secretsApi = new Hono<AppEnv>();

secretsApi.post("/", async (c) => {
  const asked = await jsonBody(c, secretCreateSchema);
  return c.json<SecretCreateResponse>(await createSecret(c.var.work, c.var.device.id, asked), 201);
});

secretsApi.get("/", async (c) =>
  c.json<SecretListResponse>({ secrets: await listSecrets(c.var.work, limitOf(c, 25, 200)) }),
);

secretsApi.get("/:id", async (c) => c.json<SecretSummary>(await describeSecret(c.var.work, c.req.param("id"))));

secretsApi.put("/:id/sealed", async (c) => {
  // Where the request stands comes first: its answer helps more than one about the envelope.
  const row = await claimedRequest(c.var.work, c.req.param("id"));
  const { envelope } = await jsonBody(c, secretSealSchema);
  await sendSecret(c.var.work, row, envelope);
  return c.json({ status: "sealed" });
});

secretsApi.delete("/:id", async (c) => {
  const row = await secretNamed(c.var.work, c.req.param("id"));
  const ended = await deleteSecret(c.var.work, row.id, "device");
  return c.json({ deleted: true, status: ended ? "deleted" : statusOf(row) });
});
