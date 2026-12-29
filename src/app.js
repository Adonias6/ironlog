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
  uid,
} from "./model.js";
import { buildWorkbook, readWorkbook } from "./xlsx.js";
const $ = (id) => document.getElementById(id);
const fmt = (n) =>
  new Intl.NumberFormat("en-DK", { maximumFractionDigits: 1 }).format(n);
const compact = (n) =>
  new Intl.NumberFormat("en", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(n);
let rows = [],
  editing = null,
  storeOK = true;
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
function commit(next) {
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
function numInput(cls, aria, min, max, step, value, required = true) {
  const el = make("input", cls);
  el.type = "number";
  el.min = min;
  el.max = max;
  el.step = step;
  el.inputMode = step === "1" ? "numeric" : "decimal";
  el.required = required;
  el.setAttribute("aria-label", aria);
  el.value = value ?? "";
  el.placeholder = required ? (cls === "weight" ? "0" : "8") : "—";
  return el;
}
function renumber() {
  const all = [...$("sets").children];
  all.forEach((row, i) => {
    row.querySelector("span").textContent = i + 1;
    row.querySelector(".remove-set").disabled = all.length === 1;
    row
      .querySelector(".weight")
      .setAttribute("aria-label", `Set ${i + 1} weight kg`);
    row.querySelector(".reps").setAttribute("aria-label", `Set ${i + 1} reps`);
    row.querySelector(".rpe").setAttribute("aria-label", `Set ${i + 1} RPE`);
    row
      .querySelector("button")
      .setAttribute("aria-label", `Remove set ${i + 1}`);
  });
}
function addSet(data = {}) {
  const row = make("div", "set-row"),
    remove = make("button", "remove-set", "×");
  remove.type = "button";
  remove.onclick = () => {
    row.remove();
    renumber();
  };
  row.append(
    make("span", "", String($("sets").children.length + 1)),
    numInput("weight", "Weight", "0", "10000", "0.01", data.weight_kg),
    numInput("reps", "Reps", "1", "1000", "1", data.reps),
    numInput("rpe", "RPE", "1", "10", "0.5", data.rpe, false),
    remove,
  );
  $("sets").append(row);
  renumber();
}
function resetForm(keepSession = true) {
  editing = null;
  $("log-heading").textContent = "Log your lifts";
  $("submit-log").textContent = "Save sets";
  $("cancel-edit").hidden = true;
  if (!keepSession) {
    $("date").value = dayISO();
    $("session").value = "";
  }
  $("exercise").value = "";
  $("notes").value = "";
  $("sets").replaceChildren();
  addSet();
}
function editSet(row) {
  editing = row;
  $("log-heading").textContent = "Edit recorded set";
  $("submit-log").textContent = "Update set";
  $("cancel-edit").hidden = false;
  $("date").value = row.date;
  $("session").value = row.session;
  $("exercise").value = row.exercise;
  $("notes").value = row.notes;
  $("sets").replaceChildren();
  addSet(row);
  location.hash = "log";
}
$("add-set").onclick = () => {
  if (editing) {
    notify("Save your edit before adding a new set.", true);
    return;
  }
  const last = $("sets").lastElementChild;
  addSet({
    weight_kg: last?.querySelector(".weight").value,
    reps: last?.querySelector(".reps").value,
    rpe: last?.querySelector(".rpe").value,
  });
};
$("cancel-edit").onclick = () => {
  resetForm();
  location.hash = "history";
};
$("log-form").onsubmit = (e) => {
  e.preventDefault();
  try {
    const base = {
      date: $("date").value,
      session: $("session").value.trim() || "Workout",
      exercise: $("exercise").value,
      notes: $("notes").value,
    };
    const existing = rows.filter((r) => groupKey(r) === groupKey(base));
    const start = existing.length ? Math.max(...existing.map((r) => r.set)) : 0;
    const additions = [...$("sets").children].map((r, i) =>
      validate({
        ...base,
        id: editing?.id || uid(),
        set: editing
          ? groupKey(editing) === groupKey(base)
            ? editing.set
            : start + 1
          : start + i + 1,
        weight_kg: r.querySelector(".weight").value,
        reps: r.querySelector(".reps").value,
        rpe: r.querySelector(".rpe").value,
      }),
    );
    const edit = !!editing;
    commit([
      ...rows.filter((r) => !editing || r.id !== editing.id),
      ...additions,
    ]);
    resetForm();
    notify(
      edit
        ? "Set updated."
        : `${additions.length} set${additions.length === 1 ? "" : "s"} saved. Log your next exercise or view the dashboard.`,
    );
    if (edit) location.hash = "history";
    else $("exercise").focus();
  } catch (e) {
    notify(e.message, true);
  }
};
function renderHistory() {
  const search = $("history-search").value.toLowerCase(),
    all = sortRows(rows).filter((r) =>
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
  const wrap = make("div", "table-wrap"),
    table = make("table"),
    head = make("thead"),
    header = make("tr"),
    body = make("tbody");
  [
    "Date",
    "Session",
    "Exercise",
    "Set",
    "kg",
    "Reps",
    "RPE",
    "Notes",
    "Actions",
  ].forEach((x) => header.append(make("th", "", x)));
  head.append(header);
  all.forEach((r) => {
    const tr = make("tr");
    [
      r.date,
      r.session,
      r.exercise,
      r.set,
      fmt(r.weight_kg),
      r.reps,
      r.rpe ?? "—",
      r.notes || "—",
    ].forEach((x) => tr.append(make("td", "", String(x))));
    const td = make("td"),
      edit = make("button", "tiny", "Edit"),
      del = make("button", "tiny danger", "Delete");
    edit.onclick = () => editSet(r);
    del.onclick = () => {
      if (!confirm(`Delete ${r.exercise} set ${r.set} on ${r.date}?`)) return;
      try {
        commit(rows.filter((x) => x.id !== r.id));
        notify("Set deleted.");
      } catch (e) {
        notify(e.message, true);
      }
    };
    td.append(edit, del);
    tr.append(td);
    body.append(tr);
  });
  table.append(head, body);
  wrap.append(table);
  $("history-table").replaceChildren(wrap);
}
function renderStatus() {
  const text = make(
    "p",
    "muted",
    `${rows.length} raw set${rows.length === 1 ? "" : "s"} stored in this browser.`,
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
resetForm(false);
renderAll();
show();
