import test from "node:test";
import assert from "node:assert/strict";
import {newDraft,newExercise,newSet,readDraft} from "../src/draft.js";
import {startTemplate,cancelTemplate,templateChanged,clearTemplateReturn} from "../src/template-session.js";
import {templateDraft} from "../src/templates.js";
const storage=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)}};
const template={id:"t1",name:"Push",exercises:[{name:"Bench",sets:[{weight_kg:50,reps:8}]}]};
test("cancel restores prior draft after reload and switching templates",()=>{
  const s=storage(), previous={...newDraft(),session:"Unfinished",exercises:[newExercise({name:"Row",sets:[newSet({weight_kg:"30",reps:"9"})]})]};
  const next=startTemplate(s,previous,templateDraft(template));
  assert.equal(templateChanged(s,readDraft(s)),false);
  next.exercises[0].sets[0].reps="10";
  assert.equal(templateChanged(s,next),true);
  startTemplate(s,next,templateDraft({...template,id:"t2",name:"Other"}));
  assert.deepEqual(cancelTemplate(s),previous);
});
test("cancel without saved return is blank and does not modify template",()=>{
  const s=storage(), original=structuredClone(template);
  assert.equal(cancelTemplate(s).session,"");
  assert.deepEqual(template,original);
  clearTemplateReturn(s);
});
