// Luke's Calendar — front end
const $ = (s) => document.querySelector(s);
const uid = () => Math.random().toString(36).slice(2, 10);

// ---------- dates ----------
const pad = (n) => String(n).padStart(2, "0");
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromIso = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const todayIso = () => iso(new Date());
const daysBetween = (a, b) => Math.round((fromIso(b) - fromIso(a)) / 86400000);
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function fmtTime(t) {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  const ap = h >= 12 ? "pm" : "am";
  const hh = h % 12 || 12;
  return m ? `${hh}:${pad(m)}${ap}` : `${hh}${ap}`;
}
function relDay(dateIso) {
  const diff = daysBetween(todayIso(), dateIso);
  if (diff === 0) return "today";
  if (diff === 1) return "tomorrow";
  if (diff === -1) return "yesterday";
  const d = fromIso(dateIso);
  if (diff > 1 && diff < 7) return WEEKDAYS[d.getDay()];
  return `${WEEKDAYS[d.getDay()].slice(0, 3)} ${MONTHS[d.getMonth()].slice(0, 3)} ${d.getDate()}`;
}

// ---------- subject colors (forest palette) ----------
const SUBJECT_COLORS = ["#9cc06e", "#f3c45a", "#e07a6a", "#7cc4c9", "#c7a2e0", "#e8a05c", "#b7d36a", "#8fb3e8"];
function subjectColor(name) {
  if (!name) return "#9cc06e";
  let h = 0;
  for (const c of name.toLowerCase()) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return SUBJECT_COLORS[h % SUBJECT_COLORS.length];
}

// ---------- state ----------
let state = { events: [], homework: [], subjects: [] };
let selected = todayIso();
let viewMonth = new Date(); viewMonth.setDate(1);
const freshIds = new Set();
const DATA_KEY = "lukes-calendar-data";
const KEY_KEY = "lukes-anthropic-key";

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } },
};

function normalize(data) {
  return {
    events: Array.isArray(data?.events) ? data.events : [],
    homework: Array.isArray(data?.homework) ? data.homework : [],
    subjects: Array.isArray(data?.subjects) ? data.subjects : [],
    sgyHidden: Array.isArray(data?.sgyHidden) ? data.sgyHidden : [],
  };
}
function load() {
  try { state = normalize(JSON.parse(store.get(DATA_KEY) || "{}")); }
  catch { state = normalize({}); }
  render();
  mirror();
}
function save() {
  if (!store.set(DATA_KEY, JSON.stringify(state))) toast("Couldn't save. Your browser may be in private mode.");
  mirror();
}
// the service worker can't read localStorage, so it gets its own copy for the 10am briefing
function mirror() { self.Briefing?.save({ events: state.events, homework: state.homework }).catch(() => {}); }
function rememberSubject(s) {
  if (s && !state.subjects.some((x) => x.toLowerCase() === s.toLowerCase())) state.subjects.push(s);
}

// ---------- render ----------
function render() {
  renderHeader();
  renderGlance();
  renderMonth();
  renderDay();
  renderHomework();
  freshIds.clear();
}

function renderHeader() {
  const now = new Date();
  const h = now.getHours();
  $("#greeting").textContent = h < 5 ? "Up late, Luke" : h < 12 ? "Good morning, Luke" : h < 18 ? "Good afternoon, Luke" : "Good evening, Luke";
  const t = todayIso();
  const evToday = state.events.filter((e) => e.date === t).length;
  const open = state.homework.filter((x) => !x.done);
  const late = open.filter((x) => x.due < t).length;
  const week = open.filter((x) => x.due >= t && daysBetween(t, x.due) < 7).length;
  const bits = [];
  bits.push(`${WEEKDAYS[now.getDay()]}, ${MONTHS[now.getMonth()]} ${now.getDate()}.`);
  if (evToday) bits.push(`<strong>${evToday} ${evToday === 1 ? "thing" : "things"}</strong> on today.`);
  if (week) bits.push(`${week} ${week === 1 ? "assignment" : "assignments"} due this week.`);
  if (late) bits.push(`<strong>${late} overdue.</strong>`);
  if (!evToday && !week && !late) bits.push("Nothing due — clear skies.");
  $("#todayLine").innerHTML = bits.join(" ");
  $("#hwCount").textContent = open.length || "";
}

// ---------- living sky ----------
function skyPhase(d = new Date()) {
  const h = d.getHours() + d.getMinutes() / 60;
  if (h >= 5.5 && h < 8) return "dawn";
  if (h >= 8 && h < 17) return "day";
  if (h >= 17 && h < 20) return "golden";
  return "night";
}
function paintSky() {
  const forced = new URLSearchParams(location.search).get("sky");
  document.documentElement.dataset.sky = forced || skyPhase();
}

// ---------- at a glance ----------
const minsOf = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
const nowMins = () => { const n = new Date(); return n.getHours() * 60 + n.getMinutes(); };
function untilText(mins) {
  if (mins < 1) return "now";
  if (mins < 60) return `in ${mins} min`;
  const h = Math.floor(mins / 60), m = mins % 60;
  return m ? `in ${h} h ${m} min` : `in ${h} h`;
}
function eventEnd(e) { return e.endTime ? minsOf(e.endTime) : e.startTime ? minsOf(e.startTime) + 60 : 24 * 60; }
function nextEvent() {
  const t = todayIso(), n = nowMins();
  const upcoming = state.events
    .filter((e) => e.date > t || (e.date === t && (e.startTime ? eventEnd(e) > n : true)))
    .sort((a, b) => (a.date + (a.startTime || "00:00")).localeCompare(b.date + (b.startTime || "00:00")));
  return upcoming[0] || null;
}
function weekBounds() {
  const now = new Date();
  const mon = addDays(now, -((now.getDay() + 6) % 7));
  return [iso(mon), iso(addDays(mon, 6))];
}
function renderGlance() {
  const card = $("#nextCard"), e = nextEvent();
  card.classList.toggle("empty", !e);
  if (!e) {
    $("#nextTitle").textContent = "Nothing scheduled";
    $("#nextWhen").textContent = "Free and clear. Tap to add something.";
  } else {
    $("#nextTitle").textContent = e.title;
    const t = todayIso(), n = nowMins();
    let when;
    if (e.date === t && e.startTime && minsOf(e.startTime) <= n) when = `<b>Happening now</b>${e.endTime ? ", until " + fmtTime(e.endTime) : ""}`;
    else if (e.date === t && e.startTime) when = `At ${fmtTime(e.startTime)}, <b>${untilText(minsOf(e.startTime) - n)}</b>`;
    else if (e.date === t) when = "<b>Today</b>, all day";
    else when = `${relDay(e.date)[0].toUpperCase() + relDay(e.date).slice(1)}${e.startTime ? " at " + fmtTime(e.startTime) : ""}`;
    $("#nextWhen").innerHTML = when;
  }
  card.dataset.date = e?.date || "";
  const [a, b] = weekBounds();
  const week = state.homework.filter((x) => x.due >= a && x.due <= b);
  const done = week.filter((x) => x.done).length;
  const pct = week.length ? Math.round((done / week.length) * 100) : 0;
  $("#ringFill").style.strokeDasharray = `${week.length ? Math.max(pct, 2) : 0} 100`;
  $("#ringPct").textContent = week.length ? `${done}/${week.length}` : "—";
  $("#ringSub").textContent = !week.length ? "no homework this week" : pct === 100 ? "all done this week" : "homework done this week";
  $("#ringCard").classList.toggle("complete", week.length > 0 && pct === 100);
  $("#ringCard").setAttribute("aria-label", week.length ? `${done} of ${week.length} homework done this week` : "No homework this week");
}

