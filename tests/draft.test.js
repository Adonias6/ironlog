import { test } from "node:test";
import assert from "node:assert/strict";
import {
  newDraft,
  newSet,
  newExercise,
  readDraft,
  writeDraft,
  draftRows,
  countReady,
  DRAFT_KEY,
} from "../src/draft.js";
import { mergeRows, validate } from "../src/model.js";
const example = () => ({
  version: 1,
  date: "2026-12-29",
  session: "Push",
  exercises: [
    newExercise({
      name: "Incline Bench Press",
      sets: [
        newSet({ weight_kg: "60", reps: "8" }),
        newSet({ weight_kg: "70", reps: "5" }),
      ],
    }),
    newExercise({
      name: "Cable Raise",
      sets: [newSet({ weight_kg: "6.25", reps: "12" })],
    }),
  ],
});
test("multiple exercise sections number sets separately", () => {
  const d = example();
  const r = draftRows(d, []);
  assert.deepEqual(
    r.map((x) => [x.exercise, x.set, x.weight_kg, x.reps]),
    [
      ["Incline Bench Press", 1, 60, 8],
      ["Incline Bench Press", 2, 70, 5],
      ["Cable Raise", 1, 6.25, 12],
    ],
  );
  assert.equal(countReady(d), 3);
});
test("draft saved and restored with stable set IDs and partial input", () => {
  const m = new Map(),
    storage = { getItem: (k) => m.get(k), setItem: (k, v) => m.set(k, v) };
  const d = example();
  d.exercises[1].sets.push(newSet({ weight_kg: "7.5" }));
  writeDraft(storage, d);
  assert.equal(m.has(DRAFT_KEY), true);
  assert.deepEqual(readDraft(storage), d);
  assert.throws(() => draftRows(d, []), /Cable Raise, set 2/);
});
test("interrupted finish can safely retry without duplicating sets", () => {
  const d = example(),
    first = draftRows(d, []),
    second = draftRows(d, first);
  assert.deepEqual(mergeRows(first, second), first);
  d.exercises[0].sets.push(newSet({ weight_kg: "72.5", reps: "5" }));
  const added = draftRows(d, first);
  assert.equal(added[2].set, 3);
  assert.equal(mergeRows(first, added).length, 4);
});
test("existing v1 history and blank set placeholders are preserved", () => {
  const d = example();
  d.exercises[0].sets.push(newSet());
  const old = validate({
    id: "older",
    date: d.date,
    session: d.session,
    exercise: d.exercises[0].name,
    set: 4,
    weight_kg: 50,
    reps: 5,
  });
  const newRows = draftRows(d, [old]);
  assert.equal(newRows[0].set, 5);
  assert.equal(newRows.length, 3);
  assert.equal(mergeRows([old], newRows).length, 4);
  assert.throws(() => draftRows(newDraft(), []), /at least one/);
});
