import {startTemplate, cancelTemplate, templateChanged, clearTemplateReturn} from "./template-session.js";
import {
  defaults,
  dayISO,
  readStore,
  writeStore,
  normalizeRows,
  validate,
  mergeRows,
  groupKey,
  exerciseKey,
  summarize,
  filterPeriod,
  liftSeries,
  weeklyVolume,
  recordList,
  sortRows,
  volume,
  e1rm,
  sessionKey,
  removeWorkout,
} from "./model.js?v=1.4.1";
import { buildWorkbook, readWorkbook } from "./xlsx.js?v=1.5.0";
import {
  newDraft,
  newExercise,
  newSet,
  readDraft,
  writeDraft,
  draftRows,
  draftHasInput,
  countReady,
  setStarted,
} from "./draft.js?v=1.6.0";
import {validateTemplate,normalizeTemplates,fromWorkout,templateDraft} from "./templates.js?v=1.6.0";
import { CloudSync } from "./cloud.js?v=1.3.0";
import { createSyncModel } from "./sync-model.js?v=1.3.0";
import { SLEEP_STORAGE_KEY, normalizeSleepRows, validateSleep, serializeSleep, deserializeSleep, upsertSleep, deleteSleep } from "./sleep-model.js?v=1.5.0";
import { mountSleepTracker } from "./sleep-ui.js?v=1.6.1";
import { exerciseProgress, recoveryOverview, matchSleepToTraining } from "./dashboard-model.js";
import { formatSleepDuration } from "./sleep-model.js?v=1.5.0";
const $ = (id) => document.getElementById(id);
const fmt = (n) =>
  new Intl.NumberFormat("en-DK", { maximumFractionDigits: 2 }).format(n);