function itemsOn(dateIso) {
  const ev = state.events.filter((e) => e.date === dateIso).sort((a, b) => (a.startTime || "99").localeCompare(b.startTime || "99"));
  const hw = state.homework.filter((x) => x.due === dateIso);
  return { ev, hw };
}

function renderMonth() {
  const y = viewMonth.getFullYear(), m = viewMonth.getMonth();
  $("#monthTitle").innerHTML = `${MONTHS[m]} <span>${y}</span>`;
  const first = new Date(y, m, 1);
  const start = addDays(first, -((first.getDay() + 6) % 7));
  const grid = $("#monthGrid");
  grid.innerHTML = "";
  const t = todayIso();
  for (let i = 0; i < 42; i++) {
    const d = addDays(start, i);
    const di = iso(d);
    if (i === 35 && d.getMonth() !== m) break; // drop an all-next-month last row
    const { ev, hw } = itemsOn(di);
    const cell = document.createElement("button");
    cell.className = "cell" + (d.getMonth() !== m ? " other" : "") + (di === t ? " today" : "") + (di === selected ? " selected" : "");
    cell.setAttribute("role", "gridcell");
    cell.setAttribute("aria-label", `${WEEKDAYS[d.getDay()]} ${MONTHS[d.getMonth()]} ${d.getDate()}, ${ev.length} events, ${hw.length} homework`);
    const chips = [...ev.map((e) => `<span class="chip">${esc(e.title)}</span>`), ...hw.filter((x) => !x.done).map((x) => `<span class="chip hw">${esc(x.title)}</span>`)];
    const shown = chips.slice(0, 2);
    if (chips.length > 2) shown.push(`<span class="chip more">+${chips.length - 2} more</span>`);
    const dots = [...ev.slice(0, 3).map(() => "<i></i>"), ...hw.filter((x) => !x.done).slice(0, 2).map(() => '<i class="hw"></i>')].join("");
    cell.innerHTML = `<span class="num">${d.getDate()}</span><span class="chips">${shown.join("")}</span><span class="dots">${dots}</span>`;
    cell.addEventListener("click", () => {
      selected = di;
      if (d.getMonth() !== m) { viewMonth = new Date(d.getFullYear(), d.getMonth(), 1); }
      renderMonth(); renderDay(); stagger($("#dayList"));
    });
    cell.addEventListener("dblclick", () => openEventDialog(null, di));
    grid.appendChild(cell);
  }
}

const LEAF_SVG = `<svg viewBox="0 0 64 64"><path d="M14 50C14 26 30 12 52 12c0 24-14 38-38 38z"/><path d="M14 50L38 26"/></svg>`;

function renderDay() {
  const d = fromIso(selected);
  const rel = relDay(selected);
  $("#dayWeekday").textContent = ["today", "tomorrow", "yesterday"].includes(rel) ? rel[0].toUpperCase() + rel.slice(1) : WEEKDAYS[d.getDay()];
  $("#dayDate").textContent = `${MONTHS[d.getMonth()]} ${d.getDate()}`;
  const { ev, hw } = itemsOn(selected);
  const list = $("#dayList");
  list.innerHTML = "";
  if (!ev.length && !hw.length) {
    list.innerHTML = `<div class="empty">${LEAF_SVG}<p>Nothing planned.</p><small>Add an event, or tap the glass orb and say what's coming up.</small></div>`;
    return;
  }
  if (ev.length) {
    list.insertAdjacentHTML("beforeend", `<p class="group-label">Schedule</p>`);
    const isToday = selected === todayIso(), n = nowMins();
    let nowPlaced = !isToday;
    for (const e of ev) {
      const start = e.startTime ? minsOf(e.startTime) : null;
      const past = isToday && start !== null && eventEnd(e) <= n;
      const ongoing = isToday && start !== null && start <= n && eventEnd(e) > n;
      if (!nowPlaced && start !== null && start > n) {
        list.insertAdjacentHTML("beforeend", `<div class="now-line" aria-hidden="true"><span>Now ${fmtTime(pad(Math.floor(n / 60)) + ":" + pad(n % 60))}</span></div>`);
        nowPlaced = true;
      }
      const soon = isToday && start !== null && !past ? (ongoing ? "now" : start - n <= 180 ? untilText(start - n) : "") : "";
      const b = document.createElement("button");
      b.className = "item" + (freshIds.has(e.id) ? " fresh" : "") + (past ? " past" : "") + (ongoing ? " ongoing" : "");
      b.dataset.soon = soon;
      b.innerHTML = `<span class="time">${e.startTime ? fmtTime(e.startTime) : "All day"}</span>
        <span class="body"><div class="title">${esc(e.title)}${b.dataset.soon ? `<span class="soon-tag">${b.dataset.soon}</span>` : ""}</div>${e.endTime || e.notes ? `<div class="meta">${e.endTime ? "until " + fmtTime(e.endTime) : ""}${e.endTime && e.notes ? " — " : ""}${esc(e.notes || "")}</div>` : ""}</span>`;
      b.addEventListener("click", () => openEventDialog(e));
      list.appendChild(b);
    }
    if (!nowPlaced && ev.some((e) => e.startTime)) list.insertAdjacentHTML("beforeend", `<div class="now-line" aria-hidden="true"><span>Now</span></div>`);
  }
  if (hw.length) {
    list.insertAdjacentHTML("beforeend", `<p class="group-label">Due</p>`);
    for (const x of hw) list.appendChild(hwRow(x, false));
  }
}

function hwRow(x, showDue = true, showSubject = true) {
  const row = document.createElement("div");
  row.className = "item" + (x.done ? " done" : "") + (freshIds.has(x.id) ? " fresh" : "");
  row.style.setProperty("--subject", subjectColor(x.subject));
  const t = todayIso();
  const late = !x.done && x.due < t;
  const soon = !x.done && !late && daysBetween(t, x.due) <= 1;
  const dueTxt = showDue ? `<span class="${late ? "due-late" : soon ? "due-soon" : ""}">${late ? "was due " : "due "}${relDay(x.due)}</span>` : "";
  const src = x.extId ? (x.url ? `<a class="src" href="${esc(x.url)}" target="_blank" rel="noopener">Schoology</a>` : `<span class="src">Schoology</span>`) : "";
  const meta = [x.subject && showSubject ? `<span class="subject">${esc(x.subject)}</span>` : "", dueTxt, src].filter(Boolean).join(" &nbsp;");
  row.innerHTML = `
    <button class="check" aria-label="${x.done ? "Mark not done" : "Mark done"}: ${esc(x.title)}"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></button>
    <div class="body"><div class="title">${esc(x.title)}</div>${meta ? `<div class="meta">${meta}</div>` : ""}</div>
    <button class="del" aria-label="Delete ${esc(x.title)}"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>`;
  row.querySelector(".check").addEventListener("click", (ev) => {
    if (x.done || still()) return toggleHomework(x.id);
    const r = ev.currentTarget.getBoundingClientRect();
    burst(r.left + r.width / 2, r.top + r.height / 2);
    row.classList.add("completing");
    setTimeout(() => toggleHomework(x.id), 480);
  });
  row.querySelector(".del").addEventListener("click", () => {
    const idx = state.homework.indexOf(x);
    state.homework.splice(idx, 1);
    if (x.extId) state.sgyHidden.push(x.extId); // stop it coming back on the next Schoology sync
    save(); render();
    toast(`Deleted “${x.title}”`, () => { state.homework.splice(idx, 0, x); state.sgyHidden = state.sgyHidden.filter((h) => h !== x.extId); save(); render(); });
  });
  return row;
}

