import type { Child } from "hono/jsx";

/** Drawn in lines on a square of 24, in the colour of the text beside it, which says the same to a screen reader. */
export function Icon(props: { size: number; line?: number; children: Child }) {
  return (
    <svg
      width={props.size}
      height={props.size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width={props.line ?? 2}
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      {props.children}
    </svg>
  );
}
