/** How the script sends something to the site, and what the person hears when that does not work. */
import { toast } from "./toast.browser.ts";

const UNREACHABLE = "The site cannot be reached. What you wrote is still here.";

export interface Answer {
  ok: boolean;
  status: number;
  /** Where a change has led to. */
  url: URL;
  text: string;
}

/** Undefined, and the person knows why, when the site cannot be reached or does not know them any more. */
export async function reach(url: string, what: RequestInit, unreachable = UNREACHABLE): Promise<Answer | undefined> {
  let answer: Answer;
  try {
    const res = await fetch(url, { method: "POST", ...what });
    answer = { ok: res.ok, status: res.status, url: new URL(res.url), text: await res.text() };
  } catch {
    toast(unreachable);
    return undefined;
  }
  if (!answer.url.pathname.startsWith("/auth/")) return answer;
  const back = encodeURIComponent(location.pathname + location.search);
  toast("You are signed out. What you wrote is kept on this device. Sign in again →", `/auth/login?next=${back}`);
  return undefined;
}