function toggleHomework(id) {
  const x = state.homework.find((h) => h.id === id);
  if (!x) return;
  x.done = !x.done;
  x.doneAt = x.done ? Date.now() : null;
  save(); render();
  if (x.done) toast(`Done: ${x.title}`, () => { x.done = false; x.doneAt = null; save(); render(); });
}

function renderHomework() {
  const list = $("#hwList");
  list.innerHTML = "";
  const dl = $("#subjectList");
  dl.innerHTML = state.subjects.map((s) => `<option value="${esc(s)}">`).join("");
  const t = todayIso();
  const open = state.homework.filter((x) => !x.done).sort((a, b) => a.due.localeCompare(b.due));
  const done = state.homework.filter((x) => x.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  if (!open.length && !done.length) {
    list.innerHTML = `<div class="empty">${LEAF_SVG}<p>No homework yet.</p><small>Type it above, or tap the orb and say “history essay due next Monday.”</small></div>`;
    return;
  }
  if (!open.length) list.innerHTML = `<div class="empty">${LEAF_SVG}<p>All caught up.</p><small>Everything's done. Go outside.</small></div>`;
  else if (hwView === "class") renderByClass(list, open, t);
  else renderByDue(list, open, t);
  if (done.length) {
    const det = document.createElement("details");
    det.className = "done-group";
    det.innerHTML = `<summary>Done (${done.length})</summary>`;
    for (const x of done.slice(0, 30)) det.appendChild(hwRow(x));
    list.appendChild(det);
  }
}

// one section per class, alphabetical, with "No class" last; soonest due first inside each
function renderByClass(list, open, t) {
  const classes = new Map();
  for (const x of open) {
    const name = (x.subject || "").trim();
    const key = name.toLowerCase() || "~none";
    if (!classes.has(key)) classes.set(key, { name: name || "No class", items: [] });
    classes.get(key).items.push(x);
  }
  const order = [...classes.entries()].sort(([a], [b]) => (a === "~none") - (b === "~none") || a.localeCompare(b));
  for (const [, c] of order) {
    const late = c.items.filter((x) => x.due < t).length;
    const next = c.items.find((x) => x.due >= t);
    const summary = [late ? `<span class="due-late">${late} overdue</span>` : "", next ? `next due ${relDay(next.due)}` : ""].filter(Boolean).join(", ");
    const sec = document.createElement("section");
    sec.className = "class-group";
    sec.innerHTML = `<header class="class-head"><h3>${esc(c.name)}</h3><span class="class-count">${c.items.length}</span><p class="class-sub">${summary}</p></header>`;
    for (const x of c.items) sec.appendChild(hwRow(x, true, false));
    list.appendChild(sec);
  }
}

function renderByDue(list, open, t) {
  const groups = [
    ["Overdue", (x) => x.due < t],
    ["Today", (x) => x.due === t],
    ["Tomorrow", (x) => daysBetween(t, x.due) === 1],
    ["This week", (x) => { const n = daysBetween(t, x.due); return n > 1 && n < 7; }],
    ["Later", (x) => daysBetween(t, x.due) >= 7],
  ];
  for (const [label, test] of groups) {
    const items = open.filter(test);
    if (!items.length) continue;
    list.insertAdjacentHTML("beforeend", `<p class="group-label ${label === "Overdue" ? "due-late" : ""}"><span>${label}</span><span>${items.length}</span></p>`);
    for (const x of items) list.appendChild(hwRow(x, label !== "Today" && label !== "Tomorrow"));
  }
}

// ---------- homework view switch ----------
let hwView = store.get("lukes-hw-view") || "class";
function setHwView(v) {
  hwView = v;
  store.set("lukes-hw-view", v);
  for (const b of document.querySelectorAll(".hw-view button")) b.setAttribute("aria-pressed", String(b.dataset.view === v));
  renderHomework();
  stagger($("#hwList"));
}
for (const b of document.querySelectorAll(".hw-view button")) b.addEventListener("click", () => setHwView(b.dataset.view));
for (const b of document.querySelectorAll(".hw-view button")) b.setAttribute("aria-pressed", String(b.dataset.view === hwView));

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// ---------- motion ----------
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
function stagger(el) {
  if (!el || still()) return;
  [...el.children].forEach((c, i) => c.style.setProperty("--i", Math.min(i, 12)));
  el.classList.remove("stagger"); void el.offsetWidth; el.classList.add("stagger");
  clearTimeout(el._st); el._st = setTimeout(() => el.classList.remove("stagger"), 1100);
}
function burst(x, y) {
  if (still()) return;
  const colors = ["#fff"];
  for (let i = 0; i < 14; i++) {
    const p = document.createElement("i");
    const a = (Math.PI * 2 * i) / 14 + Math.random() * .4, d = 28 + Math.random() * 30;
    p.className = "burst";
    p.style.cssText = `left:${x - 4}px;top:${y - 4}px;background:${colors[i % colors.length]};--dx:${Math.cos(a) * d}px;--dy:${Math.sin(a) * d}px`;
    document.body.appendChild(p);
    setTimeout(() => p.remove(), 800);
  }
}
function shiftMonth(dir) {
  viewMonth.setMonth(viewMonth.getMonth() + dir);
  renderMonth();
  if (still()) return;
  const g = $("#monthGrid");
  g.classList.remove("slide-left", "slide-right"); void g.offsetWidth;
  g.classList.add(dir > 0 ? "slide-left" : "slide-right");
}

// ---------- tabs ----------
function setTab(name) {
  for (const t of ["calendar", "homework"]) {
    $(`#tab-${t}`).setAttribute("aria-selected", String(t === name));
    $(`#view-${t}`).hidden = t !== name;
  }
  moveSlider();
  store.set("lukes-tab", name);
  stagger(name === "homework" ? $("#hwList") : $("#dayList"));
}
let sliderX = null;
function moveSlider() {
  const active = document.querySelector('.tab[aria-selected="true"]');
  const slider = $(".tab-slider");
  const x = active.offsetLeft - 6;
  slider.style.width = active.offsetWidth + "px";
  slider.style.transform = `translateX(${x}px)`;
  // a liquid droplet: stretch while it travels, settle with a little wobble
  if (sliderX !== null && sliderX !== x && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    slider.animate([
      { transform: `translateX(${sliderX}px) scale(1, 1)` },
      { transform: `translateX(${(sliderX + x) / 2}px) scale(1.18, .86)`, offset: .45 },
      { transform: `translateX(${x}px) scale(.96, 1.05)`, offset: .8 },
      { transform: `translateX(${x}px) scale(1, 1)` },
    ], { duration: 520, easing: "cubic-bezier(.3,.7,.2,1)" });
  }
  sliderX = x;
}
$("#tab-calendar").addEventListener("click", () => setTab("calendar"));
$("#tab-homework").addEventListener("click", () => setTab("homework"));
window.addEventListener("resize", moveSlider);

// ---------- calendar controls ----------
$("#prevMonth").addEventListener("click", () => shiftMonth(-1));
$("#nextMonth").addEventListener("click", () => shiftMonth(1));
// swipe the month on a phone
{
  let sx = 0, sy = 0, tracking = false;
  const g = $("#monthGrid");
  g.addEventListener("touchstart", (e) => { const t = e.touches[0]; sx = t.clientX; sy = t.clientY; tracking = e.touches.length === 1; }, { passive: true });
  g.addEventListener("touchend", (e) => {
    if (!tracking) return; tracking = false;
    const t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) shiftMonth(dx < 0 ? 1 : -1);
  }, { passive: true });
}
$("#nextCard").addEventListener("click", () => {
  const d = $("#nextCard").dataset.date;
  setTab("calendar");
  if (!d) return openEventDialog(null, selected);
  selected = d; const x = fromIso(d); viewMonth = new Date(x.getFullYear(), x.getMonth(), 1);
  renderMonth(); renderDay(); stagger($("#dayList"));
});
$("#ringCard").addEventListener("click", () => setTab("homework"));
$("#todayBtn").addEventListener("click", () => { selected = todayIso(); viewMonth = new Date(); viewMonth.setDate(1); renderMonth(); renderDay(); });
$("#addEventBtn").addEventListener("click", () => openEventDialog(null, selected));

