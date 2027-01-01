import { Hono } from "hono";
import { accountScreen } from "../accounts/screens/account.ts";
import { accountSettings } from "../accounts/screens/settings.ts";
import { alarmForms } from "../alarms/settings.ts";
import type { AppEnv } from "../core/app.ts";
import { pageSettings } from "../pages/screens/settings.ts";
import { secretSettings } from "../secrets/settings.ts";
import { logSettings } from "./log.ts";
import { trashSettings } from "./trash.ts";

/**
 * The settings, a screen for each part: one's own account, and for the owner all that is set for the whole site. Each part
 * is in the folder of what it is about. A project has its own (projects/settings.ts). For all of them one has to have come
 * in with a passkey: the key of a computer, which may be stolen, is not enough.
 */
export const settingsScreens = new Hono<AppEnv>();
settingsScreens.route("/", accountScreen);
settingsScreens.route("/", alarmForms);
for (const part of [accountSettings, pageSettings, trashSettings, logSettings])
  settingsScreens.route("/settings", part);
settingsScreens.route("/settings/secrets", secretSettings);
