import { exerciseKey, volume, e1rm } from "./model.js";
import { sleepTrend } from "./sleep-model.js";

// Aggregate once by exercise/date; comparison is within the selected period.
export function exerciseProgress(rows, metric = "e1rm") {
  const groups = new Map();
  for (const row of rows) {
    const key = exerciseKey(row.exercise);
    if (!groups.has(key)) groups.set(key, { name: row.exercise, byDate: new Map() });
    const group = groups.get(key);
    const value = metric === "volume" ? volume(row) : metric === "max" ? row.weight_kg : e1rm(row);
    const old = group.byDate.get(row.date);
    const rank = metric === "max" ? r => r.weight_kg : e1rm;
    const best = !old || rank(row) > rank(old.best) ? row : old.best;
    group.byDate.set(row.date, {date: row.date, value: metric === "volume" ? (old?.value ?? 0) + value : Math.max(old?.value ?? 0, value), best});
  }
  return [...groups.values()].map(({name,byDate}) => {
    const series = [...byDate.values()].sort((a,b)=>a.date.localeCompare(b.date));
    const first = series[0], latest = series.at(-1), peak = Math.max(...series.map(d=>d.value));
    return {name,series,latest,peak,delta:series.length > 1 ? latest.value-first.value : null};
  }).sort((a,b)=>b.latest.date.localeCompare(a.latest.date)||a.name.localeCompare(b.name));
}

export function recoveryOverview(rows, anchor) {
  const trend = sleepTrend(rows, anchor);
  const {loggedCount,averageMinutes,averageQuality} = trend;
  if (!loggedCount) return {...trend,kind:"neutral",label:"No recent sleep logs"};
  if (loggedCount < 3) return {...trend,kind:"neutral",label:"Building a picture"};
  // Time in bed is a proxy, not measured sleep. Quality threshold is an app heuristic.
  const good = averageMinutes >= 420 && averageQuality >= 4;
  const low = averageMinutes < 420 || averageQuality < 3;
  return {...trend,kind:good?"good":low?"low":"mixed",label:good?"Looking good":low?"Room to improve":"Mixed recovery"};
}

export function matchSleepToTraining(series,sleepRows) {
  const nights = new Map(sleepRows.map(r=>[r.date,r]));
  return series.flatMap(point => {
    const night = nights.get(point.date);
    return night ? [{date:point.date,value:point.value,minutes:night.durationMinutes,quality:night.quality}] : [];
  });
}