// ---------- event dialog ----------
const dlg = $("#eventDialog");
let editing = null;
function openEventDialog(ev, dateIso) {
  editing = ev;
  $("#eventDialogTitle").textContent = ev ? "Edit event" : "New event";
  $("#evTitle").value = ev?.title || "";
  $("#evDate").value = ev?.date || dateIso || selected;
  $("#evStart").value = ev?.startTime || "";
  $("#evEnd").value = ev?.endTime || "";
  $("#evNotes").value = ev?.notes || "";
  $("#evDelete").hidden = !ev;
  dlg.showModal();
  $("#evTitle").focus();
}
$("#evCancel").addEventListener("click", () => dlg.close());
$("#eventForm").addEventListener("submit", (ev) => {
  ev.preventDefault();
  dlg.close();
  const data = { title: $("#evTitle").value.trim(), date: $("#evDate").value, startTime: $("#evStart").value || null, endTime: $("#evEnd").value || null, notes: $("#evNotes").value.trim() || null };
  if (!data.title || !data.date) return;
  if (editing) Object.assign(editing, data);
  else { const e = { id: uid(), ...data }; state.events.push(e); freshIds.add(e.id); }
  selected = data.date;
  save(); render();
  toast(editing ? "Event saved" : `Added “${data.title}”`);
});
$("#evDelete").addEventListener("click", () => {
  const e = editing;
  const idx = state.events.indexOf(e);
  state.events.splice(idx, 1); save(); dlg.close(); render();
  toast(`Deleted “${e.title}”`, () => { state.events.splice(idx, 0, e); save(); render(); });
});

// ---------- homework form ----------
$("#hwDue").value = iso(addDays(new Date(), 1));
$("#hwForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const title = $("#hwTitle").value.trim();
  const subject = $("#hwSubject").value.trim() || null;
  const due = $("#hwDue").value;
  if (!title || !due) return;
  const x = { id: uid(), title, subject, due, done: false };
  state.homework.push(x); freshIds.add(x.id); rememberSubject(subject);
  save(); render();
  $("#hwTitle").value = "";
  $("#hwTitle").focus();
});

// ---------- toast ----------
let toastTimer;
function toast(msg, undo) {
  const el = $("#toast");
  el.innerHTML = `<span>${esc(msg)}</span>${undo ? "<button>Undo</button>" : ""}`;
  if (undo) el.querySelector("button").addEventListener("click", () => { undo(); el.classList.remove("show"); });
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), undo ? 5000 : 2500);
}

// ---------- assistant ----------
const sheet = $("#sheet"), mic = $("#micBtn");
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, listening = false, finalText = "", waveTimer;
let speakReplies = store.get("lukes-speak") !== "off";
$("#speakToggle").setAttribute("aria-pressed", String(speakReplies));
if (!("speechSynthesis" in window)) $("#speakToggle").hidden = true;

function setStatus(text, live = false) {
  const s = $("#sheetStatus");
  s.textContent = text;
  s.classList.toggle("live", live);
}
function closeSheet() {
  stopListening(true);
  sheet.hidden = true;
  window.speechSynthesis?.cancel();
}
function typeMode(status) {
  setStatus(status);
  const touch = matchMedia("(pointer: coarse)").matches;
  $("#hint").textContent = touch ? "Tap the box below, then the microphone key on your keyboard to talk." : "";
  $("#askInput").focus();
}

function startListening() {
  sheet.hidden = false;
  $("#transcript").textContent = "";
  $("#reply").textContent = "";
  $("#reply").classList.remove("error");
  $("#changes").innerHTML = "";
  $("#hint").textContent = "";
  $("#suggest").hidden = false;
  window.speechSynthesis?.cancel();
  if (!SR) return typeMode("Voice isn't supported in this browser — type below");
  if (!window.isSecureContext) return typeMode("Voice needs a secure (https) page — type below");
  rec = new SR();
  rec.lang = "en-US";
  rec.interimResults = true;
  rec.continuous = false;
  finalText = "";
  rec.onresult = (e) => {
    let interim = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) finalText += r[0].transcript;
      else interim += r[0].transcript;
    }
    $("#transcript").textContent = (finalText + interim).trim();
    $("#suggest").hidden = true;
    $("#wave").style.setProperty("--lvl", (0.45 + Math.random() * 0.5).toFixed(2));
    clearTimeout(waveTimer); waveTimer = setTimeout(() => $("#wave").style.setProperty("--lvl", ".2"), 260);
  };
  rec.onerror = (e) => {
    if (e.error === "not-allowed" || e.error === "service-not-allowed") typeMode("Microphone is blocked — allow it in your browser settings, or type below");
    else if (e.error === "no-speech") setStatus("Didn't hear anything — tap the orb to try again");
    else setStatus("Voice stopped — tap the orb to try again");
  };
  rec.onend = () => {
    const wasListening = listening;
    listening = false;
    mic.classList.remove("listening");
    sheet.classList.remove("is-listening");
    const said = (finalText || $("#transcript").textContent).trim();
    if (wasListening && said) ask(said);
  };
  try {
    rec.start();
  } catch {
    return typeMode("Couldn't start the microphone — type below");
  }
  listening = true;
  mic.classList.add("listening");
  sheet.classList.add("is-listening");
  setStatus("Listening…", true);
}
function stopListening(cancel = false) {
  if (!rec || !listening) return;
  if (cancel) { listening = false; rec.abort(); mic.classList.remove("listening"); sheet.classList.remove("is-listening"); }
  else rec.stop();
}

