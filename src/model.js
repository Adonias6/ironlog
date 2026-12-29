export const STORAGE_KEY = "ironlog.v1";
export const SCHEMA_VERSION = 1;
export const FIELDS = [
  "id",
  "date",
  "session",
  "exercise",
  "set",
  "weight_kg",
  "reps",
  "rpe",
  "notes",
];
export const defaults = [
  "Bench Press",
  "Incline Bench Press",
  "Squat",
  "Deadlift",
  "Overhead Press",
  "Barbell Row",
  "Lat Pulldown",
  "Pull-up",
  "Leg Press",
  "Romanian Deadlift",
  "Dumbbell Bench Press",
  "Cable Row",
  "Biceps Curl",
  "Triceps Pushdown",
  "Lateral Raise",
  "Leg Curl",
  "Leg Extension",
  "Calf Raise",
];
export const uid = () =>
  globalThis.crypto?.randomUUID?.() ||
  `${Date.now()}-${Math.random().toString(36).slice(2)}`;
export const dayISO = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const exerciseKey = (s) => s.trim().replace(/\s+/g, " ").toLowerCase();
const clean = (s, max) =>
  String(s ?? "")
    .trim()
    .slice(0, max);
export function validate(row) {
  const date = clean(row.date, 10),
    exercise = clean(row.exercise, 100).replace(/\s+/g, " "),
    weight = Number(row.weight_kg),
    reps = Number(row.reps),
    set = Number(row.set),
    rpe =
      row.rpe === "" || row.rpe === null || row.rpe === undefined
        ? null
        : Number(row.rpe);
  const d = new Date(`${date}T00:00:00`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    Number.isNaN(+d) ||
    dayISO(d) !== date ||
    !exercise ||
    !Number.isInteger(set) ||
    set < 1 ||
    set > 10000 ||
    row.weight_kg === "" ||
    row.weight_kg == null ||
    !Number.isFinite(weight) ||
    weight < 0 ||
    weight > 10000 ||
    !Number.isInteger(reps) ||
    reps < 1 ||
    reps > 1000 ||
    (rpe !== null && (!Number.isFinite(rpe) || rpe < 1 || rpe > 10))
  )
    throw new Error("Invalid date, exercise, set, weight, reps or RPE.");
  return {
    id: clean(row.id, 150) || uid(),
    date,
    session: clean(row.session, 80) || "Workout",
    exercise,
    set,
    weight_kg: weight,
    reps,
    rpe,
    notes: clean(row.notes, 500),
  };
}
export function normalizeRows(rows) {
  if (!Array.isArray(rows)) throw new Error("No set list found.");
  const result = new Map();
  rows.forEach((r, i) => {
    try {
      const row = validate(r);
      result.set(row.id, row);
    } catch (e) {
      throw new Error(`Row ${i + 2}: ${e.message}`);
    }
  });
  return [...result.values()];
}
export function readStore(storage) {
  const raw = storage.getItem(STORAGE_KEY);
  if (!raw) return [];
  const p = JSON.parse(raw);
  if (p.version !== SCHEMA_VERSION)
    throw new Error("Unrecognized storage version.");
  return normalizeRows(p.rows);
}
export function writeStore(storage, rows) {
  storage.setItem(
    STORAGE_KEY,
    JSON.stringify({ version: SCHEMA_VERSION, rows }),
  );
}
export function mergeRows(current, incoming) {
  const m = new Map(current.map((r) => [r.id, r]));
  for (const r of normalizeRows(incoming)) m.set(r.id, r);
  return [...m.values()];
}
export const volume = (r) => r.weight_kg * r.reps;
export const e1rm = (r) =>
  r.reps === 1 ? r.weight_kg : r.weight_kg * (1 + r.reps / 30);
export const groupKey = (r) =>
  `${r.date}|${r.session.trim().toLowerCase()}|${exerciseKey(r.exercise)}`;
export const sessionKey = (r) => `${r.date}|${r.session.trim().toLowerCase()}`;
// Remove all sets in one date + session-name group, regardless of history search.
export function removeWorkout(rows, key) {
  return rows.filter(r => sessionKey(r) !== key);
}
export function filterPeriod(rows, days, today = new Date()) {
  if (days === "all") return rows;
  const start = new Date(today);
  start.setDate(start.getDate() - Number(days) + 1);
  const min = dayISO(start),
    max = dayISO(today);
  return rows.filter((r) => r.date >= min && r.date <= max);
}
export function summarize(rows) {
  return {
    sessions: new Set(rows.map(sessionKey)).size,
    sets: rows.length,
    reps: rows.reduce((n, r) => n + r.reps, 0),
    volume: rows.reduce((n, r) => n + volume(r), 0),
  };
}
export function liftSeries(rows, exercise, metric) {
  const map = new Map();
  for (const r of rows.filter(
    (r) => exerciseKey(r.exercise) === exerciseKey(exercise),
  )) {
    const value =
      metric === "volume"
        ? volume(r)
        : metric === "max"
          ? r.weight_kg
          : e1rm(r);
    map.set(
      r.date,
      metric === "volume"
        ? (map.get(r.date) || 0) + value
        : Math.max(map.get(r.date) || 0, value),
    );
  }
  return [...map.entries()].sort().map(([date, value]) => ({ date, value }));
}
export function weekStart(date) {
  const d = new Date(`${date}T00:00:00`);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return dayISO(d);
}
export function weeklyVolume(rows) {
  const map = new Map();
  for (const r of rows) {
    const key = weekStart(r.date);
    map.set(key, (map.get(key) || 0) + volume(r));
  }
  return [...map.entries()]
    .sort()
    .slice(-12)
    .map(([date, value]) => ({ date, value }));
}
export function recordList(rows) {
  const map = new Map();
  for (const r of rows) {
    const k = exerciseKey(r.exercise),
      old = map.get(k);
    if (!old || e1rm(r) > e1rm(old)) map.set(k, r);
  }
  return [...map.values()].sort((a, b) => a.exercise.localeCompare(b.exercise));
}
export const sortRows = (rows) =>
  [...rows].sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      a.session.localeCompare(b.session) ||
      a.exercise.localeCompare(b.exercise) ||
      a.set - b.set,
  );
