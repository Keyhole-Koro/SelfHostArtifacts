import {
  type Fact,
  FRONT_BLOCKS,
  FRONT_FIELDS,
  FRONT_TAKES,
  type FrontBlock,
  type FrontField,
  type FrontKind,
  type FrontStep,
  frontBlockSchemas,
  frontStepSchema,
  HEADER_FACTS,
  MAX_SHAPE_BYTES,
  REGION_BLOCKS,
  REGIONS,
  type Region,
  type Shape,
  type Where,
} from "@artifact/shared";
import type { z } from "zod";
import { blocksOf } from "./shape.ts";

type ListBlock = Extract<FrontBlock, { show: "list" }>;

/** What there is in a project, for what a shape names. */
export interface Known {
  milestones: readonly string[];
  labels: Record<FrontKind, readonly string[]>;
  hasPage(id: string): boolean;
}

/** `issues` and `pages`: a label of one of them. */
export interface KnownRow {
  what: "milestone" | "page" | FrontKind;
  name: string;
}

export function knownOf(rows: readonly KnownRow[]): Known {
  const named = (what: KnownRow["what"]) => rows.flatMap((row) => (row.what === what ? [row.name] : []));
  const pages = new Set(named("page"));
  return {
    milestones: named("milestone"),
    labels: { issues: named("issues"), pages: named("pages") },
    hasPage: (id) => pages.has(id),
  };
}

/**
 * What is wrong with a shape: sentences for the agent that wrote it, each with the place, what there is instead and what
 * was probably meant. An agent sees no screen, so this is all that it has to go by.
 */
export const check = (shape: Shape, known: Known): string[] => [
  ...blocksOf(shape).flatMap(({ region, block }) =>
    checkBlock(block, region, known).map((say) => `${region}.${block.id}: ${say}`),
  ),
  ...checkFrame(shape),
];

/**
 * What a change makes wrong. A front that was right can have become wrong by itself, when a milestone or a page goes, and
 * what was wrong with a block in one of the `earlier` shapes is no reason to refuse a change of something else, or to keep
 * the block where it is.
 */
export function checkChange(earlier: readonly Shape[], after: Shape, known: Known): string[] {
  const already = new Set(earlier.flatMap((shape) => check(shape, known).map(withoutRegion)));
  return check(after, known).filter((say) => !already.has(withoutRegion(say)));
}

const REGION_OF_IT = new RegExp(`^(${REGIONS.join("|")})\\.`);
const withoutRegion = (say: string): string => say.replace(REGION_OF_IT, "");

/** What is wrong with a shape as a whole. */
function checkFrame(shape: Shape): string[] {
  const blocks = blocksOf(shape);
  const wrong: string[] = [];
  if (!shape.frame.centre?.length) wrong.push("centre: needs a block. It is what the reader came for.");
  for (const region of REGIONS) {
    if ((shape.frame[region]?.length ?? 0) > REGION_BLOCKS[region])
      wrong.push(`${region}: holds at most ${REGION_BLOCKS[region]} blocks.`);
  }
  const inHeader = blocks.flatMap(({ region, block }) =>
    region === "header" && block.show === "facts" ? block.items : [],
  );
  if (inHeader.length > HEADER_FACTS) wrong.push(`header: shows at most ${HEADER_FACTS} facts.`);

  for (const id of twice(blocks.map(({ block }) => block.id))) wrong.push(`${id}: two blocks have this id.`);
  for (const show of twice(blocks.map(({ block }) => block.show)))
    if (["ask", "page", "steps"].includes(show)) wrong.push(`${show}: a front has one such block.`);
  const picks = blocks.flatMap(({ block }) => (block.show === "pick" ? [`${block.of}.${block.field}`] : []));
  for (const field of twice(picks)) wrong.push(`${field}: there is one place to pick it.`);

  const bytes = new TextEncoder().encode(JSON.stringify(shape)).length;
  if (bytes > MAX_SHAPE_BYTES) wrong.push(`The shape has ${bytes} bytes; ${MAX_SHAPE_BYTES} are allowed.`);
  return wrong;
}

