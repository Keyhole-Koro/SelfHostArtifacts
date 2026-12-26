/**
 * "@" in a comment offers the names of the people who can see the page. Whoever is named in what is sent is told of it
 * (pages/comments.ts), so with the form goes who is meant.
 */
import { isConverting, make, on } from "../../ui/dom.browser.ts";

interface Person {
  id: string;
  name: string;
}
const MOST = 6;
/** The names that fit what is written behind the "@" are in a list under the field. */
interface Offer {
  field: HTMLTextAreaElement;
  list: HTMLUListElement;
  /** Where the "@" is. */
  at: number;
  people: Person[];
  chosen: number;
}
let offer: Offer | undefined;
/** Of two people with one name, the one that was chosen. */
const meant = new Map<string, string>();

const FIELDS = "[data-names] textarea";
const peopleFor = (field: Element): Person[] => {
  const names = field.closest<HTMLElement>("[data-names]")?.dataset["names"] ?? "[]";
  return (JSON.parse(names) as [id: string, name: string][]).map(([id, name]) => ({ id, name }));
};

function close(): void {
  offer?.list.remove();
  offer?.field.removeAttribute("aria-activedescendant");
  offer?.field.removeAttribute("aria-controls");
  offer = undefined;
}

on("input", FIELDS, (field: HTMLTextAreaElement) => {
  close();
  const before = field.value.slice(0, field.selectionStart);
  // Not in an address of mail. A Japanese keyboard can write it as wide as its other signs.
  const [, , written] = /(^|[^\w.+-])[@＠]([^@＠\n]{0,30})$/.exec(before) ?? [];
  if (written === undefined) return;
  const people = peopleFor(field)
    .filter(({ name }) => name.toLowerCase().includes(written.toLowerCase()))
    .slice(0, MOST);
  if (!people.length) return;
  const list = make("ul", { className: "names", id: "names", role: "listbox" });
  offer = { field, list, at: before.length - written.length - 1, people, chosen: 0 };
  // In a card at a passage the field is at the lower edge: the names stand above it, as a part of the card.
  const foot = field.closest(".remark > footer");
  if (foot) foot.prepend(list);
  else field.after(list);
  field.setAttribute("aria-controls", list.id);
  draw(offer);
  list.scrollIntoView({ block: "nearest" });
});

function draw({ field, list, people, chosen }: Offer): void {
  list.replaceChildren(
    ...people.map((person, i) => {
      const item = make("li", { id: `name-${i}`, role: "option", ariaSelected: String(i === chosen) }, person.name);
      // The field keeps the focus.
      item.addEventListener("pointerdown", (event) => event.preventDefault());
      item.addEventListener("click", () => choose(person));
      return item;
    }),
  );
  field.setAttribute("aria-activedescendant", `name-${chosen}`);
  // Of many names a few are in sight at once.
  list.children[chosen]?.scrollIntoView({ block: "nearest" });
}

function choose({ id, name }: Person): void {
  if (!offer) return;
  const { field, at } = offer;
  meant.set(name, id);
  field.setRangeText(`@${name} `, at, field.selectionStart, "end");
  field.focus();
  field.dispatchEvent(new Event("input", { bubbles: true }));
  close();
}

// Before anybody else hears the key: Enter sends nothing now, and Escape closes nothing but the names.
document.addEventListener(
  "keydown",
  (event) => {
    if (!offer || event.target !== offer.field || isConverting(event)) return;
    const { people, chosen } = offer;
    const by = { ArrowDown: 1, ArrowUp: people.length - 1 }[event.key];
    if (by) {
      offer.chosen = (chosen + by) % people.length;
      draw(offer);
    } else if (event.key === "Enter" || event.key === "Tab") choose(people[chosen]!);
    else if (event.key === "Escape") close();
    else return;
    event.preventDefault();
    event.stopPropagation();
  },
  true,
);
on("focusout", FIELDS, close);

/** Those whose names are in the text. A name may begin with another one: the longer one counts there. */
function namedIn(text: string, people: Person[]): string[] {
  const ids = new Set<string>();
  let rest = text;
  for (const { id, name } of people.toSorted((a, b) => b.name.length - a.name.length)) {
    if (!rest.includes(`@${name}`)) continue;
    rest = rest.replaceAll(`@${name}`, " ");
    ids.add(meant.get(name) ?? id);
  }
  return [...ids];
}
document.addEventListener(
  "submit",
  ({ target }) => {
    const field = (target as HTMLFormElement).querySelector<HTMLTextAreaElement>(FIELDS);
    const ids = field?.form?.elements.namedItem("mentions");
    if (field && ids instanceof HTMLInputElement) ids.value = namedIn(field.value, peopleFor(field)).join(",");
  },
  true,
);
