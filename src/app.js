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
} from "./model.js";
import { buildWorkbook, readWorkbook } from "./xlsx.js";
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
} from "./draft.js";
import { CloudSync } from "./cloud.js?v=1.3.0";
import { createSyncModel } from "./sync-model.js?v=1.3.0";
import { SLEEP_STORAGE_KEY, normalizeSleepRows, validateSleep, serializeSleep, deserializeSleep, upsertSleep, deleteSleep } from "./sleep-model.js";
import { mountSleepTracker } from "./sleep-ui.js";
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
let cloud = null, sleepCloud = null;
const sleepModel = createSyncModel({normalizeRows:normalizeSleepRows,validate:validateSleep,keyPrefix:"ironlog.sleep.cloud.v1"});
const readSleep = () => deserializeSleep(localStorage.getItem(SLEEP_STORAGE_KEY));
function currentSleep() { return sleepCloud?.active ? sleepCloud.currentRows() : readSleep(); }
function commitSleep(next) {
  if (sleepCloud?.commit(next)) return;
  localStorage.setItem(SLEEP_STORAGE_KEY,serializeSleep(next));
  sleepTracker.setRows(next);
}
const sleepTracker = mountSleepTracker($("sleep-content"), {
  onSave: row => commitSleep(upsertSleep(currentSleep(),row)),
  onDelete: id => commitSleep(deleteSleep(currentSleep(),id)),
});
try { sleepTracker.setRows(readSleep()); } catch(e) { setTimeout(()=>notify("Sleep history could not be opened; existing data kept.",true),0); }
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
    "Track the work. See the progress.",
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
function renderDashboard() {
  const selected = filterPeriod(rows, $("period").value);
  renderStats(selected);
  const metric = $("chart-metric").value;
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
  remove.hidden = !!editing;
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
      del.disabled = ex.sets.length === 1 || !!editing;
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
  add.hidden = !!editing;
  options.append(add, detail);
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
  $("add-exercise").hidden = !!editing;
  $("draft-status").hidden = !!editing;
  $("log-help").textContent = editing
    ? "Save the updated set to your history. Your unfinished workout draft stays unchanged."
    : "Your draft saves automatically on this device. Finish to add all completed exercises to your training history. No upload needed.";
  showLogError("");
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
  draft.exercises.push(newExercise());
  renderWorkout();
  $("exercise-list").lastElementChild.querySelector(".exercise-name").focus();
};
function editSet(row) {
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
  editing = null;
  renderWorkout();
  location.hash = "history";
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
    const latest = currentRows();
    const additions = draftRows(normal, latest);
    const wasEdit = !!editing;
    if (wasEdit && additions.length !== 1)
      throw new Error("An edit must contain exactly one set.");
    commit(mergeRows(latest, additions));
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
    location.hash = "history";
  } catch (err) {
    showLogError(err.message);
    $("log-error").scrollIntoView({ block: "nearest" });
  }
};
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
  for (const sets of workouts.values()) {
    const session = make("article", "history-session");
    const h = make("div", "history-session-heading");
    const label = make("div");
    label.append(
      make("strong", "", sets[0].session),
      make("small", "", sets[0].date),
    );
    h.append(label, make("span", "badge", `${sets.length} sets`));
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
    buildWorkbook(sortRows(rows)),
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
renderAll();
renderWorkout();
show();
window.addEventListener("storage", (event) => {
  cloud?.refreshFromStorage(event);
  sleepCloud?.refreshFromStorage(event);
  if (!sleepCloud?.active && event.key === SLEEP_STORAGE_KEY) {
    try {sleepTracker.setRows(readSleep());} catch(e){notify(e.message,true);}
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
  onRows: (next) => sleepTracker.setRows(next),
  onStatus: (state) => {
    const account = sleepCloud?.user?.uid || null;
    if(lastSleepAccount !== account) {sleepTracker.reset(); lastSleepAccount=account;}
    $("sleep-sync-status").textContent=state.message;
    $("sleep-sync-status").dataset.status=state.kind;
  }
});
$("cloud-login").onclick = () => cloud.login();
$("cloud-logout").onclick = async () => {
  try {
    sleepCloud.checkLogout();
    const account = cloud.user?.uid;
    await cloud.logout();
    if(account) sleepCloud.clearCache(account);
  } catch (e) {
    notify(e.message, true);
  }
};
window.addEventListener("online", () => {cloud.reconnect();sleepCloud.reconnect();});
window.addEventListener("offline", () => {cloud.reportSync();sleepCloud.reportSync();});
if (globalThis.__IRONLOG_TEST_LOCAL_ONLY__ !== true) {cloud.start();sleepCloud.start();}