/** What is wrong with one block. */
export function checkBlock(block: FrontBlock, region: Region, known: Known): string[] {
  if (!Object.hasOwn(FRONT_BLOCKS, block.show)) return [notOne("block", block.show, Object.keys(FRONT_BLOCKS))];
  const regions: readonly Region[] = FRONT_BLOCKS[block.show];
  const wrong = regions.includes(region) ? [] : [`${block.show} stands in ${listed(regions)}, not in ${region}.`];
  const read = frontBlockSchemas[block.show].safeParse(block);
  return read.success
    ? [...wrong, ...checkWords(block, known)]
    : [...wrong, ...read.error.issues.map((issue) => inWords(issue, block))];
}

/** What a block says about kinds, fields and values: whether there is such a thing, and whether it can be used so. */
function checkWords(block: FrontBlock, known: Known): string[] {
  switch (block.show) {
    case "list": {
      const { of, as, fields = [], where, group, sort, limit } = block;
      if (as === "tree") {
        if (of !== "pages") return ["as: only pages make a tree."];
        return [
          ...(fields.length || group || sort || limit
            ? ["as: a tree has an order of its own, without fields, group, sort and limit."]
            : []),
          ...checkWhere(of, where, known),
        ];
      }
      return [...fields.flatMap((name) => checkField(of, name, "fields")), ...checkRows(block, known)];
    }
    case "pick":
      return checkField(block.of, block.field, "field");
    case "facts":
      return block.items.flatMap((fact, i) =>
        checkFact(fact, known).map((say) => `${fact.label ? `"${fact.label}"` : `items.${i}`}: ${say}`),
      );
    case "page":
      return ["home", "newest", "stopped"].includes(block.page) || known.hasPage(block.page)
        ? []
        : [
            `page: this project has no page "${block.page}". Give its id (the end of its address), "home", "newest" or "stopped".`,
          ];
    default:
      return [];
  }
}

function checkFact({ label, text, link, of, take, where }: Fact, known: Known): string[] {
  if ([text, link, take].filter(Boolean).length !== 1)
    return ["says one thing: a text, a link, or what to take of a kind."];
  if (!take) return [...(label ? [] : ["needs a label."]), ...(of || where ? ["of and where belong to take."] : [])];
  if (!of) return [`take needs of: ${listed(Object.keys(FRONT_FIELDS))}.`];
  return [...(take === "done" && of !== "issues" ? ["only issues are done."] : []), ...checkWhere(of, where, known)];
}

/** By what a list chooses its rows, and their order. What its values are is looked at only with what is `known`. */
const checkRows = ({ of, where, group, sort }: ListBlock, known?: Known): string[] => [
  ...(group ? checkField(of, group, "group") : []),
  ...(sort ? checkField(of, sort.replace(/^-/, ""), "sort") : []),
  ...(group && sort && fieldsOf(of)[group]?.time && sort.replace(/^-/, "") !== group
    ? [`sort: months stand in the order of "${group}", so leave this out.`]
    : []),
  ...checkWhere(of, where, known),
];

function checkWhere(of: FrontKind, where: Where = {}, known?: Known): string[] {
  return Object.entries(where).flatMap(([name, wanted]) => {
    const at = `where.${name}`;
    const wrong = checkField(of, name, "where");
    if (wrong.length || !known) return wrong;
    const values = fieldsOf(of)[name]!.values ?? (name === "milestone" ? known.milestones : known.labels[of]);
    return [wanted]
      .flat()
      .flatMap((value) => (values.includes(value) ? [] : [`${at}: ${notOne("value", value, values)}`]));
  });
}

/** Whether a field serves for what a word of a block uses it for. */
const SERVES = {
  fields: () => true,
  where: ({ narrows }: FrontField) => !!narrows,
  field: ({ narrows }: FrontField) => !!narrows,
  group: ({ narrows, time }: FrontField) => narrows === "one" || !!time,
  sort: ({ sorts }: FrontField) => !!sorts,
};

/** Whether a kind has a field that serves for this use. */
function checkField(of: FrontKind, name: string, use: keyof typeof SERVES): string[] {
  const names = Object.keys(fieldsOf(of)).filter((it) => SERVES[use](fieldsOf(of)[it]!));
  return names.includes(name) ? [] : [`${use}: ${notOne("field", name, names)}`];
}

const fieldsOf = (of: FrontKind): Record<string, FrontField> => FRONT_FIELDS[of];

// --- What was stored ---

