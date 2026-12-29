import { test } from "node:test";
import assert from "node:assert/strict";
import {
  validate,
  normalizeRows,
  mergeRows,
  e1rm,
  volume,
  summarize,
  liftSeries,
  weeklyVolume,
  filterPeriod,
  groupKey,
  readStore,
  writeStore,
} from "../src/model.js";
import { buildWorkbook } from "../src/xlsx.js";
const a = validate({
    id: "s1",
    date: "2026-12-28",
    session: "Push",
    exercise: "Bench Press",
    set: 1,
    weight_kg: 100,
    reps: 5,
    rpe: 8,
    notes: "Test",
  }),
  b = validate({ ...a, id: "s2", set: 2, weight_kg: 105, reps: 3 }),
  c = validate({ ...a, id: "s3", date: "2026-12-29", weight_kg: 110, reps: 1 });
test("metrics and grouping", () => {
  assert.equal(volume(a), 500);
  assert.equal(e1rm(c), 110);
  assert.equal(groupKey(a), groupKey(b));
  assert.deepEqual(summarize([a, b, c]), {
    sessions: 2,
    sets: 3,
    reps: 9,
    volume: 925,
  });
  assert.equal(liftSeries([a, b, c], "bench press", "max")[0].value, 105);
  assert.equal(weeklyVolume([a, b, c])[0].value, 925);
  assert.equal(filterPeriod([a, b, c], 1, new Date(2026, 11, 29)).length, 1);
});
test("validates input and merges by stable ID", () => {
  assert.throws(() => validate({ ...a, date: "2026-02-30" }));
  assert.throws(() => validate({ ...a, reps: 0 }));
  assert.throws(() => validate({ ...a, weight_kg: "" }));
  assert.equal(normalizeRows([a, a]).length, 1);
  assert.deepEqual(
    mergeRows([a], [{ ...a, reps: 8 }, b]).map((r) => r.reps),
    [8, 3],
  );
});
test("versioned storage", () => {
  const map = new Map(),
    storage = { getItem: (k) => map.get(k), setItem: (k, v) => map.set(k, v) };
  assert.deepEqual(readStore(storage), []);
  writeStore(storage, [a, b]);
  assert.deepEqual(readStore(storage), [a, b]);
});
test("XLSX archive export", () => {
  const bytes = buildWorkbook([a]);
  assert.equal(new DataView(bytes.buffer).getUint32(0, true), 0x04034b50);
  assert.ok(bytes.length > 1000);
});

test("whole-workout deletion removes all matching exercises, preserves other dates and session names", async () => {
  const {removeWorkout,sessionKey}=await import("../src/model.js");
  const otherExercise={...a,id:"other",exercise:"Cable Fly",session:" push "};
  const otherDate={...a,id:"next",date:"2026-12-29"};
  const otherSession={...a,id:"leg",session:"Leg day"};
  assert.deepEqual(removeWorkout([a,b,otherExercise,otherDate,otherSession],sessionKey(a)),[otherDate,otherSession]);
});
