import {
  type LoginLinkResponse,
  loginLinkSchema,
  type PairPollResponse,
  type PairStartResponse,
  pairStartSchema,
} from "@artifact/shared";
import { Hono } from "hono";
import type { AppEnv } from "../core/app.ts";
import { jsonBody } from "../core/request.ts";
import { LOGIN_LINK_SECONDS, linkForDevice } from "./login-links.ts";
import { askToPair, limitPairing, pollPairing } from "./pairing.ts";

/** Pairing a computer. At /api/v1/devices/pair, for anybody: the computer has no key here yet to sign with. */
export const pairingApi = new Hono<AppEnv>();

pairingApi.post("/", async (c) => {
  await limitPairing(c.var.work);
  const asked = await jsonBody(c, pairStartSchema);
  return c.json<PairStartResponse>(await askToPair(c.var.work, asked), 201);
});

pairingApi.get("/:code", async (c) => c.json<PairPollResponse>(await pollPairing(c.var.work, c.req.param("code"))));

/** What a paired computer asks for its user. At /api/v1. */
export const accountsApi = new Hono<AppEnv>();

accountsApi.post("/login-links", async (c) => {
  const { next } = await jsonBody(c, loginLinkSchema);
  const url = await linkForDevice(c.var.work, c.var.device, next);
  return c.json<LoginLinkResponse>({ url, expires_in: LOGIN_LINK_SECONDS }, 201);
});
