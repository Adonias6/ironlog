import { test } from "node:test";
import assert from "node:assert/strict";
import {
  emptyState,
  acceptServer,
  queueChanges,
  visibleRows,
  confirmWrites,
  loadAccount,
  persistAccount,
} from "../src/sync-model.js";
import { validate } from "../src/model.js";
const row = (id, weight = 100) =>
  validate({
    id,
    date: "2026-12-29",
    session: "Push",
    exercise: "Bench",
    set: 1,
    weight_kg: weight,
    reps: 5,
  });
test("initial migration merges independent devices, preserves remote row", () => {
  let a = acceptServer(emptyState(), [], [row("phone")]);
  a = confirmWrites(a, a.pending);
  let b = acceptServer(emptyState(), a.remote, [row("pc"), row("phone", 50)]);
  assert.deepEqual(
    visibleRows(b).map((r) => [r.id, r.weight_kg]),
    [
      ["phone", 100],
      ["pc", 100],
    ],
  );
  assert.equal(b.pending.length, 1);
});
test("only changed rows queued and deletion tombstone prevents old device restore", () => {
  let s = acceptServer(emptyState(), [], [row("a"), row("b")]);
  s = confirmWrites(s, s.pending);
  s = queueChanges(s, [row("a", 110)]);
  assert.equal(s.pending.length, 2);
  assert.equal(s.pending.find((x) => x.id === "b").deleted, true);
  s = confirmWrites(s, s.pending);
  let other = acceptServer(emptyState(), s.remote, [row("b")]);
  assert.equal(other.pending.length, 0);
  assert.deepEqual(visibleRows(other), [row("a", 110)]);
});
test("acknowledging older write does not clear a newer queued edit", () => {
  let s = acceptServer(emptyState(), [], [row("a")]);
  const sent = s.pending;
  s = queueChanges(s, [row("a", 115)]);
  s = confirmWrites(s, sent);
  assert.equal(s.pending.length, 1);
  assert.equal(visibleRows(s)[0].weight_kg, 115);
});
test("durable cache and outbox isolate account IDs", () => {
  const m = new Map(),
    storage = { getItem: (k) => m.get(k), setItem: (k, v) => m.set(k, v) };
  const s = acceptServer(emptyState(), [], [row("a")]);
  persistAccount(storage, "owner", s);
  assert.deepEqual(loadAccount(storage, "owner"), s);
  assert.deepEqual(loadAccount(storage, "other"), emptyState());
});
test("newer server event survives acknowledgement of an earlier write", () => {
  let s = acceptServer(emptyState(), [], [row("a")]);
  s = confirmWrites(s, s.pending);
  s = queueChanges(s, [row("a", 110)]);
  const sent = s.pending,
    baseline = new Map(s.remote.map((r) => [r.id, r.op]));
  const newer = { ...sent[0], op: "remote-new", row: row("a", 120) };
  s = acceptServer(s, [newer]);
  s = confirmWrites(s, sent, baseline);
  assert.equal(visibleRows(s)[0].weight_kg, 120);
  assert.equal(s.pending.length, 0);
});
