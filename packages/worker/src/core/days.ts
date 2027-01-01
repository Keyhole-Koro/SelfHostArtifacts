const DAY = 864e5;

/** A time as the database keeps it, some days before `now`. */
export const daysBefore = (now: Date, days: number): string => new Date(now.getTime() - days * DAY).toISOString();

/** When something ends that begins now and lasts some days. */
export const daysFromNow = (days: number): string => new Date(Date.now() + days * DAY).toISOString();
