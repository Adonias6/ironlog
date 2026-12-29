import { dayISO, groupKey, uid, validate } from "./model.js";

export const DRAFT_KEY = "ironlog.draft.v1";
export const newSet = (data = {}) => ({
  id: uid(),
  weight_kg: "",
  reps: "",
  rpe: "",
  ...data,
});
export const newExercise = (data = {}) => ({
  id: uid(),
  name: "",
  notes: "",
  showDetails: false,
  sets: [newSet()],
  ...data,
});
export const newDraft = (date = dayISO(), session = "") => ({
  version: 1,
  date,
  session,
  exercises: [newExercise()],
});
const text = (value, max) => String(value ?? "").slice(0, max);

export function readDraft(storage) {
  const raw = storage.getItem(DRAFT_KEY);
  if (!raw) return newDraft();
  const data = JSON.parse(raw);
  if (data.version !== 1 || !Array.isArray(data.exercises))
    throw new Error("Unrecognized saved draft.");
  return {
    version: 1,
    ...(data.fromTemplate === true ? {fromTemplate:true} : {}),
    date: text(data.date, 10),
    session: text(data.session, 80),
    exercises: data.exercises.map((ex) =>
      newExercise({
        id: text(ex.id, 150) || uid(),
        name: text(ex.name, 100),
        notes: text(ex.notes, 500),
        showDetails: Boolean(ex.showDetails),
        sets: (Array.isArray(ex.sets) && ex.sets.length
          ? ex.sets
          : [newSet()]
        ).map((s) =>
          newSet({
            id: text(s.id, 150) || uid(),
            weight_kg: text(s.weight_kg, 20),
            reps: text(s.reps, 20),
            rpe: text(s.rpe, 20),
          }),
        ),
      }),
    ),
  };
}
export function writeDraft(storage, draft) {
  storage.setItem(DRAFT_KEY, JSON.stringify(draft));
}
const nonempty = (s) => String(s ?? "").trim() !== "";
export const setStarted = (s) => [s.weight_kg, s.reps, s.rpe].some(nonempty);
export const draftHasInput = (d) =>
  d.exercises.some(
    (ex) => nonempty(ex.name) || nonempty(ex.notes) || ex.sets.some(setStarted),
  );
export function countReady(draft) {
  return draft.exercises.reduce(
    (n, ex) =>
      n +
      ex.sets.filter(
        (s) => nonempty(ex.name) && nonempty(s.weight_kg) && nonempty(s.reps),
      ).length,
    0,
  );
}

// Keep stable set IDs so even interrupted saves cannot create duplicate logs.
export function draftRows(draft, current) {
  const next = [];
  const existing = new Map(current.map((r) => [r.id, r]));
  const maxes = new Map();
  for (const r of current)
    maxes.set(groupKey(r), Math.max(maxes.get(groupKey(r)) || 0, r.set));
  for (const [index, ex] of draft.exercises.entries()) {
    const started = ex.sets.filter(setStarted);
    if (!started.length) {
      if (nonempty(ex.name))
        throw new Error(
          `Exercise ${index + 1} (${ex.name}) has no completed sets. Add a set or remove the exercise.`,
        );
      continue;
    }
    const base = {
      date: draft.date,
      session: draft.session.trim() || "Workout",
      exercise: ex.name.trim(),
      notes: ex.notes,
    };
    if (!base.exercise)
      throw new Error(`Enter a name for exercise ${index + 1}.`);
    const key = groupKey(base);
    for (const [i, s] of ex.sets.entries()) {
      if (!setStarted(s)) continue;
      const previous = existing.get(s.id);
      const set =
        previous && groupKey(previous) === key
          ? previous.set
          : (maxes.get(key) || 0) + 1;
      try {
        const row = validate({ ...base, ...s, set });
        next.push(row);
        maxes.set(key, Math.max(maxes.get(key) || 0, set));
      } catch (e) {
        throw new Error(
          `${base.exercise}, set ${i + 1}: enter valid weight, reps and optional RPE.`,
        );
      }
    }
  }
  if (!next.length) throw new Error("Add at least one completed set.");
  return next;
}