mic.addEventListener("click", () => (listening ? stopListening() : startListening()));
$("#sheetClose").addEventListener("click", closeSheet);
for (const b of document.querySelectorAll("#suggest .chip-btn")) {
  b.addEventListener("click", () => { stopListening(true); $("#transcript").textContent = b.textContent; ask(b.textContent); });
}
$("#speakToggle").addEventListener("click", () => {
  speakReplies = !speakReplies;
  $("#speakToggle").setAttribute("aria-pressed", String(speakReplies));
  store.set("lukes-speak", speakReplies ? "on" : "off");
  if (!speakReplies) window.speechSynthesis?.cancel();
});
$("#askForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const text = $("#askInput").value.trim();
  if (!text) return;
  $("#askInput").value = "";
  $("#hint").textContent = "";
  $("#transcript").textContent = text;
  ask(text);
});
document.addEventListener("keydown", (e) => {
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || dlg.open || settingsDlg.open || briefDlg.open;
  if (e.key === "Escape" && !sheet.hidden && !dlg.open) closeSheet();
  if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === "m") { e.preventDefault(); listening ? stopListening() : startListening(); }
  else if (k === "n") { e.preventDefault(); openEventDialog(null, selected); }
  else if (k === "t") { $("#todayBtn").click(); }
  else if (e.key === "ArrowLeft" && $("#view-homework").hidden) shiftMonth(-1);
  else if (e.key === "ArrowRight" && $("#view-homework").hidden) shiftMonth(1);
  else if (k === "1") setTab("calendar");
  else if (k === "2") setTab("homework");
});

// Claude, called straight from the browser with Luke's own key (kept on this device only).
const SYSTEM = `You are Luke's personal secretary inside his calendar and homework app.
Luke is a student. He talks to you by voice, so transcripts may be messy; infer what he means.

You can add calendar events, add homework, mark homework done, and delete items.
You can also answer questions about his schedule using the data provided ("what's due tomorrow?", "am I free Saturday?").

Rules:
- Resolve relative dates ("Friday", "next Tuesday", "tomorrow") against today's date given in the message.
  "Friday" means the next upcoming Friday (today counts if today is Friday).
- Schoolwork, assignments, essays, studying for a test, projects -> add_homework with a due date.
  A test or quiz itself is an event; if he says to study for it, also add homework due the day before.
- Appointments, practices, games, hangouts, classes at a time -> add_event.
- If a time is given without am/pm, pick the sensible one (practice at 4 -> 16:00).
- If an event has a start but no end, leave endTime null.
- To complete or delete, find the matching item in the existing data and put its id in targetId.
- One utterance can contain several items; return one action per item.
- If nothing needs changing (a question), return an empty actions list.
- Keep the reply short and natural, like a sharp assistant. No markdown, no emoji.`;

const nullable = (type, description) => ({ type: [type, "null"], description });
const REPLY_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["reply", "actions"],
  properties: {
    reply: { type: "string", description: "One or two friendly sentences confirming what you did or answering the question. Spoken aloud." },
    actions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["type", "title", "date", "startTime", "endTime", "subject", "notes", "targetId"],
        properties: {
          type: { type: "string", enum: ["add_event", "add_homework", "complete_homework", "delete_event", "delete_homework"] },
          title: { type: "string", description: "Short title, e.g. 'Soccer practice' or 'Math worksheet 4.2'" },
          date: nullable("string", "YYYY-MM-DD. For homework this is the due date."),
          startTime: nullable("string", "24h HH:MM, events only"),
          endTime: nullable("string", "24h HH:MM, events only"),
          subject: nullable("string", "School subject for homework, e.g. Math, English"),
          notes: nullable("string", "Extra details, if any"),
          targetId: nullable("string", "For complete/delete: the id of the existing item"),
        },
      },
    },
  },
};

let clientPromise = null;
function getClient(apiKey) {
  if (!clientPromise || clientPromise.key !== apiKey) {
    const p = import("https://esm.sh/@anthropic-ai/sdk@1.19.0").then(({ default: Anthropic }) =>
      // The key is Luke's own and never leaves this device except to Anthropic.
      new Anthropic({ apiKey, dangerouslyAllowBrowser: true }));
    p.key = apiKey;
    clientPromise = p;
  }
  return clientPromise;
}

// No key saved (or no internet): the built-in assistant handles it on the device.
function askLocal(text, note = "") {
  const r = self.LocalAssistant.understand(text, state, new Date());
  const changes = applyActions(r.actions);
  showReply(note + r.reply, !!r.unsure);
  showChanges(changes);
  setStatus(changes.length ? `Done — ${changes.length} ${changes.length === 1 ? "change" : "changes"}` : r.unsure ? "Try saying it another way" : "Done");
}

async function ask(text) {
  const apiKey = store.get(KEY_KEY);
  if (!apiKey) {
    $("#suggest").hidden = true;
    $("#changes").innerHTML = "";
    askLocal(text);
    return;
  }
  setStatus("Thinking…", true);
  mic.classList.add("thinking");
  $("#suggest").hidden = true;
  $("#reply").textContent = "";
  $("#changes").innerHTML = "";
  $("#shimmer").hidden = false;
  const now = new Date();
  const snapshot = {
    events: state.events.map(({ id, title, date, startTime, endTime }) => ({ id, title, date, startTime, endTime })),
    homework: state.homework.map(({ id, title, subject, due, done }) => ({ id, title, subject, due, done })),
  };
  try {
    const client = await getClient(apiKey);
    const response = await client.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 4000,
      system: SYSTEM,
      output_config: { effort: "low", format: { type: "json_schema", schema: REPLY_SCHEMA } },
      messages: [{
        role: "user",
        content: `Today is ${WEEKDAYS[now.getDay()]}, ${todayIso()}.\n\nExisting data:\n${JSON.stringify(snapshot)}\n\nLuke said: ${JSON.stringify(text)}`,
      }],
    });
    if (response.stop_reason === "refusal") throw new Error("The assistant couldn't help with that one. Try saying it a different way.");
    const block = response.content.find((b) => b.type === "text");
    if (!block) throw new Error("The assistant didn't answer. Try again.");
    const data = JSON.parse(block.text);
    const changes = applyActions(Array.isArray(data.actions) ? data.actions : []);
    showReply(data.reply || "Done.");
    showChanges(changes);
    setStatus(changes.length ? `Done — ${changes.length} ${changes.length === 1 ? "change" : "changes"}` : "Done");
  } catch (err) {
    // can't reach Claude: answer with the built-in assistant instead
    if (!err?.status && /fetch|network|import|load/i.test(err?.message || "")) askLocal(text, "Offline, so I used the built-in assistant. ");
    else { showReply(explainError(err), true); setStatus("Something went wrong"); }
  } finally {
    mic.classList.remove("thinking");
    $("#shimmer").hidden = true;
  }
}

function explainError(err) {
  const status = err?.status;
  if (status === 401) return "Your API key was rejected. Check it in Settings.";
  if (status === 429) return "Too many requests right now. Wait a moment and try again.";
  if (status === 400 && /credit/i.test(err?.message || "")) return "Your Anthropic account is out of credit. Add some at console.anthropic.com.";
  if (status >= 500) return "Claude is busy right now. Try again in a minute.";
  if (err instanceof SyntaxError) return "Couldn't read the assistant's answer. Try again.";
  if (err?.message && !status && /fetch|network|import/i.test(err.message)) return "Couldn't reach Claude. Check your internet connection.";
  return err?.message || "Something went wrong. Try again.";
}

function showReply(text, isError = false) {
  const r = $("#reply");
  r.textContent = text;
  r.classList.toggle("error", isError);
  if (speakReplies && !isError && "speechSynthesis" in window) {
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.05;
    speechSynthesis.speak(u);
  }
}

