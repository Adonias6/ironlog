import {dayISO, exerciseKey, uid, validate} from "./model.js?v=1.4.1";
import {newDraft, newExercise, newSet} from "./draft.js?v=1.6.0";

export function validateTemplate({id, name, exercises}) {
  if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,150}$/.test(id))
    throw new Error("Invalid template ID.");
  if (typeof name !== "string" || !name.trim() || name.length > 80)
    throw new Error("Enter a template name of up to 80 characters.");
  if (!Array.isArray(exercises) || !exercises.length || exercises.length > 100)
    throw new Error("A template needs 1–100 exercises.");
  return {id, name:name.trim(), exercises:exercises.map(ex => {
    if (!Array.isArray(ex.sets) || !ex.sets.length || ex.sets.length > 100)
      throw new Error("Each template exercise needs 1–100 sets.");
    const sets = ex.sets.map(({weight_kg, reps}, i) => {
      const r = validate({id, date:dayISO(), session:name, exercise:ex.name, set:i+1, weight_kg, reps});
      return {weight_kg:r.weight_kg, reps:r.reps};
    });
    return {name:ex.name.trim(), sets};
  })};
}
export const normalizeTemplates = rows => rows.map(validateTemplate);

export function fromWorkout(rows, name, id=uid()) {
  const groups = new Map();
  for (const row of rows) {
    const key = exerciseKey(row.exercise);
    if (!groups.has(key)) groups.set(key, {name:row.exercise, sets:[]});
    groups.get(key).sets.push(row);
  }
  const exercises = [...groups.values()];
  for (const ex of exercises) ex.sets.sort((a,b) => a.set-b.set);
  return validateTemplate({id,name,exercises});
}

export function templateDraft(template) {
  const {name,exercises} = validateTemplate(template);
  return {...newDraft(dayISO(),name), fromTemplate:true,
    exercises:exercises.map(ex => newExercise({name:ex.name,
      sets:ex.sets.map(s => newSet({weight_kg:String(s.weight_kg), reps:String(s.reps)}))
    }))};
}
