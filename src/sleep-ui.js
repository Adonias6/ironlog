import {localDate,validateSleep,normalizeSleepRows,sleepTrend,formatSleepDuration} from "./sleep-model.js?v=1.5.0";

export function mountSleepTracker(root, {onSave, onDelete, onError = () => {}}) {
  if (!root || typeof onSave !== "function" || typeof onDelete !== "function")
    throw new Error("Sleep tracker requires an element and save/delete callbacks.");
  let rows = [], editing = null, busy = false, disposed = false;
  root.classList.add("sleep-tracker");
  root.innerHTML = `
    <div class="sleep-grid">
      <article class="card sleep-card">
        <div class="eyebrow">RECOVERY / LOG</div>
        <h2>Log sleep</h2>
        <p class="sleep-muted">Record the date you woke up. Overnight bedtimes are handled automatically.</p>
        <form class="sleep-form" autocomplete="off">
          <label>Date of waking<input name="date" type="date" required></label>
          <div class="sleep-times">
            <label>Bedtime<input type="time" name="bedtime" required></label>
            <label>Wake time<input type="time" name="wakeTime" required></label>
          </div>
          <label>Sleep quality<select name="quality" required>
            <option value="1">1 – Very poor</option><option value="2">2 – Poor</option>
            <option value="3" selected>3 – Okay</option><option value="4">4 – Good</option>
            <option value="5">5 – Excellent</option>
          </select></label>
          <label>Morning headache (optional)
            <select name="headache">
              <option value="">Not recorded</option><option value="yes">Yes</option><option value="no">No</option>
            </select>
          </label>
          <div class="severity-field" hidden>
            <label>Severity (1–10)<select name="severity">
              <option value="">Choose severity</option>
              ${Array.from({length:10}, (_,i) => `<option>${i+1}</option>`).join("")}
            </select></label>
          </div>
          <label>Notes (optional)<textarea name="notes" rows="2" maxlength="500" placeholder="How did you sleep?"></textarea></label>
          <p class="sleep-duration" aria-live="polite">Time in bed: —</p>
          <div class="sleep-actions">
            <button type="submit" class="button primary sleep-submit">Save sleep</button>
            <button type="button" class="button secondary sleep-cancel" hidden>Cancel edit</button>
          </div>
          <p class="sleep-status" role="status" aria-live="polite"></p>
        </form>
      </article>
      <article class="card sleep-card">
        <div class="eyebrow">RECOVERY / TREND</div>
        <h2>Last 7 days</h2>
        <div class="sleep-stats">
          <div><small>Average duration</small><strong class="sleep-avg">—</strong></div>
          <div><small>Average quality</small><strong class="sleep-quality">—</strong></div>
        </div>
        <p class="sleep-muted headache-frequency"></p>
        <div class="sleep-chart" role="list" aria-label="Sleep duration by waking date"></div>
        <p class="sleep-muted sleep-count"></p>
        <p class="sleep-muted">Duration is estimated from your logged clock times, not measured sleep.</p>
      </article>
    </div>
    <article class="card sleep-card sleep-recent">
      <div class="eyebrow">RECOVERY / HISTORY</div>
      <h2>Recent sleep logs</h2>
      <div class="sleep-history"></div>
    </article>`;
  const q = selector => root.querySelector(selector);
  const form=q(".sleep-form"), fields=form.elements, submit=q(".sleep-submit"), cancel=q(".sleep-cancel");
  const status=q(".sleep-status"), history=q(".sleep-history"), chart=q(".sleep-chart");
  const mk=(tag,cls,text) => {const e=document.createElement(tag); if(cls)e.className=cls; if(text!=null)e.textContent=text; return e;};
  const getInput=()=>({date:fields.date.value,bedtime:fields.bedtime.value,wakeTime:fields.wakeTime.value,quality:fields.quality.value,notes:fields.notes.value});
  const say = (message, failed=false) => {status.textContent=message; status.classList.toggle("sleep-error",failed);};
  function showDuration(){
    let duration="—";
    try{duration=formatSleepDuration(validateSleep(getInput()).durationMinutes);}catch{}
    q(".sleep-duration").textContent="Time in bed: " + duration;
  }
  function showSeverity(){
    const yes = fields.headache.value === "yes";
    q(".severity-field").hidden = !yes;
    fields.severity.required = yes;
    if (!yes) fields.severity.value = "";
  }
  fields.headache.onchange = showSeverity;
  function applyBusy(){
    showSeverity();
    submit.disabled=busy;
    cancel.disabled=busy;
    for(const button of history.querySelectorAll("button")) button.disabled=busy;
    fields.date.disabled=busy||editing!==null;
    for(const name of ["bedtime","wakeTime","quality","notes","headache","severity"]) fields[name].disabled=busy;
  }
  // The bottom nav can grow with text size, locale and the iOS safe area.
  // Release the sticky bar as Notes enters its path. The normal form order
  // then puts Save below the textarea, without blocking taps or the caret.
  const actions=q(".sleep-actions"), notes=fields.notes.parentElement;
  const nav=document.querySelector(".sidebar");
  const phone=window.matchMedia("(max-width:700px)");
  function placeActions(){
    if(!phone.matches || !nav || !form.offsetWidth){
      actions.classList.remove("in-flow");
      return;
    }
    const navTop=nav.getBoundingClientRect().top;
    const bounds=notes.getBoundingClientRect();
    const bottom=navTop-4;
    actions.style.setProperty("--nav-clearance", (window.innerHeight-bottom)+"px");
    actions.classList.toggle("in-flow", bounds.top < bottom && bounds.bottom > bottom-actions.offsetHeight);
  }
  const sizes=new ResizeObserver(placeActions);
  for(const element of [form,actions,nav,notes]) if(element) sizes.observe(element);
  window.addEventListener("scroll",placeActions,{passive:true});
  window.addEventListener("resize",placeActions);
  let touched=false;
  function suggestTimes(){
    if (editing || touched) return;
    fields.bedtime.value=rows[0]?.bedtime ?? "";
    fields.wakeTime.value=rows[0]?.wakeTime ?? "";
    showDuration();
  }
  form.addEventListener("input", () => { touched=true; });
  function reset(){
    editing=null;
    form.reset();fields.date.value=localDate();fields.date.max=localDate();
    touched=false;
    suggestTimes();
    submit.textContent="Save sleep";cancel.hidden=true;
    say("");showDuration();applyBusy();
  }
  function edit(row){
    if(busy)return;
    editing=row.date;
    fields.date.value=row.date;fields.bedtime.value=row.bedtime;fields.wakeTime.value=row.wakeTime;
    fields.headache.value=row.headache == null ? "" : row.headache ? "yes" : "no";
    fields.severity.value=row.severity ?? "";
    fields.quality.value=String(row.quality);fields.notes.value=row.notes;
    submit.textContent="Update sleep";cancel.hidden=false;say("");showDuration();applyBusy();
    form.scrollIntoView({block:"start"});fields.bedtime.focus({preventScroll:true});
  }
  async function remove(row){
    if(busy||!window.confirm(`Delete sleep log for ${row.date}?`))return;
    busy=true;applyBusy();say("");
    try{await onDelete(row.id);if(disposed)return;if(editing===row.date)reset();say("Sleep log deleted.");}
    catch(e){if(!disposed){say(e?.message||"Unable to delete sleep.",true);onError(e);}}
    finally{busy=false;if(!disposed)applyBusy();}
  }
  function render(){
    const t=sleepTrend(rows);
    q(".sleep-avg").textContent=formatSleepDuration(t.averageMinutes);
    q(".sleep-quality").textContent=t.averageQuality===null?"—":`${t.averageQuality.toFixed(1)} / 5`;
    q(".sleep-count").textContent=`${t.loggedCount} of 7 days logged. Missing days are excluded from averages.`;
    q(".headache-frequency").textContent = t.answeredCount
      ? `Morning headaches · ${t.headacheCount}/${t.answeredCount} answered (${Math.round(100*t.headacheCount/t.answeredCount)}%)`
      : "Morning headaches · 0 answered";
    chart.replaceChildren();
    for(const d of t.days){
      const col=mk("div","sleep-day");col.setAttribute("role","listitem");
      const value=d.durationMinutes===null?"—":formatSleepDuration(d.durationMinutes);
      col.setAttribute("aria-label",`${d.date}: ${value}`);
      const label=mk("span","sleep-chart-value",value), track=mk("div","sleep-track"), bar=mk("div","sleep-bar");
      const limit=Math.max(12*60,...t.days.map(x=>x.durationMinutes??0));
      if(d.durationMinutes!==null){bar.style.height=`${100*d.durationMinutes/limit}%`;track.append(bar);}
      else track.classList.add("sleep-missing");
      const date=mk("span","sleep-chart-date",d.date.slice(5).replace("-","/"));
      col.append(label,track,date);chart.append(col);
    }
    history.replaceChildren();
    if(!rows.length)history.append(mk("p","sleep-muted","No sleep logs yet. Add your first night above."));
    for(const row of rows.slice(0,30)){
      const item=mk("div","sleep-record"), info=mk("div","sleep-record-info"), actions=mk("div","sleep-row-actions");
      info.append(mk("strong",null,row.date),mk("span","sleep-muted",`${row.bedtime}–${row.wakeTime} · ${formatSleepDuration(row.durationMinutes)} · Quality ${row.quality}/5`));
      if(row.headache != null) info.append(mk("span","sleep-muted",
        row.headache ? `Morning headache · ${row.severity}/10` : "No morning headache"));
      if(row.notes)info.append(mk("p","sleep-notes",row.notes));
      const editButton=mk("button","button secondary","Edit");editButton.type="button";editButton.setAttribute("aria-label",`Edit sleep ${row.date}`);editButton.onclick=()=>edit(row);
      const delButton=mk("button","button secondary","Delete");delButton.type="button";delButton.setAttribute("aria-label",`Delete sleep ${row.date}`);delButton.onclick=()=>remove(row);
      actions.append(editButton,delButton);item.append(info,actions);history.append(item);
    }
    applyBusy();
  }
  async function save(e){
    e.preventDefault();if(busy)return;
    let row;
    try{row=validateSleep({
      ...getInput(),
      headache: fields.headache.value ? fields.headache.value === "yes" : undefined,
      severity: Number(fields.severity.value)
    });if(row.date>localDate())throw new Error("Waking date cannot be in the future.");}
    catch(e){say(e.message,true);return;}
    if(!editing&&rows.some(r=>r.date===row.date)){say("That date already has a log. Edit it in the history below.",true);return;}
    busy=true;applyBusy();say("Saving…");
    try{await onSave(row);if(disposed)return;reset();say("Sleep saved.");}
    catch(e){if(!disposed){say(e?.message||"Unable to save sleep.",true);onError(e);}}
    finally{busy=false;if(!disposed)applyBusy();}
  }
  form.addEventListener("input",showDuration);
  form.addEventListener("submit",save);
  cancel.addEventListener("click",reset);
  reset();render();
  return {
    setRows(next){if(disposed)return;rows=normalizeSleepRows(next);if(editing&&!rows.some(r=>r.date===editing))reset();suggestTimes();render();},
    refreshDate(){
      if(!editing && !touched) fields.date.value=localDate();
      fields.date.max=localDate();
    },
    reset,
    destroy(){
      sizes.disconnect();
      window.removeEventListener("scroll",placeActions);
      window.removeEventListener("resize",placeActions);
      disposed=true;form.removeEventListener("input",showDuration);form.removeEventListener("submit",save);cancel.removeEventListener("click",reset);root.replaceChildren();}
  };
}
