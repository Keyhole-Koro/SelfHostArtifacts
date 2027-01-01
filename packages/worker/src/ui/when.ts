import type { Lang } from "./lang.ts";

/** The time now, where the reader is. */
export interface Clock {
  now: number;
  /** How many minutes the reader's clocks are ahead of UTC: 540 in Tokyo. */
  ahead: number;
  lang: Lang;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG_MONTHS = "January February March April May June July August September October November December".split(" ");
const WEEKDAYS = "Sunday Monday Tuesday Wednesday Thursday Friday Saturday".split(" ");
const two = (n: number) => String(n).padStart(2, "0");

/**
 * A time as a list says it: 15:20 today, then "yesterday", then the day, with the year if it is another one. The server and
 * the browser both write times with this, because Intl takes 40 ms to start and a request has 10.
 */
export function shortTime(iso: string, { now, ahead, lang }: Clock): string {
  const at = new Date(Date.parse(iso) + ahead * 6e4);
  if (Number.isNaN(at.getTime())) return iso;
  const today = new Date(now + ahead * 6e4);
  const days = Math.floor(today.getTime() / 864e5) - Math.floor(at.getTime() / 864e5);
  if (days === 0) return clockTime(at);
  if (days === 1) return lang === "ja" ? "昨日" : "yesterday";
  return dayOf(at, lang, at.getUTCFullYear() !== today.getUTCFullYear());
}

/** The same in a sentence that is kept, where "yesterday" would be wrong tomorrow: 15:20 of the same day, or else the day. */
export function keptTime(iso: string, clock: Clock): string {
  const day = dateNow({ ...clock, now: Date.parse(iso) });
  return day === dateNow(clock) ? timeOfDay(iso, clock) : shortDay(day, clock);
}

/** The time of day alone, for what stands under the name of its day. */
export function timeOfDay(iso: string, { ahead }: Pick<Clock, "ahead">): string {
  const at = new Date(Date.parse(iso) + ahead * 6e4);
  return Number.isNaN(at.getTime()) ? iso : clockTime(at);
}

/** The name of a day over what happened on it: "Today", "Yesterday", then "Tuesday, December 22". */
export function dayName(iso: string, clock: Clock): string {
  const { now, ahead, lang } = clock;
  const at = new Date(Date.parse(iso) + ahead * 6e4);
  const days = Math.floor((now + ahead * 6e4) / 864e5) - Math.floor(at.getTime() / 864e5);
  if (days === 0) return lang === "ja" ? "今日" : "Today";
  if (days === 1) return lang === "ja" ? "昨日" : "Yesterday";
  const [day, weekday] = today({ ...clock, now: Date.parse(iso) });
  const year = at.getUTCFullYear();
  const isThis = year === new Date(now + ahead * 6e4).getUTCFullYear();
  if (lang === "ja") return `${isThis ? "" : `${year}年`}${day}（${weekday[0]}）`;
  return isThis ? `${weekday}, ${day}` : `${day}, ${year}`;
}

/** The month of a time, over what came in it: "December", with the year if it is another one. */
export function monthName(iso: string, { now, ahead, lang }: Clock): string {
  const at = new Date(Date.parse(iso) + ahead * 6e4);
  const [year, month] = [at.getUTCFullYear(), at.getUTCMonth()];
  const isThis = year === new Date(now + ahead * 6e4).getUTCFullYear();
  if (lang === "ja") return `${isThis ? "" : `${year}年`}${month + 1}月`;
  return `${LONG_MONTHS[month]}${isThis ? "" : ` ${year}`}`;
}

/** A time with everything, for whoever points at the short one. */
export function fullTime(iso: string, { ahead, lang }: Clock): string {
  const at = new Date(Date.parse(iso) + ahead * 6e4);
  return Number.isNaN(at.getTime()) ? iso : `${dayOf(at, lang, true)} ${clockTime(at)}`;
}

/** The day where the reader is: "2027-01-31". */
export const dateNow = ({ now, ahead }: Clock): string => new Date(now + ahead * 6e4).toISOString().slice(0, 10);

/** A day that belongs to no clock, as when a milestone is due: "2027-01-31". */
export const shortDay = (day: string, { now, ahead, lang }: Clock): string =>
  dayOf(new Date(`${day}T00:00:00Z`), lang, Number(day.slice(0, 4)) !== new Date(now + ahead * 6e4).getUTCFullYear());

/** Today as a heading says it: "December 25", and "Friday". */
export function today({ now, ahead, lang }: Clock): [day: string, weekday: string] {
  const at = new Date(now + ahead * 6e4);
  const [month, day, weekday] = [at.getUTCMonth(), at.getUTCDate(), at.getUTCDay()];
  if (lang === "ja") return [`${month + 1}月${day}日`, `${"日月火水木金土"[weekday]}曜日`];
  return [`${LONG_MONTHS[month]} ${day}`, WEEKDAYS[weekday]!];
}

/** When it is `hour` o'clock the next time, where the reader is. */
export function nextHour(hour: number, { now, ahead }: Pick<Clock, "now" | "ahead">): number {
  const day = 864e5;
  const today = Math.floor((now + ahead * 6e4) / day) * day - ahead * 6e4 + hour * 36e5;
  return today > now ? today : today + day;
}

const clockTime = (at: Date) => `${at.getUTCHours()}:${two(at.getUTCMinutes())}`;

function dayOf(at: Date, lang: Lang, withYear: boolean): string {
  const [year, month, day] = [at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()];
  if (lang === "ja") return `${withYear ? `${year}/` : ""}${month + 1}/${day}`;
  return `${MONTHS[month]} ${day}${withYear ? `, ${year}` : ""}`;
}
