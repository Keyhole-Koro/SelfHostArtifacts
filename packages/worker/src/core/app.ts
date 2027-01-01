import type { Config, Env } from "./env.ts";
import type { Work } from "./work.ts";

export type Role = "root" | "viewer";
export type SessionKind = "full" | "device";

/** An issue that cannot wait (alarms/alarms.ts). */
export interface Alarm {
  key: string;
  title: string;
  /** 1: for the owner, to answer something or to receive what was made. 0: others go on with it by themselves. */
  waits: number;
}

export interface Viewer {
  userId: string;
  name: string;
  role: Role;
  sessionId: string;
  /** Device-link sessions can view pages but cannot change account or owner settings. */
  sessionKind: SessionKind;
  csrf: string;
  /** Stands in addresses to which a form of this session leads (`addressAfter`). Unlike `csrf` it is no secret. */
  tag: string;
  /** Notifications not read yet. */
  unread: number;
  /** For the owner: how many issues wait for a decision. */
  deciding: number;
  /** For the owner: what cannot wait, and first of it what waits for them. */
  alarms: readonly Alarm[];
}

export interface Device {
  id: string;
  name: string;
  /** The user who approved this device; `codesk open` creates a view-only session as them. */
  userId: string | null;
}

export interface AppEnv {
  Bindings: Env;
  Variables: {
    config: Config;
    viewer: Viewer;
    device: Device;
    work: Work;
    /** CSP nonce for inline scripts on our own pages. */
    nonce: string;
    /** Other origins of the site that a script of this page asks whether they are there. */
    reaches?: readonly string[];
    /** Set where a script of our pages asks, which a refusal answers with JSON (core/refusal.ts). */
    forScript?: boolean;
  };
}