// ---------- settings ----------
const settingsDlg = $("#settingsDialog");
$("#settingsBtn").addEventListener("click", () => {
  $("#apiKey").value = store.get(KEY_KEY) || "";
  $("#backupBox").hidden = true;
  $("#backupBox").value = "";
  openSgySettings();
  refreshPushUI();
  settingsDlg.showModal();
});
$("#settingsCancel").addEventListener("click", () => settingsDlg.close());
$("#settingsForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const key = $("#apiKey").value.trim();
  saveSgySettings();
  if (key) store.set(KEY_KEY, key);
  else { try { localStorage.removeItem(KEY_KEY); } catch {} }
  settingsDlg.close();
  toast(key ? "Assistant key saved on this device" : "Assistant key removed");
});
$("#exportBtn").addEventListener("click", async () => {
  const text = JSON.stringify(state);
  try {
    await navigator.clipboard.writeText(text);
    toast("Backup copied. Paste it somewhere safe, or into Restore on another device.");
  } catch {
    $("#backupBox").hidden = false;
    $("#backupBox").value = text;
    $("#backupBox").select();
    toast("Copy the backup text from the box");
  }
});
$("#importBtn").addEventListener("click", () => {
  const box = $("#backupBox");
  if (box.hidden || !box.value.trim()) {
    box.hidden = false;
    box.value = "";
    box.focus();
    return;
  }
  try {
    const data = normalize(JSON.parse(box.value));
    const before = state;
    state = data;
    save(); render();
    settingsDlg.close();
    toast(`Restored ${data.events.length} events and ${data.homework.length} homework`, () => { state = before; save(); render(); });
  } catch {
    toast("That backup text isn't valid. Copy the whole thing and try again.");
  }
});

function applyActions(actions) {
  const changes = [];
  for (const a of actions) {
    if (a.type === "add_event" && a.date) {
      const e = { id: uid(), title: a.title, date: a.date, startTime: a.startTime, endTime: a.endTime, notes: a.notes };
      state.events.push(e); freshIds.add(e.id);
      changes.push({ kind: "Event", label: `${e.title} — ${relDay(e.date)}${e.startTime ? " " + fmtTime(e.startTime) : ""}`, undo: () => removeById("events", e.id), jump: e.date });
    } else if (a.type === "add_homework") {
      const due = a.date || iso(addDays(new Date(), 1));
      const x = { id: uid(), title: a.title, subject: a.subject, due, done: false, notes: a.notes };
      state.homework.push(x); freshIds.add(x.id); rememberSubject(a.subject);
      changes.push({ kind: "Homework", label: `${x.title} — due ${relDay(due)}`, undo: () => removeById("homework", x.id), jump: due });
    } else if (a.type === "complete_homework") {
      const x = state.homework.find((h) => h.id === a.targetId);
      if (x && !x.done) {
        x.done = true; x.doneAt = Date.now();
        changes.push({ kind: "Done", label: x.title, undo: () => { x.done = false; x.doneAt = null; } });
      }
    } else if (a.type === "delete_event" || a.type === "delete_homework") {
      const key = a.type === "delete_event" ? "events" : "homework";
      const idx = state[key].findIndex((i) => i.id === a.targetId);
      if (idx >= 0) {
        const [item] = state[key].splice(idx, 1);
        changes.push({ kind: "Deleted", label: item.title, undo: () => state[key].splice(idx, 0, item) });
      }
    }
  }
  if (changes.length) {
    const firstJump = changes.find((c) => c.jump)?.jump;
    if (firstJump) { selected = firstJump; const d = fromIso(firstJump); viewMonth = new Date(d.getFullYear(), d.getMonth(), 1); }
    save(); render();
  }
  return changes;
}
function removeById(key, id) {
  const i = state[key].findIndex((x) => x.id === id);
  if (i >= 0) state[key].splice(i, 1);
}
function showChanges(changes) {
  const ul = $("#changes");
  ul.innerHTML = "";
  for (const c of changes) {
    const li = document.createElement("li");
    const cls = c.kind === "Homework" || c.kind === "Done" ? "hw" : c.kind === "Deleted" ? "del" : "";
    li.innerHTML = `<span class="tag ${cls}">${c.kind}</span><span class="t">${esc(c.label)}</span><button>Undo</button>`;
    li.querySelector("button").addEventListener("click", () => {
      c.undo(); save(); render();
      li.style.opacity = ".4"; li.querySelector("button").remove();
    });
    ul.appendChild(li);
  }
  stagger(ul);
}

// ---------- liquid glass light ----------
const calm = matchMedia("(prefers-reduced-motion: reduce)");
let lightFrame = 0, lightX = innerWidth * 0.3, lightY = -80;
function paintLight() {
  lightFrame = 0;
  for (const el of document.querySelectorAll(".glass, .tabs, .glass-btn")) {
    if (el.offsetParent === null && getComputedStyle(el).position !== "fixed") continue;
    const r = el.getBoundingClientRect();
    if (!r.width) continue;
    el.style.setProperty("--mx", `${((lightX - r.left) / r.width) * 100}%`);
    el.style.setProperty("--my", `${((lightY - r.top) / r.height) * 100}%`);
  }
  if (!calm.matches) {
    const b = document.querySelector(".backdrop");
    b.style.setProperty("--px", `${(0.5 - lightX / innerWidth) * 18}px`);
    b.style.setProperty("--py", `${(0.5 - lightY / innerHeight) * 12}px`);
  }
}
function moveLight(x, y) {
  lightX = x; lightY = y;
  if (!lightFrame) lightFrame = requestAnimationFrame(paintLight);
}
addEventListener("pointermove", (e) => moveLight(e.clientX, e.clientY), { passive: true });
addEventListener("pointerdown", (e) => moveLight(e.clientX, e.clientY), { passive: true });
addEventListener("scroll", () => moveLight(lightX, lightY), { passive: true });
addEventListener("resize", () => moveLight(lightX, lightY));

// ---------- Schoology ----------
// Two ways in, both through the relay (relay/worker.js): "Sign in with Schoology"
// (Schoology's own approve screen) or a pasted Schoology calendar (iCal) link.
const SGY_PASS = "lukes-sgy-pass", SGY_FEED = "lukes-sgy-feed", SGY_RELAY = "lukes-sgy-relay", SGY_SYNCED = "lukes-sgy-synced";
const isLocal = ["localhost", "127.0.0.1"].includes(location.hostname);
const relayBase = () => (store.get(SGY_RELAY) || (isLocal ? "/relay" : "")).replace(/\/+$/, "");
const sgyConnected = () => !!(store.get(SGY_PASS) || store.get(SGY_FEED));
const forget = (k) => { try { localStorage.removeItem(k); } catch {} };

