import test from "node:test";
import assert from "node:assert/strict";
import {validateSleep, durationMinutes, dateOffset, sleepTrend, upsertSleep, deleteSleep, serializeSleep, deserializeSleep, formatSleepDuration} from "../src/sleep-model.js";
const row=(date="2026-12-29", extra={})=>({date,bedtime:"23:30",wakeTime:"07:15",quality:4,notes:"  fine  ",...extra});
test("overnight vs same-day durations; equal and invalid times rejected",()=>{
 assert.equal(durationMinutes("23:30","07:15"),465);
 assert.equal(durationMinutes("01:00","09:00"),480);
 assert.equal(durationMinutes("00:00","00:01"),1);
 assert.throws(()=>durationMinutes("08:00","08:00"));
 assert.throws(()=>durationMinutes("24:00","07:00"));
});
test("validate canonical date, rating, notes and recalculate duration",()=>{
 assert.deepEqual(validateSleep(row("2026-12-29",{durationMinutes:123})),{id:"2026-12-29",date:"2026-12-29",bedtime:"23:30",wakeTime:"07:15",quality:4,notes:"fine",durationMinutes:465});
 assert.throws(()=>validateSleep(row("2026-02-29")));
 assert.throws(()=>validateSleep(row("2026-12-29",{quality:0})));
 assert.throws(()=>validateSleep(row("2026-12-29",{quality:3.5})));
 assert.equal(validateSleep(row("2024-02-29",{notes:"x".repeat(900)})).notes.length,500);
});
test("serialize round-trip, one entry per date, editing and delete",()=>{
 let rows=upsertSleep([],row());
 rows=upsertSleep(rows,row("2026-12-29",{quality:5}));
 rows=upsertSleep(rows,row("2026-12-28"));
 assert.equal(rows.length,2);assert.equal(rows[0].quality,5);
 assert.deepEqual(deserializeSleep(serializeSleep(rows)),rows);
 assert.equal(deleteSleep(rows,"2026-12-29").length,1);
 assert.throws(()=>deserializeSleep('{"version":99,"rows":[]}'));
});
test("seven day trend excludes missing dates, handles year boundaries",()=>{
 const t=sleepTrend([row("2026-12-31"),row("2027-01-02",{bedtime:"23:00",wakeTime:"08:00",quality:2}),row("2026-12-20")],"2027-01-03");
 assert.equal(t.days[0].date,"2026-12-28");assert.equal(t.days[6].date,"2027-01-03");
 assert.equal(t.loggedCount,2);assert.equal(t.averageMinutes,502.5);assert.equal(t.averageQuality,3);
 assert.equal(t.days[0].durationMinutes,null);
 assert.equal(sleepTrend([],"2027-01-03").averageMinutes,null);
 assert.equal(dateOffset("2024-03-01",-1),"2024-02-29");
 assert.equal(formatSleepDuration(465),"7h 45m");
});
test("morning headache counts only answered waking dates in the week",()=>{
 const yes={headache:true,severity:10};
 const logs=[row(),row("2026-12-28",yes),row("2026-12-27",{headache:false,severity:6}),row("2026-12-22",yes)];
 const saved=deserializeSleep(serializeSleep(logs));
 assert.equal(saved[0].headache,undefined);
 assert.equal(saved[1].severity,10);
 assert.equal(saved[2].severity,undefined);
 const t=sleepTrend(saved,"2026-12-29");
 assert.equal(t.answeredCount,2);
 assert.equal(t.headacheCount,1);
 for(const severity of [undefined,0,11,1.5]) assert.throws(()=>validateSleep(row(undefined,{headache:true,severity})));
});
