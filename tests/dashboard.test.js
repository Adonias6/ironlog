import {test} from "node:test";
import assert from "node:assert/strict";
import {exerciseProgress,recoveryOverview,matchSleepToTraining} from "../src/dashboard-model.js";
import {validateSleep} from "../src/sleep-model.js";
const day=(d,exercise="Bench Press",weight_kg=100,reps=5)=>({date:d,exercise,weight_kg,reps});
const night=(date,bedtime="23:00",wakeTime="07:00",quality=4)=>validateSleep({date,bedtime,wakeTime,quality});
test("progression groups case-insensitive exercise names, compares latest day to first, handles one day",()=>{
  const results=exerciseProgress([day("2026-12-28"),day("2026-12-28","bench press",110,1),day("2026-12-29","BENCH PRESS",120,1),day("2026-12-29","Squat",140,1)],"max");
  const bench=results.find(r=>r.name==="Bench Press");
  assert.equal(bench.series.length,2);
  assert.equal(bench.latest.value,120);
  assert.equal(bench.delta,10);
  assert.equal(results.find(r=>r.name==="Squat").delta,null);
  assert.equal(exerciseProgress([day("2026-12-29"),day("2026-12-29","Bench Press",110,2)],"volume")[0].latest.value,720);
});
test("sleep summary only rates three or more nights, excludes missing and older dates",()=>{
  const nights=[night("2026-12-20","22:00","03:00",1),night("2026-12-27"),night("2026-12-28"),night("2026-12-29")];
  const r=recoveryOverview(nights,"2026-12-29");
  assert.equal(r.kind,"good");assert.equal(r.loggedCount,3);assert.equal(r.averageMinutes,480);
  assert.equal(recoveryOverview(nights.slice(0,2),"2026-12-29").kind,"neutral");
  const poor=[night("2026-12-27","01:00","05:00",1),night("2026-12-28","01:00","05:00",2),night("2026-12-29","01:00","05:00",2)];
  assert.equal(recoveryOverview(poor,"2026-12-29").kind,"low");
  assert.equal(recoveryOverview([],"2026-12-29").kind,"neutral");
});
test("sleep-training pairs only same waking dates, ignores other exercises and missing sleep",()=>{
  const series=exerciseProgress([day("2026-12-27"),day("2026-12-28"),day("2026-12-29","Squat")],"max").find(g=>g.name==="Bench Press").series;
  const pairs=matchSleepToTraining(series,[night("2026-12-28"),night("2026-12-29")]);
  assert.deepEqual(pairs,[{date:"2026-12-28",value:100,minutes:480,quality:4}]);
});
