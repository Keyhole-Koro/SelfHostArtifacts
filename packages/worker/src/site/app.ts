import { Hono } from "hono";
import worker from "../alarms/sw.browser.ts?script";
import type { AppEnv } from "../core/app.ts";
import icon180 from "./pictures/icon-180.png?picture";
import icon192 from "./pictures/icon-192.png?picture";
import icon512 from "./pictures/icon-512.png?picture";

/**
 * What makes the site an app on the home screen of a phone: its name, its picture, and the script that runs there while no
 * page of ours is open. An iPhone lets a site ring only from there. Whoever puts it there is not asked who they are, so
 * none of these says anything of whose site it is.
 */
export const homeScreenApp = new Hono<AppEnv>();

const HOUR = "public, max-age=3600";
const ICONS = { 180: icon180, 192: icon192, 512: icon512 };
const iconAddress = (size: keyof typeof ICONS) => `/icon-${size}.png`;
const inManifest = (size: 192 | 512) => ({ src: iconAddress(size), sizes: `${size}x${size}`, type: "image/png" });

const MANIFEST = {
  name: "CoDesk",
  short_name: "CoDesk",
  id: "/",
  start_url: "/",
  scope: "/",
  display: "standalone",
  // The ground of our screens (ui/style/tokens.css), for the moment before the first one is there.
  background_color: "#f1f0ec",
  theme_color: "#f1f0ec",
  icons: [inManifest(192), inManifest(512), { ...inManifest(512), purpose: "maskable" }],
};

homeScreenApp.get("/manifest.webmanifest", (c) =>
  c.json(MANIFEST, 200, { "content-type": "application/manifest+json", "cache-control": HOUR }),
);

for (const [size, bytes] of Object.entries(ICONS))
  homeScreenApp.get(`/icon-${size}.png`, (c) =>
    c.body(bytes, 200, { "content-type": "image/png", "cache-control": HOUR }),
  );

// A browser asks for it again by itself, and has to get the one that the site has now.
homeScreenApp.get("/sw.js", (c) =>
  c.body(worker, 200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-cache" }),
);
