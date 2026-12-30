// Preserve the pre-template draft across reloads and template switches.
import {newDraft, readDraft, writeDraft} from "./draft.js";
const KEY = "ironlog.template-return.v1";
const fingerprint = d => JSON.stringify([d.date,d.session,d.exercises.map(e=>[
  e.name,e.notes,e.sets.map(s=>[s.weight_kg,s.reps,s.rpe])
])]);

export function startTemplate(storage, current, next) {
  if (!current.fromTemplate) {
    storage.setItem(KEY, JSON.stringify({previous:current, initial:fingerprint(next)}));
  } else {
    const saved=JSON.parse(storage.getItem(KEY) || "{}");
    storage.setItem(KEY, JSON.stringify({...saved, initial:fingerprint(next)}));
  }
  writeDraft(storage,next);
  return next;
}
export function templateChanged(storage, current) {
  try {
    const saved=JSON.parse(storage.getItem(KEY) || "{}");
    return saved.initial ? saved.initial !== fingerprint(current) : true;
  } catch { return true; }
}
export function cancelTemplate(storage) {
  const saved=JSON.parse(storage.getItem(KEY) || "{}");
  const previous=saved.previous || newDraft();
  writeDraft(storage,previous);
  storage.removeItem(KEY);
  return readDraft(storage);
}
export function clearTemplateReturn(storage) { storage.removeItem(KEY); }
