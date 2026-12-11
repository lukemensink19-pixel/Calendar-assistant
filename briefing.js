// Luke's Calendar: the daily and weekly briefing.
// Plain script (no modules) so both the page and the service worker can load it:
// the page with <script src>, the service worker with importScripts().
// The page keeps a copy of your calendar in IndexedDB so the 10am notification
// can be written on the phone itself; the relay only sends the wake-up signal.
(function (root) {
  const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const pad = (n) => String(n).padStart(2, "0");
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const fromIso = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const time = (t) => {
    if (!t) return "";
    const [h, m] = t.split(":").map(Number);
    return `${h % 12 || 12}${m ? ":" + pad(m) : ""}${h >= 12 ? "pm" : "am"}`;
  };
  const list = (items, max = 2) => items.length <= max ? joinAnd(items) : `${items.slice(0, max).join(", ")} and ${items.length - max} more`;
  const joinAnd = (a) => a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const byTime = (a, b) => (a.startTime || "99").localeCompare(b.startTime || "99");
  const evLine = (e) => (e.startTime ? `${e.title} at ${time(e.startTime)}` : `${e.title} (all day)`);

  // ---------- every morning ----------
  function daily(data, now = new Date()) {
    const t = iso(now), tomorrow = iso(addDays(now, 1));
    const events = (data.events || []).filter((e) => e.date === t).sort(byTime);
    const open = (data.homework || []).filter((h) => !h.done);
    const dueToday = open.filter((h) => h.due === t);
    const dueTomorrow = open.filter((h) => h.due === tomorrow);
    const late = open.filter((h) => h.due < t);

    const bits = [];
    if (events.length) bits.push(`${list(events.map(evLine), 3)}.`);
    if (dueToday.length) bits.push(`Due today: ${list(dueToday.map((h) => h.title))}.`);
    if (dueTomorrow.length) bits.push(`Due tomorrow: ${list(dueTomorrow.map((h) => h.title))}.`);
    if (late.length) bits.push(`${plural(late.length, "assignment", "assignments")} overdue.`);
    const body = bits.length ? bits.join(" ") : "Nothing scheduled and nothing due. Enjoy the day.";

    const sections = [];
    if (events.length) sections.push({ heading: "On today", lines: events.map((e) => (e.startTime ? `${time(e.startTime)}  ${e.title}` : `All day  ${e.title}`)) });
    if (dueToday.length) sections.push({ heading: "Due today", lines: dueToday.map(hwLine) });
    if (dueTomorrow.length) sections.push({ heading: "Due tomorrow", lines: dueTomorrow.map(hwLine) });
    if (late.length) sections.push({ heading: "Overdue", lines: late.sort((a, b) => a.due.localeCompare(b.due)).map(hwLine) });
    return { kind: "daily", title: `${DAYS[now.getDay()]}, ${MONTHS[now.getMonth()]} ${now.getDate()}`, body, sections };
  }
  const hwLine = (h) => (h.subject ? `${h.title}, ${h.subject}` : h.title);

  // ---------- Sunday: last week and the week ahead ----------
  function weekly(data, now = new Date()) {
    const t = iso(now);
    const weekAgo = addDays(now, -7).getTime();
    const end = iso(addDays(now, 7));
    const hw = data.homework || [];
    const done = hw.filter((h) => h.done && h.doneAt && h.doneAt >= weekAgo);
    const late = hw.filter((h) => !h.done && h.due < t);
    const ahead = hw.filter((h) => !h.done && h.due >= t && h.due <= end).sort((a, b) => a.due.localeCompare(b.due));
    const events = (data.events || []).filter((e) => e.date >= t && e.date <= end).sort((a, b) => (a.date + (a.startTime || "")).localeCompare(b.date + (b.startTime || "")));

    // per class counts, biggest first
    const byClass = new Map();
    for (const h of ahead) { const k = h.subject || "other"; byClass.set(k, (byClass.get(k) || 0) + 1); }
    const classes = [...byClass.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);

    // the busiest day ahead
    const load = new Map();
    for (const h of ahead) load.set(h.due, (load.get(h.due) || 0) + 1);
    for (const e of events) load.set(e.date, (load.get(e.date) || 0) + 1);
    const busiest = [...load.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];

    const recap = done.length ? `Last week you finished ${plural(done.length, "assignment", "assignments")}` : "Nothing was checked off last week";
    const bits = [`${recap}${late.length ? `, and ${late.length} ${late.length === 1 ? "is" : "are"} still overdue` : ""}.`];
    if (ahead.length || events.length) {
      const parts = [];
      if (ahead.length) parts.push(`${plural(ahead.length, "assignment", "assignments")} due${classes.length > 1 ? ` across ${joinAnd(classes.length > 3 ? [...classes.slice(0, 3), "more"] : classes)}` : classes.length ? ` for ${classes[0]}` : ""}`);
      if (events.length) parts.push(plural(events.length, "event", "events"));
      bits.push(`This week: ${parts.join(", plus ")}.`);
      if (busiest && busiest[1] > 1) bits.push(`Busiest day is ${DAYS[fromIso(busiest[0]).getDay()]}.`);
    } else bits.push("Nothing on the calendar for the week ahead yet.");

    const days = new Map();
    for (const h of ahead) { if (!days.has(h.due)) days.set(h.due, []); days.get(h.due).push(`Due: ${hwLine(h)}`); }
    for (const e of events) { if (!days.has(e.date)) days.set(e.date, []); days.get(e.date).push(e.startTime ? `${time(e.startTime)}  ${e.title}` : e.title); }
    const sections = [];
    sections.push({ heading: "Last week", lines: [
      done.length ? `Finished ${plural(done.length, "assignment", "assignments")}: ${list(done.map((h) => h.title), 4)}` : "Nothing checked off",
      ...(late.length ? [`Still overdue: ${list(late.map((h) => h.title), 4)}`] : []),
    ] });
    for (const d of [...days.keys()].sort()) {
      const date = fromIso(d);
      sections.push({ heading: `${DAYS[date.getDay()]}, ${MONTHS[date.getMonth()].slice(0, 3)} ${date.getDate()}`, lines: days.get(d) });
    }
    return { kind: "weekly", title: "Your week ahead", body: bits.join(" "), sections };
  }

  // Sunday mornings get the weekly briefing; every other day gets the daily one.
  function forToday(data, now = new Date()) { return now.getDay() === 0 ? weekly(data, now) : daily(data, now); }

  // ---------- a copy of the calendar the service worker can read ----------
  const DB = "lukes-calendar", STORE = "kv";
  function open() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function put(key, value) {
    const db = await open();
    await new Promise((res, rej) => { const tx = db.transaction(STORE, "readwrite"); tx.objectStore(STORE).put(value, key); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    db.close();
  }
  async function get(key) {
    const db = await open();
    const value = await new Promise((res, rej) => { const r = db.transaction(STORE).objectStore(STORE).get(key); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    db.close();
    return value;
  }

  root.Briefing = { daily, weekly, forToday, save: (data) => put("data", data), load: () => get("data") };
})(typeof self !== "undefined" ? self : globalThis);
