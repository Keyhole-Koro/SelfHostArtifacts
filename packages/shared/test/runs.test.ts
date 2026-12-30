import { expect, it } from "@rolltop/testing";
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
  expect([ALERT, "{id} {title}"].map(isRunName)).toEqual([true, true]);
  for (const bad of ["", "alert", "{title}", "{id}{title}", "{title} {id}", "{id} {id} {title}", "{what} {id} {title}"])
    expect(isRunName(bad), bad).toBe(false);
});
