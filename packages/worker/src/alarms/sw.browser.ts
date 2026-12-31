/**
 * The service worker, as /sw.js: what runs in the browser while no page of ours is open. It shows what the site sends
 * (push.ts), and a tap opens what that is about. It answers no requests: every page comes from the site, as before.
 */
import type { Notice } from "./push.ts";

/** What it uses of its own world, which the types of the DOM do not have. */
interface Waits extends Event {
  waitUntil(what: Promise<unknown>): void;
}
interface Told extends Waits {
  data: { json(): Notice } | null;
}
interface Tapped extends Waits {
  notification: Notification;
}
interface OpenWindow {
  url: string;
  focused: boolean;
  focus(): Promise<unknown>;
  navigate(url: string): Promise<unknown>;
}
interface Worker {
  location: Location;
  registration: ServiceWorkerRegistration;
  skipWaiting(): Promise<void>;
  clients: {
    claim(): Promise<void>;
    matchAll(of: { type: "window"; includeUncontrolled: true }): Promise<OpenWindow[]>;
    openWindow(url: string): Promise<unknown>;
  };
  addEventListener(name: "install" | "activate", does: (event: Waits) => void): void;
  addEventListener(name: "push", does: (event: Told) => void): void;
  addEventListener(name: "notificationclick", does: (event: Tapped) => void): void;
}
const worker = self as unknown as Worker;

worker.addEventListener("install", (event) => event.waitUntil(worker.skipWaiting()));
worker.addEventListener("activate", (event) => event.waitUntil(worker.clients.claim()));

worker.addEventListener("push", (event) => {
  // Safari takes the right away from whoever is told something and shows nothing.
  const { title, body, url, tag } = event.data?.json() ?? { title: "CoDesk", body: "", url: "/", tag: "codesk" };
  // `renotify` is not in the types: the next one of the same tag rings too.
  const how = { body, tag, renotify: true, icon: "/icon-192.png", data: { url } };
  event.waitUntil(worker.registration.showNotification(title, how));
});

worker.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { url } = event.notification.data as Pick<Notice, "url">;
  event.waitUntil(show(new URL(url, worker.location.origin).href));
});

/** In a window that is open, or else in a new one. */
async function show(url: string): Promise<void> {
  const windows = await worker.clients.matchAll({ type: "window", includeUncontrolled: true });
  const ours = windows.find((one) => one.url === url) ?? windows.find(({ focused }) => focused) ?? windows[0];
  try {
    if (!ours) throw new Error("no window");
    await ours.focus();
    if (ours.url !== url) await ours.navigate(url);
  } catch {
    await worker.clients.openWindow(url);
  }
}
