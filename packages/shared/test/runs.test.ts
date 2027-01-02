import { expect, it } from "@codesk/testing";
import { isRunName, runNamed } from "../src/index.ts";

const ALERT = "alert-check {env} {id} | {title}";

it("reads the name of a run, when it has the form that was agreed on", () => {
  expect(runNamed(ALERT, "alert-check stg 1a-2b | Too slow | again")).toEqual({
    env: "stg",
    id: "1a-2b",
    title: "Too slow | again",
  });
  for (const other of [
    "alert-check stg 1a-2b",
    "alert-check stg 1a-2b drill=rollback",
    "alert-check stg 1a-2b drill=rollback | Too slow",
    "alert-check s`t`g 1a-2b | Too slow",
    "xalert-check stg 1a-2b | Too slow",
    "alert-check stg 1a-2b | ",
  ])
    expect(runNamed(ALERT, other), other).toBeUndefined();
  // What stands between the parts is no pattern itself.
  expect(runNamed("a.b (x) {id}: {title}", "a.b (x) 1: t")).toEqual({ env: undefined, id: "1", title: "t" });
  expect(runNamed("a.b (x) {id}: {title}", "aXb (x) 1: t")).toBeUndefined();
});

it("knows a form that can be read", () => {
  for (const good of [ALERT, "{id} {title}"]) expect(isRunName(good), good).toBe(true);
  for (const bad of ["", "alert", "{title}", "{id}{title}", "{title} {id}", "{id} {id} {title}", "{what} {id} {title}"])
    expect(isRunName(bad), bad).toBe(false);
});

it("reads how far it is, and which pull request that is about", () => {
  const STEP = "alert-step {is} {id} {pull} | {title}";
  expect(runNamed(STEP, "alert-step turn 1a 12 | Ready")).toMatchObject({
    is: "turn",
    id: "1a",
    pull: 12,
    title: "Ready",
  });
  const without = runNamed(STEP, "alert-step on 1a - | It is mended")!;
  expect([without.is, without.pull]).toEqual(["on", undefined]);
  for (const other of ["alert-step done 1a 12 | Ready", "alert-step on 1a 012 | Ready", "alert-step on 1a x | Ready"])
    expect(runNamed(STEP, other), other).toBeUndefined();
  for (const good of [STEP, "{is} {id} {title}"]) {
    expect(isRunName(good, { steps: true }), good).toBe(true);
    // No other run is called so.
    expect(isRunName(good), good).toBe(false);
  }
  expect(isRunName(ALERT, { steps: true })).toBe(false);
});
