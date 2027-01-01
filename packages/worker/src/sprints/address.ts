import { projectAddress } from "../ui/frame.ts";

/** The two screens: what runs, and what comes after it. */
export type SprintPlace = "sprint" | "plan";
export const sprintAddress = (project: string, place: SprintPlace = "sprint", n?: number): string =>
  `${projectAddress(project)}/${place}${n === undefined ? "" : `?n=${n}`}`;