// iCal: unfold wrapped lines, then read each VEVENT
function parseICS(text) {
  const lines = text.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "").split("\n");
  const out = []; let cur = null;
  const unesc = (v) => v.replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1").trim();
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") { cur = {}; continue; }
    if (line === "END:VEVENT") { if (cur) out.push(cur); cur = null; continue; }
    if (!cur) continue;
    const i = line.indexOf(":"); if (i < 0) continue;
    const name = line.slice(0, i).split(";")[0].toUpperCase();
    cur[name] = unesc(line.slice(i + 1));
  }
  return out.map((e) => {
    const raw = e.DTSTART || "";
    let date = null, time = null;
    const m = raw.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
    if (m) {
      if (!m[4]) date = `${m[1]}-${m[2]}-${m[3]}`;
      else {
        const d = m[7] ? new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5])) : new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5]);
        date = iso(d); time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
      }
    }
    const link = e.URL || "", id = e.UID || "";
    const tag = `${link} ${id}`;
    const isEvent = /event/i.test(tag) && !/assignment|assessment|discussion/i.test(tag);
    // Schoology feeds carry no class name, but some teachers write "AP Business : Notes"
    let title = e.SUMMARY || "Untitled", course = e.CATEGORIES || null;
    const pre = title.match(/^(.{2,40}?)\s+:\s+(.+)$/);
    if (!course && pre) { course = pre[1].trim(); title = pre[2].trim(); }
    const url = link.replace(/^http:/i, "https:");
    return { id: "sgy-f-" + (id || raw + (e.SUMMARY || "")), title, course,
      due: date, time, url: /^https:/.test(url) ? url : null, kind: isEvent ? "event" : "homework" };
  }).filter((x) => x.due);
}

function mergeSchoology(items) {
  const keep = new Set(items.map((i) => i.id));
  let added = 0, changed = 0;
  for (const it of items) {
    if (state.sgyHidden.includes(it.id)) continue;
    if (it.kind === "event") {
      const have = state.events.find((x) => x.extId === it.id);
      const e = { title: it.title, date: it.due, startTime: it.time, endTime: null };
      if (have) { if (have.title !== e.title || have.date !== e.date || have.startTime !== e.startTime) { Object.assign(have, e); changed++; } }
      else { const n = { id: uid(), extId: it.id, notes: null, ...e }; state.events.push(n); freshIds.add(n.id); added++; }
    } else {
      const have = state.homework.find((x) => x.extId === it.id);
      if (have) { if (have.title !== it.title || have.due !== it.due) { Object.assign(have, { title: it.title, due: it.due }); changed++; } }
      else {
        const n = { id: uid(), extId: it.id, title: it.title, subject: it.course || null, due: it.due, done: false, url: it.url || null };
        state.homework.push(n); freshIds.add(n.id); rememberSubject(n.subject); added++;
      }
    }
  }
  // things removed in Schoology disappear here too, unless you already finished them
  const cutoff = iso(addDays(new Date(), -14));
  const gone = (x) => x.extId && !keep.has(x.extId) && !x.done && (x.due || x.date) >= cutoff;
  const before = state.homework.length + state.events.length;
  state.homework = state.homework.filter((x) => !gone(x));
  state.events = state.events.filter((x) => !gone(x));
  const removed = before - state.homework.length - state.events.length;
  if (added || changed || removed) { save(); render(); }
  return { added, changed, removed };
}

let syncing = null;
function syncSchoology({ quiet = false } = {}) {
  if (syncing) return syncing;
  if (!sgyConnected()) return Promise.resolve();
  const base = relayBase();
  // with only a calendar link and no relay, read the locked copy GitHub saves every hour
  if (!base && store.get(SGY_PASS) && !store.get(SGY_FEED)) { if (!quiet) toast("Sign-in needs the relay. Use the iCal link instead."); return Promise.resolve(); }
  syncing = (async () => {
    setSgyStatus("Syncing with Schoology…");
    try {
      let items;
      if (store.get(SGY_PASS)) {
        const res = await fetch(`${base}/assignments`, { headers: { Authorization: `Bearer ${store.get(SGY_PASS)}` } });
        const data = await res.json().catch(() => ({}));
        if (res.status === 401) { forget(SGY_PASS); throw new Error(data.error || "Sign in with Schoology again."); }
        if (!res.ok) throw new Error(data.error || "Couldn't reach Schoology. Try again in a minute.");
        items = (data.items || []).map((i) => ({ ...i, kind: "homework" }));
      } else {
        let text;
        if (base) {
          const res = await fetch(`${base}/feed?url=${encodeURIComponent(store.get(SGY_FEED))}`);
          if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Couldn't read the calendar link.");
          text = await res.text();
        } else text = await readLockedFeed(store.get(SGY_FEED));
        const from = iso(addDays(new Date(), -14)), to = iso(addDays(new Date(), 150));
        items = parseICS(text).filter((i) => i.due >= from && i.due <= to);
      }
      const r = mergeSchoology(items);
      store.set(SGY_SYNCED, String(Date.now()));
      setSgyStatus();
      if (!quiet || r.added) toast(r.added ? `Added ${r.added} from Schoology` : "Schoology is up to date");
    } catch (err) {
      const msg = err instanceof TypeError ? (base ? "Can't reach the relay. Check the relay address in Settings." : "No internet connection. Try again in a minute.") : err.message;
      setSgyStatus(msg);
      if (!quiet) toast(msg);
    } finally { syncing = null; }
  })();
  return syncing;
}

// sgy-feed.json: the calendar GitHub fetches hourly, locked with a key made from the iCal link
async function readLockedFeed(link) {
  const res = await fetch("sgy-feed.json", { cache: "no-store" });
  if (res.status === 404) throw new Error("GitHub hasn't fetched your Schoology calendar yet. Give it up to an hour.");
  if (!res.ok) throw new Error("Couldn't load the Schoology copy. Try again in a minute.");
  const box = await res.json();
  const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const raw = new TextEncoder().encode(link.trim().replace(/^webcal:/i, "https:"));
  const key = await crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", raw), "AES-GCM", false, ["decrypt"]);
  try {
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(box.iv) }, key, b64(box.data)));
  } catch { throw new Error("This iCal link doesn't match the one saved on GitHub. Paste the same link in both places."); }
}

function setSgyStatus(msg) {
  const el = $("#sgyStatus"); if (!el) return;
  const how = store.get(SGY_PASS) ? "Signed in with Schoology" : store.get(SGY_FEED) ? "Connected by calendar link" : "Not connected";
  const last = +store.get(SGY_SYNCED);
  el.textContent = msg || (sgyConnected() && last ? `${how}. Last synced ${new Date(last).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}.` : `${how}.`);
  $("#sgySync").hidden = !sgyConnected();
  $("#sgyDisconnect").hidden = !sgyConnected();
  $("#sgySignIn").hidden = !!store.get(SGY_PASS);
}
async function refreshSgySignIn() {
  const btn = $("#sgySignIn"), note = $("#sgyNote"), base = relayBase();
  btn.disabled = true; note.textContent = "";
  if (!base) { note.textContent = "Sign-in needs the relay address below."; return; }
  try {
    const st = await (await fetch(`${base}/status`)).json();
    btn.disabled = !st.signIn;
    if (!st.signIn) note.textContent = "Sign-in turns on once your school's Schoology key is added to the relay. The calendar link works now.";
  } catch { note.textContent = "Can't reach the relay at that address."; }
}
function openSgySettings() {
  $("#sgyFeed").value = store.get(SGY_FEED) || "";
  $("#sgyFeed").placeholder = "webcal://school.district196.org/…";
  $("#sgyRelay").value = store.get(SGY_RELAY) || "";
  $("#sgyRelay").placeholder = isLocal ? "/relay (this Mac)" : "https://lukes-calendar.yourname.workers.dev";
  setSgyStatus();
  refreshSgySignIn();
}
function saveSgySettings() {
  const feed = $("#sgyFeed").value.trim(), relay = $("#sgyRelay").value.trim();
  if (feed && /\/calendar\/\d+(\/|$)/.test(feed) && !/ical|\.ics|feed/i.test(feed)) {
    toast("That's the calendar page. Paste the private iCal link instead (see the guide).");
    return;
  }
  const feedChanged = feed !== (store.get(SGY_FEED) || "");
  if (relay) store.set(SGY_RELAY, relay); else forget(SGY_RELAY);
  if (feed) store.set(SGY_FEED, feed); else forget(SGY_FEED);
  if (feedChanged && feed) syncSchoology();
}
$("#sgySignIn").addEventListener("click", () => {
  const back = location.origin + location.pathname;
  location.href = `${relayBase()}/login?return=${encodeURIComponent(back)}`;
});
$("#sgySync").addEventListener("click", () => syncSchoology());
$("#sgyDisconnect").addEventListener("click", () => {
  forget(SGY_PASS); forget(SGY_FEED); forget(SGY_SYNCED);
  $("#sgyFeed").value = "";
  setSgyStatus(); refreshSgySignIn();
  toast("Disconnected from Schoology. Imported homework stays.");
});
$("#sgyRelay").addEventListener("change", () => {
  const v = $("#sgyRelay").value.trim();
  if (v) store.set(SGY_RELAY, v); else forget(SGY_RELAY);
  refreshSgySignIn();
});