const compact = (n) =>
  new Intl.NumberFormat("en", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(n);
let rows = [],
  editing = null,
  storeOK = true;
let draft = newDraft(),
  draftOK = true;
try {
  draft = readDraft(localStorage);
} catch (e) {
  draftOK = false;
}
try {
  rows = readStore(localStorage);
} catch (e) {
  storeOK = false;
  setTimeout(
    () =>
      notify(
        "Saved data could not be opened. Existing browser data has not been overwritten. Export or restore a backup before continuing.",
        true,
      ),
    0,
  );
}
function notify(message, error = false) {
  $("notice").hidden = false;
  $("notice").className = error ? "error" : "";
  $("notice").textContent = message;
}
let cloud = null, sleepCloud = null, sleepRows = [];
const sleepModel = createSyncModel({normalizeRows:normalizeSleepRows,validate:validateSleep,keyPrefix:"ironlog.sleep.cloud.v1"});
const readSleep = () => deserializeSleep(localStorage.getItem(SLEEP_STORAGE_KEY));
function currentSleep() { return sleepCloud?.active ? sleepCloud.currentRows() : readSleep(); }
function commitSleep(next) {
  if (sleepCloud?.commit(next)) return;
  localStorage.setItem(SLEEP_STORAGE_KEY,serializeSleep(next));
  updateSleepRows(next);
}
const sleepTracker = mountSleepTracker($("sleep-content"), {
  onSave: row => commitSleep(upsertSleep(currentSleep(),row)),
  onDelete: id => commitSleep(deleteSleep(currentSleep(),id)),
});
function updateSleepRows(next) {
  sleepRows = next;
  sleepTracker.setRows(next);
  renderRecovery();
  renderSleepTraining(filterPeriod(rows,$("period").value),$("chart-metric").value);
}
try { sleepRows = readSleep(); sleepTracker.setRows(sleepRows); } catch(e) { setTimeout(()=>notify("Sleep history could not be opened; existing data kept.",true),0); }
let lastSleepAccount = null;
function currentRows() {
  return cloud?.active ? cloud.currentRows() : readStore(localStorage);
}
function commit(next) {
  if (cloud?.commit(next)) return;
  if (!storeOK)
    throw new Error(
      "Storage is unavailable or unreadable. Reload before trying to save.",
    );
  writeStore(localStorage, next);
  rows = next;
  renderAll();
}
const pages = {
  dashboard: [
    "TRAINING / OVERVIEW",
    "Your training, in focus.",
    "See each lift get stronger over time.",
  ],
  log: ["TRAINING / LOG", "Log your workout.", "Every set counts."],
  history: [
    "TRAINING / HISTORY",
    "The work you’ve put in.",
    "Review or correct your recorded sets.",
  ],
  sleep: ["RECOVERY / SLEEP", "Rest. Recover. Repeat.", "Track sleep and see your recovery trends."],
  data: [
    "TRAINING / DATA",
    "Keep your data yours.",
    "Independent Excel and JSON backups.",
  ],
};
function show() {
  let page = location.hash.slice(1);
  if (!pages[page]) page = "dashboard";
  document
    .querySelectorAll(".page")
    .forEach((el) => (el.hidden = el.id !== page));
  document.querySelectorAll(".nav-link").forEach((el) => {
    el.classList.toggle("active", el.dataset.page === page);
    if (el.dataset.page === page) el.setAttribute("aria-current", "page");
    else el.removeAttribute("aria-current");
  });
  [
    $("page-kicker").textContent,
    $("page-title").textContent,
    $("page-subtitle").textContent,
  ] = pages[page];
  window.scrollTo(0, 0);
}
window.addEventListener("hashchange", show);
const make = (tag, cls, text) => {
  const a = document.createElement(tag);
  if (cls) a.className = cls;
  if (text != null) a.textContent = text;
  return a;
};
const empty = (title, text) => {
  const a = make("div", "empty");
  a.append(make("strong", "", title), make("span", "", text));
  return a;
};
function updateExercises() {
  const names = new Map(defaults.map((d) => [exerciseKey(d), d]));
  rows.forEach((r) => names.set(exerciseKey(r.exercise), r.exercise));
  $("exercises").replaceChildren(
    ...[...names.values()].sort().map((v) => {
      const el = make("option");
      el.value = v;
      return el;
    }),
  );
  const actual = [
    ...new Map(rows.map((r) => [exerciseKey(r.exercise), r.exercise])).values(),
  ].sort();
  const old = $("chart-exercise").value;
  $("chart-exercise").replaceChildren(
    ...(actual.length ? actual : ["No recorded exercises"]).map((v) => {
      const el = make("option", "", v);
      el.value = actual.length ? v : "";
      return el;
    }),
  );
  if (actual.includes(old)) $("chart-exercise").value = old;
}
function renderStats(filtered) {
  const s = summarize(filtered);
  $("stats").replaceChildren(
    ...[
      ["Workouts", s.sessions, "Unique sessions"],
      ["Sets", s.sets, "Logged working sets"],
      ["Total reps", s.reps, "All recorded reps"],
      ["Volume", `${fmt(s.volume)} kg`, "Weight × reps"],
    ].map(([label, value, detail]) => {
      const a = make("article", "stat");
      a.append(
        make("div", "stat-label", label),
        make("strong", "stat-value", String(value)),
        make("div", "stat-desc", detail),
      );
      return a;
    }),
  );
}
const sns = "http://www.w3.org/2000/svg";
function svgEl(tag, attrs = {}, text) {
  const a = document.createElementNS(sns, tag);
  Object.entries(attrs).forEach(([k, v]) => a.setAttribute(k, v));
  if (text != null) a.textContent = text;
  return a;
}
function chart(id, data, type) {
  const holder = $(id);
  if (!data.length) {
    holder.replaceChildren(
      empty(
        "No training data yet",
        "Log a lift to start seeing your progress.",
      ),
    );
    return;
  }
  const w = 480,
    h = 218,
    left = 48,
    right = 14,
    top = 18,
    bottom = 35,
    plotW = w - left - right,
    plotH = h - top - bottom;
  const max = Math.max(...data.map((x) => x.value), 1),
    min = type === "line" ? Math.min(...data.map((x) => x.value)) : 0;
  const padding =
    type === "line" ? Math.max((max - min) * 0.15, max * 0.05, 1) : 0;
  const low = Math.max(0, min - padding),
    high = max + padding || 1;
  const svg = svgEl("svg", {
    viewBox: `0 0 ${w} ${h}`,
    role: "img",
    "aria-label": `${type === "line" ? "Training progression" : "Weekly volume"} chart, ${data.length} data points`,
  });
  const sy = (v) => top + plotH - ((v - low) / (high - low || 1)) * plotH;
  for (let i = 0; i < 5; i++) {
    const value = low + ((high - low) * i) / 4,
      y = sy(value);
    svg.append(
      svgEl("line", { x1: left, x2: w - right, y1: y, y2: y, class: "grid" }),
      svgEl(
        "text",
        { x: left - 7, y: y + 4, "text-anchor": "end" },
        compact(value),
      ),
    );
  }
  const times = data.map((d) => Date.parse(d.date + "T12:00:00")),
    span = times.at(-1) - times[0];
  const sx = (i) =>
    type === "bar"
      ? left + ((i + 0.5) * plotW) / data.length
      : data.length === 1
        ? left + plotW / 2
        : left + ((times[i] - times[0]) / (span || 1)) * plotW;
  if (type === "line") {
    svg.append(
      svgEl("polyline", {
        points: data.map((d, i) => `${sx(i)},${sy(d.value)}`).join(" "),
        class: "line",
      }),
    );
    data.forEach((d, i) => {
      const a = svgEl("circle", {
        cx: sx(i),
        cy: sy(d.value),
        r: 5,
        class: "point",
      });
      a.append(svgEl("title", {}, `${d.date} · ${fmt(d.value)} kg`));
      svg.append(a);
    });
  } else {
    const bw = Math.min(45, (plotW / data.length) * 0.56);
    data.forEach((d, i) => {
      const a = svgEl("rect", {
        x: sx(i) - bw / 2,
        y: sy(d.value),
        width: bw,
        height: Math.max(1, sy(0) - sy(d.value)),
        rx: 4,
        class: "bar",
      });
      a.append(svgEl("title", {}, `Week of ${d.date}: ${fmt(d.value)} kg`));
      svg.append(a);
    });
  }
  const indexes = new Set([
    0,
    data.length - 1,
    Math.floor((data.length - 1) / 2),
  ]);
  if (data.length > 5) {
    indexes.add(Math.floor((data.length - 1) / 4));
    indexes.add(Math.floor(((data.length - 1) * 3) / 4));
  }
  const ordered = [...indexes].sort((a, b) => a - b);
  let last = -Infinity;
  for (const i of ordered) {
    const x = sx(i);
    if (x - last < 42 && i !== data.length - 1) continue;
    const dt = data[i].date;
    svg.append(
      svgEl(
        "text",
        {
          x,
          y: h - 10,
          "text-anchor":
            i === 0 ? "start" : i === data.length - 1 ? "end" : "middle",
        },
        `${dt.slice(8, 10)}/${dt.slice(5, 7)}`,
      ),
    );
    last = x;
  }
  holder.replaceChildren(svg);
}
const metricLabel = metric => metric === "max" ? "Max weight" : metric === "volume" ? "Volume" : "Est. 1RM";
function sparkline(series) {
  const w=148,h=48, pad=5, svg=svgEl("svg",{viewBox:`0 0 ${w} ${h}`,class:"lift-spark","aria-hidden":"true"});
  const min=Math.min(...series.map(d=>d.value)),max=Math.max(...series.map(d=>d.value));
  const span=max-min;
  const time=series.map(d=>Date.parse(d.date+"T12:00:00")), elapsed=time.at(-1)-time[0];
  const points=series.map((d,i)=>[series.length===1 ? w/2 : pad+(w-pad*2)*(time[i]-time[0])/(elapsed||1),span ? h-pad-((d.value-min)/span)*(h-pad*2) : h/2]);
  svg.append(svgEl("line",{x1:0,x2:w,y1:h-2,y2:h-2,class:"spark-base"}));
  if (points.length>1) svg.append(svgEl("polyline",{points:points.map(p=>p.join(",")).join(" "),class:"spark-line"}));
  const last=points.at(-1);svg.append(svgEl("circle",{cx:last[0],cy:last[1],r:3,class:"spark-dot"}));
  return svg;
}
function renderLiftCards(selected,metric) {
  const container=$("exercise-progress");
  const groups=exerciseProgress(selected,metric);
  if (!groups.length) {
    container.replaceChildren(empty("No lifts in this period","Log a workout or choose a wider period to see individual exercise trends."));
    return;
  }
  const picked=exerciseKey($("chart-exercise").value || "");
  container.replaceChildren(...groups.map(group=>{
    const button=make("button","lift-preview");button.type="button";
    button.setAttribute("aria-label",`View ${group.name} progression`);
    button.setAttribute("aria-pressed",String(picked===exerciseKey(group.name)));
    const top=make("div","lift-preview-top");top.append(make("strong","lift-preview-name",group.name),make("span","lift-preview-arrow","↗"));
    const delta=group.delta;
    const change=make("span","lift-preview-delta",delta===null?"One training day":`${delta>0?"+":delta<0?"−":""}${fmt(Math.abs(delta))} kg in period`);
    change.dataset.direction=delta>0?"up":delta<0?"down":"flat";
    const set=group.latest.best;
    button.append(top,make("span","lift-preview-value",`${fmt(group.latest.value)} kg`),change,sparkline(group.series),make("span","lift-preview-meta",`Top set: ${fmt(set.weight_kg)} kg × ${set.reps} · ${group.latest.date.slice(8)}/${group.latest.date.slice(5,7)}`),make("span","lift-preview-meta",`Peak ${metricLabel(metric)}: ${fmt(group.peak)} kg`));
    button.onclick=()=>{
      const option=[...$("chart-exercise").options].find(o=>exerciseKey(o.value)===exerciseKey(group.name));
      if(option) $("chart-exercise").value=option.value;
      renderDashboard();
      $("lift-detail").scrollIntoView({behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth",block:"start"});
    };
    return button;
  }));
}
function renderRecovery() {
  const r=recoveryOverview(sleepRows);
  $("recovery-label").textContent=r.label;
  $("recovery-label").closest(".recovery-summary").dataset.kind=r.kind;
  $("recovery-detail").textContent=r.loggedCount ? `${formatSleepDuration(r.averageMinutes)} avg time in bed · ${fmt(r.averageQuality)}/5 quality · ${r.loggedCount}/7 nights` : "Log sleep to get your weekly summary.";
}
function renderSleepTraining(selected,metric) {
  const exercise=$("chart-exercise").value;
  const pairs=matchSleepToTraining(liftSeries(selected,exercise,metric),sleepRows);
  $("matched-count").textContent=`${pairs.length} matched day${pairs.length===1?"":"s"}`;
  $("sleep-training-caption").textContent=exercise ? `${exercise} · ${metricLabel(metric)} versus the time in bed ending on that training date. Quality: green 4–5, amber 3, red 1–2.` : "Compare the sleep ending on a training date with performance that day.";
  const holder=$("sleep-training-chart");
  $("paired-details").hidden=!pairs.length;
  $("matched-days").replaceChildren(...pairs.slice().reverse().map(d=>{
    const el=make("div","matched-row");
    el.append(make("span","",d.date),make("strong","",`${fmt(d.value)} kg`),make("span","",`${formatSleepDuration(d.minutes)} · ${d.quality}/5`));
    return el;
  }));
  if (!pairs.length) {
    holder.replaceChildren(empty("No matched sleep and lifting days","Log both sleep and this exercise on the same waking date."));
    return;
  }
  const W=480,H=224,L=54,R=17,T=20,B=44,pw=W-L-R,ph=H-T-B;
  const maxMinutes=Math.max(480,...pairs.map(d=>d.minutes)),minMinutes=Math.min(360,...pairs.map(d=>d.minutes));
  const xMin=Math.max(0,Math.floor(minMinutes/60)*60-60),xMax=Math.ceil(maxMinutes/60)*60+60;
  const yValues=pairs.map(d=>d.value),yMin=Math.min(...yValues),yMax=Math.max(...yValues),padding=Math.max(1,(yMax-yMin)*.12,yMax*.05),low=Math.max(0,yMin-padding),high=yMax+padding;
  const sx=m=>L+(m-xMin)/(xMax-xMin)*pw,sy=v=>T+ph-(v-low)/(high-low)*ph;
  const svg=svgEl("svg",{viewBox:`0 0 ${W} ${H}`,role:"img","aria-label":`Sleep time in bed versus ${metricLabel(metric)} for ${exercise}, ${pairs.length} matched days`});
  for(let i=0;i<5;i++){
    const y=T+ph*i/4,value=high-(high-low)*i/4;
    svg.append(svgEl("line",{x1:L,x2:W-R,y1:y,y2:y,class:"grid"}),svgEl("text",{x:L-6,y:y+4,"text-anchor":"end"},compact(value)));
  }
  for(let i=0;i<5;i++){
    const m=xMin+(xMax-xMin)*i/4,x=sx(m);
    svg.append(svgEl("text",{x,y:H-25,"text-anchor":"middle"},`${fmt(m/60)}h`));
  }
  svg.append(svgEl("text",{x:W/2,y:H-5,"text-anchor":"middle"},"Time in bed"),svgEl("text",{x:4,y:12},"kg"));
  for(const d of pairs){
    const fill=d.quality>=4?"#8eea9b":d.quality===3?"#d0b77d":"#ee9d95";
    const point=svgEl("circle",{cx:sx(d.minutes),cy:sy(d.value),r:6,fill,class:"paired-point"});
    point.append(svgEl("title",{},`${d.date} · ${formatSleepDuration(d.minutes)} · quality ${d.quality}/5 · ${fmt(d.value)} kg`));
    svg.append(point);
  }
  holder.replaceChildren(svg);
}
function renderDashboard() {
  const selected = filterPeriod(rows, $("period").value);
  renderStats(selected);
  const metric = $("chart-metric").value;
  renderLiftCards(selected,metric);
  renderRecovery();
  renderSleepTraining(selected,metric);
  chart(
    "strength-chart",
    liftSeries(selected, $("chart-exercise").value, metric),
    "line",
  );
  chart("volume-chart", weeklyVolume(selected), "bar");
  $("chart-caption").textContent =
    metric === "e1rm"
      ? "Estimated 1RM uses the Epley formula; a true one-rep set uses its actual weight."
      : metric === "max"
        ? "Highest recorded weight for each date."
        : "Total weight × reps for each date.";
  const records = recordList(rows);
  if (!records.length) {
    $("records").replaceChildren(
      empty(
        "Your next PR starts here",
        "Personal records appear automatically as you log sets.",
      ),
    );
    return;
  }
  const grid = make("div", "record-grid");
  records.forEach((r) => {
    const a = make("div", "record");
    a.append(
      make("small", "", "BEST EST. 1RM"),
      make("strong", "", r.exercise),
      make("span", "metric", `${fmt(e1rm(r))} kg`),
      make("small", "", `${fmt(r.weight_kg)} kg × ${r.reps} · ${r.date}`),
    );
    grid.append(a);
  });
  $("records").replaceChildren(grid);
}
const templateKey="ironlog.templates.v1";
const readTemplates=()=>normalizeTemplates(JSON.parse(localStorage.getItem(templateKey) ?? "[]"));
const templateModel=createSyncModel({normalizeRows:normalizeTemplates,validate:validateTemplate,keyPrefix:"ironlog.templates.cloud.v1"});
let templates=[], templateCloud;
function showTemplates(next) {
  templates=normalizeTemplates(next);
  const picker=$("template-choice"), previous=picker.value;
  picker.replaceChildren(...templates.map(t=>new Option(t.name,t.id)));
  if(templates.some(t=>t.id===previous)) picker.value=previous;
  $("templates").hidden=!!editing || !templates.length;
}
function currentTemplates(){
  if ((cloud?.user || templateCloud?.user) && (!templateCloud?.active || cloud?.user?.uid!==templateCloud.user.uid))
    throw new Error("Wait for template sync to connect.");
  return templateCloud?.active ? templateCloud.currentRows() : readTemplates();
}
function checkedTemplates(item, original){
  const all=currentTemplates();
  if(original && JSON.stringify(all.find(t=>t.id===item.id))!==JSON.stringify(original))
    throw new Error("Template changed elsewhere. Cancel and reopen it before editing.");
  if(all.some(t=>t.id!==item.id && exerciseKey(t.name)===exerciseKey(item.name)))
    throw new Error("Template name already used. Choose a different name.");
  return [...all.filter(t=>t.id!==item.id),item];
}
function saveTemplate(item,original){
  const next=checkedTemplates(item,original);
  if(!templateCloud?.commit(next)){
    localStorage.setItem(templateKey,JSON.stringify(next));
    showTemplates(next);
  }
  $("template-choice").value=item.id;
}
function saveHistoryTemplate(key){
  try {
    const sets=currentRows().filter(r=>sessionKey(r)===key);
    if(!sets.length) throw new Error("Workout no longer available.");
    const name=prompt(`Name this template (all ${sets.length} sets)`,sets[0].session);
    if(name===null) return;
    saveTemplate(fromWorkout(sets,name));
    notify("Template saved. Find it under Log workout.");
  } catch(e){notify(e.message,true);}
}
function clearTemplateOption(){
  $("keep-template").checked=false;
  $("template-name").value="";
  $("template-name-label").hidden=true;
}
$("keep-template").onchange=()=>{
  $("template-name-label").hidden=!$("keep-template").checked;
  if($("keep-template").checked){
    $("template-name").value=$("session").value;
    $("template-name").focus();
  }
};
function openTemplate(edit){
  try {
    const item=currentTemplates().find(t=>t.id===$("template-choice").value);
    if(!item) throw new Error("Select an available template.");
    const next=templateDraft(item);
    if(edit) editing={template:item,draft:next};
    else {
      if(!draftOK) throw new Error("Existing draft cannot be read. It has been kept.");
      if((draftHasInput(draft)||draft.session.trim()) && !confirm("Replace your unfinished draft with this template?")) return;
      draft=startTemplate(localStorage,draft,next);
      clearTemplateOption();
    }
    renderWorkout();
    $("log-heading").scrollIntoView({block:"center"});
  } catch(e){notify(e.message,true);}
}
$("start-template").onclick=()=>openTemplate(false);
$("edit-template").onclick=()=>openTemplate(true);
$("cancel-template").onclick=()=>{
  if(editing || !draft.fromTemplate) return;
  if(templateChanged(localStorage,draft) && !confirm("Discard changes made to this template workout and return to your previous draft?")) return;
  try {
    draft=cancelTemplate(localStorage);
    clearTemplateOption();
    renderWorkout();
    notify("Template canceled. Previous draft restored.");
  } catch(e){notify("Could not restore the previous draft: "+e.message,true);}
};
function currentDraft() {
  return editing ? editing.draft : draft;
}
function saveDraft() {
  if (editing) return;
  $("resume-draft").hidden = !draftHasInput(draft);
  $("resume-draft-count").textContent =
    `${countReady(draft)} sets ready · draft saved on this device`;
  try {
    if (!draftOK) throw new Error("Saved draft is unreadable.");
    writeDraft(localStorage, draft);
    const ready = countReady(draft);
    $("draft-status").textContent = ready
      ? `✓ Draft saved on this device · ${ready} set${ready === 1 ? "" : "s"} ready`
      : "✓ Draft saves automatically on this device";
    $("draft-status").classList.remove("error");
  } catch (e) {
    $("draft-status").textContent =
      "Draft could not be saved. Keep this page open until you finish.";
    $("resume-draft-count").textContent = "Draft is not yet safely saved";
    $("draft-status").classList.add("error");
  }
}
function showLogError(text) {
  $("log-error").hidden = !text;
  $("log-error").textContent = text || "";
}
function button(cls, text, label, action) {
  const b = make("button", cls, text);
  b.type = "button";
  if (label) b.setAttribute("aria-label", label);
  b.onclick = action;
  return b;
}
function inputText(cls, aria, value, placeholder, max, action) {
  const el = make("input", cls);
  el.setAttribute("aria-label", aria);
  el.value = value ?? "";
  el.placeholder = placeholder;
  el.maxLength = max;
  el.oninput = () => action(el.value);
  return el;
}
function setInput(cls, label, value, mode, action) {
  // Text input + inputmode handles decimal commas on Danish keyboards, and avoids iOS spinner/zoom bugs.
  const el = inputText(
    cls,
    label,
    value,
    cls === "rpe" ? "—" : cls === "weight" ? "kg" : "reps",
    12,
    action,
  );
  el.inputMode = mode;
  el.autocomplete = "off";
  return el;
}
function normalizeNumeric(value) {
  return String(value ?? "")
    .trim()
    .replace(",", ".");
}
function exerciseSummary(ex) {
  const weight = ex.sets.reduce((sum, s) => {
    const w = Number(normalizeNumeric(s.weight_kg)),
      r = Number(normalizeNumeric(s.reps));
    return (
      sum +
      (Number.isFinite(w) && Number.isFinite(r) && w >= 0 && r > 0 ? w * r : 0)
    );
  }, 0);
  const count = ex.sets.filter(
    (s) =>
      normalizeNumeric(s.weight_kg) !== "" &&
      Number(normalizeNumeric(s.weight_kg)) >= 0 &&
      Number(normalizeNumeric(s.reps)) > 0,
  ).length;
  return count
    ? `${count} set${count === 1 ? "" : "s"} · ${fmt(weight)} kg volume`
    : "Ready to log sets";
}
function lastLiftText(name) {
  const old = sortRows(rows).find(
    (r) => exerciseKey(r.exercise) === exerciseKey(name || ""),
  );
  return old ? `Last: ${fmt(old.weight_kg)} kg × ${old.reps}` : "";
}
function renderExercise(ex, index) {
  const card = make("article", "exercise-card");
  card.dataset.exerciseId = ex.id;
  const heading = make("div", "exercise-heading");
  const number = make("span", "exercise-number", `EXERCISE ${index + 1}`);
  const remove = button(
    "icon-button remove-exercise",
    "×",
    `Remove exercise ${index + 1}`,
    () => {
      if (ex.name.trim() || ex.sets.some(setStarted)) {
        if (!confirm(`Remove ${ex.name || "this exercise"} from the draft?`))
          return;
      }
      currentDraft().exercises = currentDraft().exercises.filter(
        (x) => x.id !== ex.id,
      );
      if (!currentDraft().exercises.length)
        currentDraft().exercises = [newExercise()];
      renderWorkout();
      saveDraft();
    },
  );
  remove.hidden = !!editing?.row;
  heading.append(number, remove);
  const titleLabel = make("label", "exercise-name-label", "Exercise name");
  const title = inputText(
    "exercise-name",
    `Exercise ${index + 1} name`,
    ex.name,
    "e.g. Incline Bench Press",
    100,
    (value) => {
      ex.name = value;
      showLogError("");
      last.textContent = lastLiftText(value);
      saveDraft();
    },
  );
  title.setAttribute("list", "exercises");
  title.autocomplete = "off";
  titleLabel.append(title);
  const status = make("div", "exercise-summary", exerciseSummary(ex)),
    last = make("span", "last-lift", lastLiftText(ex.name));
  const setHeader = make("div", "set-header");
  for (const v of ["SET", "WEIGHT (kg)", "REPS", "RPE", ""])
    setHeader.append(make("span", "", v));
  const table = make("div", "exercise-sets");
  const refresh = () => {
    showLogError("");
    status.textContent = exerciseSummary(ex);
    saveDraft();
  };
  function renderSets() {
    table.replaceChildren();
    ex.sets.forEach((s, i) => {
      const row = make("div", "set-row");
      const prefix = `Exercise ${index + 1}, set ${i + 1}`;
      row.append(
        make("span", "set-num", String(i + 1)),
        setInput(
          "weight",
          `${prefix} weight kg`,
          s.weight_kg,
          "decimal",
          (v) => {
            s.weight_kg = v;
            refresh();
          },
        ),
        setInput("reps", `${prefix} reps`, s.reps, "numeric", (v) => {
          s.reps = v;
          refresh();
        }),
        setInput("rpe", `${prefix} RPE`, s.rpe, "decimal", (v) => {
          s.rpe = v;
          refresh();
        }),
      );
      const del = button(
        "remove-set",
        "×",
        `Remove exercise ${index + 1} set ${i + 1}`,
        () => {
          if (ex.sets.length === 1) return;
          ex.sets.splice(i, 1);
          renderSets();
          refresh();
        },
      );
      del.disabled = ex.sets.length === 1 || !!editing?.row;
      row.append(del);
      table.append(row);
    });
  }
  const options = make("div", "exercise-options");
  const detail = button(
    "text-button",
    ex.showDetails ? "Hide RPE & notes" : "RPE & notes",
    null,
    () => {
      ex.showDetails = !ex.showDetails;
      card.classList.toggle("show-details", ex.showDetails);
      detail.textContent = ex.showDetails ? "Hide RPE & notes" : "RPE & notes";
      detail.setAttribute("aria-expanded", String(ex.showDetails));
      saveDraft();
    },
  );
  detail.setAttribute("aria-expanded", String(ex.showDetails));
  const add = button(
    "secondary button add-set",
    "＋ Add set",
    `Add set to exercise ${index + 1}`,
    () => {
      const prev = ex.sets.at(-1);
      ex.sets.push(newSet({ weight_kg: prev?.weight_kg || "" }));
      renderSets();
      refresh();
      table.lastElementChild.querySelector(".reps").focus();
    },
  );
  const duplicate=button("text-button","Duplicate set",`Duplicate last set of exercise ${index+1}`,()=>{
    const {weight_kg,reps}=ex.sets.at(-1);
    if(!weight_kg.trim() || !reps.trim()) return showLogError("Enter weight and reps before duplicating a set.");
    ex.sets.push(newSet({weight_kg,reps}));
    renderSets();
    refresh();
  });
  duplicate.hidden=add.hidden=!!editing?.row;
  detail.hidden=!!editing?.template;
  options.append(add,duplicate,detail);
  const notesLabel = make("label", "exercise-notes-label", "Notes (optional)"),
    notes = make("textarea", "exercise-notes");
  notes.rows = 2;
  notes.maxLength = 500;
  notes.value = ex.notes;
  notes.placeholder = "Technique, energy, or reminders";
  notes.oninput = () => {
    ex.notes = notes.value;
    saveDraft();
  };
  notesLabel.append(notes);
  card.classList.toggle("show-details", ex.showDetails);
  renderSets();
  card.append(
    heading,
    titleLabel,
    status,
    last,
    setHeader,
    table,
    options,
    notesLabel,
  );
  return card;
}
function renderWorkout() {
  const d = currentDraft();
  $("date").value = d.date;
  $("session").value = d.session;
  $("exercise-list").replaceChildren(...d.exercises.map(renderExercise));
  $("log-heading").textContent = editing ? "Edit recorded set" : "Your workout";
  $("submit-log").textContent = editing
    ? "Update set"
    : "Finish & save workout";
  $("cancel-edit").hidden = !editing;
  $("template-active").hidden = !!editing || !d.fromTemplate;
  $("add-exercise").hidden = !!editing?.row;
  $("templates").hidden=!!editing || !templates.length;
  $("template-option").hidden=!!editing;
  $("date").parentElement.hidden=!!editing?.template;
  $("session-label").textContent=editing?.template ? "Template name" : "Session name";
  $("draft-status").hidden = !!editing;
  $("log-help").textContent = editing
    ? "Save the updated set to your history. Your unfinished workout draft stays unchanged."
    : "Your draft saves automatically on this device. Finish to add all completed exercises to your training history. No upload needed.";
  showLogError("");
  if(editing?.template){
    $("log-heading").textContent="Edit template";
    $("submit-log").textContent="Save template";
    $("log-help").textContent="Rename or adjust your template. Your workout draft and history stay unchanged.";
  } else if(!editing && d.fromTemplate){
    $("log-help").textContent="Review the prefilled sets before finishing, or cancel the template above.";
  }
  if (!editing) saveDraft();
}
$("date").oninput = () => {
  currentDraft().date = $("date").value;
  showLogError("");
  saveDraft();
};
$("session").oninput = () => {
  currentDraft().session = $("session").value;
  showLogError("");
  saveDraft();
};
$("add-exercise").onclick = () => {
  currentDraft().exercises.push(newExercise());
  renderWorkout();
  $("exercise-list").lastElementChild.querySelector(".exercise-name").focus();
};
function editSet(row) {
  if(editing?.template && !confirm("Discard unsaved template edits?")) return;
  editing = { row, draft: newDraft(row.date, row.session) };
  editing.draft.exercises = [
    newExercise({
      name: row.exercise,
      notes: row.notes,
      showDetails: row.rpe != null || !!row.notes,
      sets: [
        newSet({
          id: row.id,
          weight_kg: String(row.weight_kg),
          reps: String(row.reps),
          rpe: row.rpe == null ? "" : String(row.rpe),
        }),
      ],
    }),
  ];
  renderWorkout();
  location.hash = "log";
}
$("cancel-edit").onclick = () => {
  const template=editing?.template;
  editing = null;
  renderWorkout();
  if(!template) location.hash = "history";
};
$("log-form").onsubmit = (e) => {
  e.preventDefault();
  showLogError("");
  try {
    const d = currentDraft();
    const normal = {
      ...d,
      exercises: d.exercises.map((ex) => ({
        ...ex,
        sets: ex.sets.map((s) => ({
          ...s,
          weight_kg: normalizeNumeric(s.weight_kg),
          reps: normalizeNumeric(s.reps),
          rpe: normalizeNumeric(s.rpe),
        })),
      })),
    };
    if(editing?.template){
      const item=fromWorkout(draftRows(normal,[]),normal.session,editing.template.id);
      saveTemplate(item,editing.template);
      editing=null;
      renderWorkout();
      notify("Template updated.");
      return;
    }
    const latest = currentRows();
    const additions = draftRows(normal, latest);
    const wasEdit = !!editing;
    if (wasEdit && additions.length !== 1)
      throw new Error("An edit must contain exactly one set.");
    const item=!wasEdit && $("keep-template").checked ? fromWorkout(additions,$("template-name").value) : null;
    if(item) checkedTemplates(item);
    if(!wasEdit && d.fromTemplate && !confirm(`Save all ${additions.length} listed sets as completed on ${d.date}? Remove skipped sets first.`)) return;
    commit(mergeRows(latest, additions));
    if(!wasEdit && d.fromTemplate) clearTemplateReturn(localStorage);
    let templateError="";
    if(item){
      try {saveTemplate(item);} catch(e){templateError=e.message;}
    }
    if(!wasEdit) clearTemplateOption();
    if (wasEdit) editing = null;
    else {
      draft = newDraft(dayISO());
      draftOK = true;
    }
    renderWorkout();
    notify(
      wasEdit
        ? "Set updated."
        : `Workout saved: ${additions.length} set${additions.length === 1 ? "" : "s"}. ${cloud?.active ? "Cloud sync runs automatically." : "Saved on this device; sign in to sync."}`,
    );
    if(item) notify(templateError ? "Workout saved. Template failed: "+templateError : `Workout saved: ${additions.length} sets. Template saved.`,!!templateError);
    location.hash = "history";
  } catch (err) {
    showLogError(err.message);
    $("log-error").scrollIntoView({ block: "nearest" });
  }
};
function deleteWorkout(key) {
  try {
    const current=currentRows();
    const matching=current.filter(r=>sessionKey(r)===key);
    if(!matching.length) {notify("This workout is already gone."); return;}
    const first=matching[0], exercises=new Set(matching.map(r=>exerciseKey(r.exercise))).size;
    const message=`Delete entire workout “${first.session}” on ${first.date}? This removes all ${matching.length} set${matching.length===1?"":"s"} across ${exercises} exercise${exercises===1?"":"s"}, including any hidden by search. This cannot be undone. It does not delete sleep logs or other workouts.`;
    if(!confirm(message)) return;
    const latest=currentRows(), confirmedIds=new Set(matching.map(r=>r.id));
    const newMatches=latest.filter(r=>sessionKey(r)===key);
    if(newMatches.some(r=>!confirmedIds.has(r.id))) {
      notify("This workout changed during confirmation. Review it and try again.",true);
      return;
    }
    commit(removeWorkout(latest,key));
    notify(`Workout deleted. ${newMatches.length} set${newMatches.length===1?"":"s"} removed.`);
  } catch(e) {notify(e.message,true);}
}
function renderHistory() {
  const search = $("history-search").value.toLowerCase(),
    all = [...rows]
      .sort(
        (a, b) =>
          b.date.localeCompare(a.date) || a.session.localeCompare(b.session),
      )
      .filter((r) =>
        `${r.date} ${r.session} ${r.exercise} ${r.notes}`
          .toLowerCase()
          .includes(search),
      );
  if (!all.length) {
    $("history-table").replaceChildren(
      empty(
        "No sets to display",
        search
          ? "Try a different search."
          : "Record your first workout to populate your log.",
      ),
    );
    return;
  }
  const workouts = new Map();
  for (const r of all) {
    const key = sessionKey(r);
    if (!workouts.has(key)) workouts.set(key, []);
    workouts.get(key).push(r);
  }
  const list = make("div", "history-list");
  for (const [key, sets] of workouts.entries()) {
    const session = make("article", "history-session");
    const h = make("div", "history-session-heading");
    const label = make("div");
    label.append(
      make("strong", "", sets[0].session),
      make("small", "", sets[0].date),
    );
    const total = rows.filter(r=>sessionKey(r)===key).length;
    const headerActions=make("div","history-workout-actions");
    const count=sets.length===total ? `${total} set${total===1?"":"s"}` : `${sets.length} of ${total} sets`;
    headerActions.append(make("span","badge",count),
      button("tiny save-template","Save as template",`Save ${sets[0].session} as template`,()=>saveHistoryTemplate(key)),
      button("tiny danger delete-workout","Delete workout",`Delete workout ${sets[0].session} on ${sets[0].date}`,()=>deleteWorkout(key)));
    h.append(label,headerActions);
    session.append(h);
    const groups = new Map();
    for (const r of sets) {
      const k = exerciseKey(r.exercise);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(r);
    }
    for (const xs of groups.values()) {
      const ex = make("section", "history-exercise");
      const title = make("div", "history-exercise-heading");
      title.append(
        make("h3", "", xs[0].exercise),
        make(
          "small",
          "",
          `${fmt(xs.reduce((n, r) => n + volume(r), 0))} kg volume`,
        ),
      );
      ex.append(title);
      for (const r of [...xs].sort((a, b) => a.set - b.set)) {
        const line = make("div", "history-set");
        const values = make("div", "history-set-values");
        values.append(
          make("span", "set-num", String(r.set)),
          make("strong", "", `${fmt(r.weight_kg)} kg`),
          make("span", "history-reps", `${r.reps} reps`),
          make("small", "history-rpe", r.rpe == null ? "" : `RPE ${r.rpe}`),
        );
        const actions = make("div", "history-set-actions");
        const edit = button(
          "tiny",
          "Edit",
          `Edit ${r.exercise} set ${r.set}`,
          () => editSet(r),
        );
        const del = button(
          "tiny danger",
          "Delete",
          `Delete ${r.exercise} set ${r.set}`,
          () => {
            if (!confirm(`Delete ${r.exercise} set ${r.set} on ${r.date}?`))
              return;
            try {
              commit(currentRows().filter((x) => x.id !== r.id));
              notify("Set deleted.");
            } catch (e) {
              notify(e.message, true);
            }
          },
        );
        actions.append(edit, del);
        line.append(values, actions);
        if (r.notes) line.append(make("small", "history-note", r.notes));
        ex.append(line);
      }
      session.append(ex);
    }
    list.append(session);
  }
  $("history-table").replaceChildren(list);
}
function renderStatus() {
  const text = make(
    "p",
    "muted",
    `${rows.length} raw set${rows.length === 1 ? "" : "s"} ${cloud?.active ? "in your private synced history." : "stored in this browser."}`,
  );
  $("storage-status").replaceChildren(text);
}
function renderAll() {
  updateExercises();
  renderDashboard();
  renderHistory();
  renderStatus();
}
$("period").onchange = renderDashboard;
$("chart-exercise").onchange = renderDashboard;
$("chart-metric").onchange = renderDashboard;
$("history-search").oninput = renderHistory;
function download(data, type, filename) {
  const blob = new Blob([data], { type }),
    url = URL.createObjectURL(blob),
    a = make("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
$("xlsx-export").onclick = () => {
  download(
    buildWorkbook(sortRows(rows), sleepRows),
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    `ironlog-raw-${dayISO()}.xlsx`,
  );
  notify("Excel workbook exported. Keep it as a separate backup.");
};
$("json-export").onclick = () => {
  download(
    JSON.stringify({ version: 1, rows }, null, 2),
    "application/json",
    `ironlog-backup-${dayISO()}.json`,
  );
  notify("JSON backup exported.");
};
async function importFile(e, kind) {
  const f = e.target.files?.[0];
  if (!f) return;
  try {
    const input =
      kind === "xlsx"
        ? await readWorkbook(await f.arrayBuffer())
        : JSON.parse(await f.text());
    const incoming = normalizeRows(
      kind === "xlsx" ? input : input.version === 1 ? input.rows : null,
    );
    if (!incoming.length) {
      notify("No training sets found in the selected file.");
      return;
    }
    if (
      !confirm(
        `Merge ${incoming.length} validated set(s) from ${f.name}? Matching IDs will be updated.`,
      )
    )
      return;
    commit(mergeRows(rows, incoming));
    notify(`${incoming.length} sets imported and merged.`);
  } catch (err) {
    notify(`Import failed: ${err.message}`, true);
  } finally {
    e.target.value = "";
  }
}
$("xlsx-import").onchange = (e) => importFile(e, "xlsx");
$("json-import").onchange = (e) => importFile(e, "json");
try {showTemplates(readTemplates());} catch {notify("Unreadable templates kept on this device.",true);}
renderAll();
renderWorkout();
window.addEventListener("hashchange",sleepTracker.refreshDate);
window.addEventListener("focus",sleepTracker.refreshDate);
show();
window.addEventListener("storage", (event) => {
  cloud?.refreshFromStorage(event);
  templateCloud?.refreshFromStorage(event);
  if(!templateCloud?.active && event.key===templateKey) showTemplates(readTemplates());
  sleepCloud?.refreshFromStorage(event);
  if (!sleepCloud?.active && event.key === SLEEP_STORAGE_KEY) {
    try {updateSleepRows(readSleep());} catch(e){notify(e.message,true);}
  }
  if (!cloud?.active && event.key === "ironlog.v1") {
    try {
      rows = readStore(localStorage);
      renderAll();
    } catch (e) {
      notify("Could not refresh local data.", true);
    }
  }
});

// Cloud startup is independent of the local workout log. A network failure never blocks local data entry.
cloud = new CloudSync({
  storage: localStorage,
  guestRows: () => {
    try {
      return readStore(localStorage);
    } catch {
      return [];
    }
  },
  onRows: (next) => {
    rows = next;
    renderAll();
  },
  onStatus: (state) => {
    $("cloud-status").textContent = state.message;
    $("cloud-strip").dataset.status = state.kind;
    $("cloud-login").hidden = state.signedIn;
    $("cloud-login").disabled = !state.ready;
    $("cloud-logout").hidden = !state.signedIn;
  },
});
sleepCloud = new CloudSync({
  storage: localStorage, model: sleepModel, collectionName: "sleep",
  guestRows: () => { try {return readSleep();} catch {return [];} },
  onRows: (next) => updateSleepRows(next),
  onStatus: (state) => {
    const account = sleepCloud?.user?.uid || null;
    if(lastSleepAccount !== account) {sleepTracker.reset(); lastSleepAccount=account;}
    $("sleep-sync-status").textContent=state.message;
    $("sleep-sync-status").dataset.status=state.kind;
  }
});
templateCloud=new CloudSync({
  storage:localStorage,model:templateModel,collectionName:"templates",
  guestRows:()=>{try{return readTemplates();}catch{return [];}},
  onRows:showTemplates,
  onStatus:state=>{
    $("template-status").textContent=["local","synced"].includes(state.kind) ? "" : "Templates · "+state.message;
  }
});
$("cloud-login").onclick = () => cloud.login();
$("cloud-logout").onclick = async () => {
  try {
    templateCloud.checkLogout();
    sleepCloud.checkLogout();
    const account = cloud.user?.uid;
    await cloud.logout();
    if(account) {
      sleepCloud.clearCache(account);
      templateCloud.clearCache(account);
      if(editing?.template){editing=null;renderWorkout();}
    }
  } catch (e) {
    notify(e.message, true);
  }
};
window.addEventListener("online", () => {cloud.reconnect();sleepCloud.reconnect();templateCloud.reconnect();});
window.addEventListener("offline", () => {cloud.reportSync();sleepCloud.reportSync();templateCloud.reportSync();});
if (globalThis.__IRONLOG_TEST_LOCAL_ONLY__ !== true) {cloud.start();sleepCloud.start();templateCloud.start();}
