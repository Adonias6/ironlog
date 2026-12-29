export const SLEEP_SCHEMA_VERSION = 1;
export const SLEEP_STORAGE_KEY = "ironlog.sleep.v1";
export const localDate = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export function isDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value + "T00:00:00Z");
  return Number.isFinite(+d) && d.toISOString().slice(0, 10) === value;
}
export function timeMinutes(value) {
  if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value))
    throw new Error("Enter a valid bedtime and wake time.");
  const [h,m] = value.split(":").map(Number);
  return h * 60 + m;
}
export function durationMinutes(bedtime, wakeTime) {
  const bed = timeMinutes(bedtime), wake = timeMinutes(wakeTime);
  const duration = (wake - bed + 1440) % 1440;
  if (!duration) throw new Error("Bedtime and wake time cannot be the same.");
  return duration;
}
export function validateSleep(input) {
  if (!input || !isDate(input.date)) throw new Error("Enter a valid date of waking.");
  const quality = Number(input.quality);
  if (!Number.isInteger(quality) || quality < 1 || quality > 5)
    throw new Error("Choose sleep quality from 1 to 5.");
  const {headache, severity} = input;
  if (headache != null && typeof headache !== "boolean")
    throw new Error("Choose Yes, No or Not recorded.");
  if (headache && (!Number.isInteger(severity) || severity < 1 || severity > 10))
    throw new Error("Choose a headache severity from 1 to 10.");
  return {
    ...(headache == null ? {} : headache ? {headache, severity} : {headache}),
    id: input.date,
    date: input.date,
    bedtime: input.bedtime,
    wakeTime: input.wakeTime,
    quality,
    notes: String(input.notes ?? "").trim().slice(0, 500),
    durationMinutes: durationMinutes(input.bedtime, input.wakeTime)
  };
}
export function normalizeSleepRows(input) {
  if (!Array.isArray(input)) throw new Error("Invalid sleep log list.");
  const rows = new Map(input.map(raw => {
    const row = validateSleep(raw);
    return [row.id, row];
  }));
  return [...rows.values()].sort((a,b) => b.date.localeCompare(a.date));
}
export function upsertSleep(rows, entry) {
  const row = validateSleep(entry);
  return normalizeSleepRows([...rows.filter(r => r.date !== row.date), row]);
}
export function deleteSleep(rows, date) {
  if (!isDate(date)) throw new Error("Invalid sleep date.");
  return normalizeSleepRows(rows.filter(r => r.date !== date));
}
export const serializeSleep = rows => JSON.stringify({
  version: SLEEP_SCHEMA_VERSION,
  rows: normalizeSleepRows(rows)
});
export function deserializeSleep(raw) {
  if (!raw) return [];
  const parsed = JSON.parse(raw);
  if (parsed.version !== SLEEP_SCHEMA_VERSION) throw new Error("Unrecognized sleep data version.");
  return normalizeSleepRows(parsed.rows);
}
export function dateOffset(date, offset) {
  if (!isDate(date) || !Number.isInteger(offset)) throw new Error("Invalid date offset.");
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0,10);
}
export function sleepTrend(rows, anchor = localDate()) {
  if (!isDate(anchor)) throw new Error("Invalid trend date.");
  const lookup = new Map(normalizeSleepRows(rows).map(r => [r.date, r]));
  const days = Array.from({length:7}, (_,i) => {
    const date = dateOffset(anchor, i-6), row = lookup.get(date);
    return {date, durationMinutes: row?.durationMinutes ?? null, quality: row?.quality ?? null};
  });
  const logged = days.filter(d => d.durationMinutes !== null);
  const avg = key => logged.length ? logged.reduce((s,d) => s+d[key],0)/logged.length : null;
  const answered = days.map(d => lookup.get(d.date)?.headache).filter(v => typeof v === "boolean");
  return {days, headacheCount: answered.filter(Boolean).length, answeredCount: answered.length, loggedCount: logged.length, averageMinutes: avg("durationMinutes"), averageQuality: avg("quality")};
}
export function formatSleepDuration(minutes) {
  if (minutes == null) return "—";
  const rounded = Math.round(minutes);
  return `${Math.floor(rounded/60)}h ${String(rounded%60).padStart(2,"0")}m`;
}