// coming back from Schoology's approve page
{
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.get("schoology")) {
    store.set(SGY_PASS, h.get("schoology"));
    history.replaceState(null, "", location.pathname + location.search);
    setTimeout(() => { toast("Signed in with Schoology"); syncSchoology({ quiet: true }); }, 300);
  } else if (h.get("schoology-error")) {
    history.replaceState(null, "", location.pathname + location.search);
    setTimeout(() => toast(h.get("schoology-error") === "denied" ? "Schoology sign-in was cancelled." : "Schoology sign-in didn't finish. Try again."), 300);
  }
}

// ---------- briefing ----------
const briefDlg = $("#briefDialog");
let briefText = "";
function showBriefing(kind = "daily") {
  const b = kind === "weekly" ? self.Briefing.weekly(state) : self.Briefing.daily(state);
  $("#briefKind").textContent = kind === "weekly" ? "Weekly briefing" : "Morning briefing";
  $("#briefTitle").textContent = b.title;
  $("#briefBody").textContent = b.body;
  $("#briefSections").innerHTML = b.sections.map((sec) =>
    `<section><h4>${esc(sec.heading)}</h4><ul>${sec.lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul></section>`).join("");
  briefText = `${b.title}. ${b.body}`;
  if (settingsDlg.open) settingsDlg.close();
  briefDlg.showModal();
  stagger($("#briefSections"));
}
$("#briefClose").addEventListener("click", () => { window.speechSynthesis?.cancel(); briefDlg.close(); });
$("#briefSpeak").hidden = !("speechSynthesis" in window);
$("#briefSpeak").addEventListener("click", () => {
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(briefText); u.rate = 1.03; speechSynthesis.speak(u);
});
$("#previewDaily").addEventListener("click", () => showBriefing("daily"));
$("#previewWeekly").addEventListener("click", () => showBriefing("weekly"));

// ---------- 10am notifications ----------
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
const installed = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const b64ToBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
async function currentSub() {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}
async function relayPost(path, body) {
  const res = await fetch(`${relayBase()}/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "The relay didn't answer.");
  return data;
}
async function refreshPushUI() {
  const st = $("#pushStatus"), on = $("#pushOn");
  $("#pushTest").hidden = $("#pushOff").hidden = true;
  on.hidden = false; on.disabled = false;
  if (!pushSupported()) {
    on.disabled = true;
    st.textContent = isIOS && !installed
      ? "On iPhone: tap Share, then Add to Home Screen, and open Luke's from your Home Screen to turn this on."
      : "This browser can't show notifications. Use the briefing buttons below instead.";
    return;
  }
  if (!relayBase()) { on.disabled = true; st.textContent = "Briefings need the relay address in the Schoology section above."; return; }
  if (Notification.permission === "denied") { on.disabled = true; st.textContent = "Notifications are blocked for this app. Allow them in your phone's Settings, then come back."; return; }
  const sub = await currentSub().catch(() => null);
  if (sub && store.get("lukes-push") === "on") {
    on.hidden = true; $("#pushTest").hidden = $("#pushOff").hidden = false;
    st.textContent = "On. You'll get a briefing at 10am every day.";
  } else st.textContent = "";
}
$("#pushOn").addEventListener("click", async () => {
  const st = $("#pushStatus");
  try {
    st.textContent = "Asking for permission…";
    if ((await Notification.requestPermission()) !== "granted") { st.textContent = "Notifications weren't allowed."; return; }
    const reg = (await navigator.serviceWorker.getRegistration()) || (await navigator.serviceWorker.register("sw.js"));
    await navigator.serviceWorker.ready;
    const res = await fetch(`${relayBase()}/vapid`);
    const { key, error } = await res.json();
    if (!key) throw new Error(error || "Briefings aren't set up on the relay yet.");
    const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) }));
    await relayPost("subscribe", { subscription: sub.toJSON(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
    store.set("lukes-push", "on");
    toast("Morning briefings on. See you at 10am.");
  } catch (err) {
    st.textContent = err.message || "Couldn't turn on briefings.";
    return;
  }
  refreshPushUI();
});
$("#pushTest").addEventListener("click", async () => {
  try { const sub = await currentSub(); await relayPost("test", { subscription: sub.toJSON() }); toast("Sent. It should pop up in a few seconds."); }
  catch (err) { toast(err.message); }
});
$("#pushOff").addEventListener("click", async () => {
  try {
    const sub = await currentSub();
    if (sub) { await relayPost("unsubscribe", { subscription: sub.toJSON() }).catch(() => {}); await sub.unsubscribe(); }
  } finally { forget("lukes-push"); toast("Morning briefings off."); refreshPushUI(); }
});

// links from a notification or a home-screen shortcut: ?brief=daily, ?tab=homework, ?talk=1
function handleLaunchParams() {
  const q = new URLSearchParams(location.search);
  if (![...q.keys()].length) return;
  history.replaceState(null, "", location.pathname + location.hash);
  if (q.get("tab") === "homework") setTab("homework");
  if (q.get("brief")) setTimeout(() => showBriefing(q.get("brief") === "weekly" ? "weekly" : "daily"), 250);
  if (q.get("talk")) setTimeout(() => startListening(), 250);
}

// ---------- boot ----------
paintSky();
setTab(store.get("lukes-tab") || "calendar");
document.fonts?.ready.then(moveSlider);
load();
paintLight();
handleLaunchParams();
if (sgyConnected() && Date.now() - (+store.get(SGY_SYNCED) || 0) > 10 * 60 * 1000) syncSchoology({ quiet: true });
// roll the date over at midnight
setInterval(() => { if (selected < todayIso() && !document.hidden) renderHeader(); }, 60000);
// keep the countdowns, the now line and the sky current
setInterval(() => {
  if (document.hidden) return;
  paintSky(); renderGlance();
  if (selected === todayIso() && !dlg.open) renderDay();
}, 30000);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  paintSky(); render();
  if (sgyConnected() && Date.now() - (+store.get(SGY_SYNCED) || 0) > 30 * 60 * 1000) syncSchoology({ quiet: true });
});
// works offline once it has loaded
if ("serviceWorker" in navigator && (location.protocol === "https:" || isLocal)) navigator.serviceWorker.register("sw.js").catch(() => {});