/**
 * Whether this version of the site knows what a stored block is about. A newer one may have written it, and leaving out
 * what is unknown would say something untrue: all rows instead of some, or a wrong number. Only a column can be missing.
 */
export function isKnown(block: FrontBlock): boolean {
  if (!isOfKnownForm(block)) return false;
  switch (block.show) {
    case "list":
      return isKind(block.of) && !checkRows(block).length;
    case "pick":
      return isKind(block.of) && !checkField(block.of, block.field, "field").length;
    case "facts":
      return !!block.items?.every(isKnownFact);
    default:
      return Object.hasOwn(FRONT_BLOCKS, block.show);
  }
}

function isKnownFact(fact: Fact): boolean {
  const { text, link, of, take, where } = fact;
  if (!isOfKnownForm(fact)) return false;
  if (link) return URL.canParse(link) && new URL(link).protocol === "https:";
  if (take) return FRONT_TAKES.includes(take) && isKind(of) && !checkWhere(of, where).length;
  return !!text;
}

const isKind = (of: string | undefined): of is FrontKind => !!of && Object.hasOwn(FRONT_FIELDS, of);

/**
 * Whether the words of a block or a fact have the form that they have here, such as a text where a newer version has a
 * list. The schemas would say so too, but can take 10 ms for a screen, which is all the time that a request has.
 */
const isOfKnownForm = (says: object): boolean =>
  Object.entries(says).every(([word, value]) => {
    if (word === "limit") return typeof value === "number";
    if (word === "fields" || word === "items") return Array.isArray(value);
    if (word === "where") return value && Object.values(value).flat().every(isValue);
    return !TEXTS.includes(word) || typeof value === "string";
  });

const TEXTS = ["title", "group", "sort", "page", "label", "text", "link"];
const isValue = (value: unknown): boolean => typeof value === "string" || typeof value === "boolean";

/** Whether this version of the site can take a stored step. */
export const isKnownStep = (step: FrontStep): boolean => frontStepSchema.safeParse(step).success;

// --- Words ---

/** What the schema of a block found. */
function inWords(issue: z.core.$ZodIssue, block: FrontBlock): string {
  const at = issue.path.length ? `${issue.path.join(".")}: ` : "";
  if (issue.code === "unrecognized_keys") {
    const { facts, [block.show]: own } = frontBlockSchemas;
    const { shape } = issue.path[0] === "items" ? facts.shape.items.element : own;
    return at + issue.keys.map((key) => notOne("word", key, Object.keys(shape))).join(" ");
  }
  const given = issue.path.reduce<unknown>((value, step) => (value as Record<PropertyKey, unknown>)?.[step], block);
  if (given === undefined) return `${at}is missing.`;
  if (issue.code === "invalid_value") return at + notOne("value", given, issue.values.map(String));
  return `${at}${issue.message}.`;
}

/** `There is no field "status". Did you mean "state"? There are state, priority and label.` */
export function notOne(what: string, word: unknown, words: readonly unknown[], place = ""): string {
  const near = nearest(String(word), words);
  return [
    `There is no ${what} ${JSON.stringify(word)}${place}.`,
    near === undefined ? [] : `Did you mean ${JSON.stringify(near)}?`,
    whatThereIs(words),
  ]
    .flat()
    .join(" ");
}

function whatThereIs(words: readonly unknown[]): string {
  if (!words.length) return "There are none yet.";
  if (words.length === 1) return `There is only ${words[0]}.`;
  return `There are ${listed(words.length > 12 ? [...words.slice(0, 12), `${words.length - 12} more`] : words)}.`;
}

/** The one that begins most like a word: with at least three of its letters. */
function nearest(word: string, words: readonly unknown[]): unknown {
  const alike = (other: string) => {
    let n = 0;
    while (n < word.length && word[n]!.toLowerCase() === other[n]?.toLowerCase()) n++;
    return n;
  };
  const [best] = words
    .map((other) => ({ other, letters: alike(String(other)) }))
    .sort((one, other) => other.letters - one.letters);
  return best && best.letters >= 3 ? best.other : undefined;
}

export const listed = (words: readonly unknown[]): string =>
  words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : String(words[0]);

const twice = <T>(values: T[]): Set<T> => new Set(values.filter((value, i) => values.indexOf(value) !== i));
