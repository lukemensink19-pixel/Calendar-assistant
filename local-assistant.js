// Luke's Calendar: the built-in assistant. Works with no API key and no internet.
// It understands the everyday things: adding homework and events, marking homework
// done, deleting, and questions like "what's due tomorrow?" or "am I free Saturday?".
// It answers in the same shape as Claude does: { reply, actions }.
(function (root) {
  const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
  const SUBJECTS = ["math", "algebra", "geometry", "calculus", "precalc", "statistics", "english", "language arts", "literature", "science", "biology", "bio", "chemistry", "chem", "physics",
    "history", "us history", "world history", "social studies", "government", "civics", "economics", "psychology", "geography", "spanish", "french", "german", "chinese", "latin",
    "art", "music", "band", "choir", "orchestra", "health", "pe", "gym", "computer science", "coding", "engineering", "journalism", "theater", "drama"];
  const HW_WORDS = /\b(homework|assignment|worksheet|essay|project|paper|lab|report|reading|read|study|studying|problems|questions|chapter|draft|outline|presentation|poster|notes|corrections|packet|due)\b/i;
  const pad = (n) => String(n).padStart(2, "0");
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const addDays = (d, n) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; };
  const fromIso = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const words = (s) => (s.toLowerCase().match(/[a-z0-9]+/g) || []).filter((w) => w.length > 1 && !STOP.has(w));
  const STOP = new Set(["the", "my", "a", "an", "to", "for", "on", "at", "in", "of", "and", "is", "it", "do", "did", "done", "with", "homework", "mark", "as", "finished", "i", "im", "delete", "remove", "cancel", "event", "assignment"]);
  const time12 = (t) => { const [h, m] = t.split(":").map(Number); return `${h % 12 || 12}${m ? ":" + pad(m) : ""}${h >= 12 ? "pm" : "am"}`; };
  const joinAnd = (a) => a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`;

  // ---------- dates ----------
  // returns { date: "YYYY-MM-DD", range?: [from, to], match: the words it used }
  function findDate(text, now) {
    const t = text.toLowerCase();
    const tries = [
      [/\bday after tomorrow\b/, () => addDays(now, 2)],
      [/\b(today|tonight|this (morning|afternoon|evening))\b/, () => now],
      [/\b(tomorrow|tmrw|tmr)\b/, () => addDays(now, 1)],
      [/\bin (\d+|a|one|two|three|four|five|six|seven) (day|days|week|weeks)\b/, (m) => {
        const n = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 }[m[1]] || Number(m[1]);
        return addDays(now, m[2].startsWith("week") ? n * 7 : n);
      }],
      [/\b(this )?weekend\b/, () => addDays(now, (6 - now.getDay() + 7) % 7)],
      [/\bnext week\b/, () => addDays(now, ((8 - now.getDay()) % 7) || 7)],
      [new RegExp(`\\b(${MONTHS.join("|")}|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\\.? (\\d{1,2})(st|nd|rd|th)?\\b`), (m) => {
        const mo = MONTHS.findIndex((x) => x.startsWith(m[1].slice(0, 3)));
        let d = new Date(now.getFullYear(), mo, Number(m[2]));
        if (d < addDays(now, -60)) d = new Date(now.getFullYear() + 1, mo, Number(m[2]));
        return d;
      }],
      [/\b(\d{1,2})\/(\d{1,2})\b/, (m) => {
        let d = new Date(now.getFullYear(), Number(m[1]) - 1, Number(m[2]));
        if (d < addDays(now, -60)) d = new Date(now.getFullYear() + 1, Number(m[1]) - 1, Number(m[2]));
        return d;
      }],
      [/\b(next |this |on |by )?(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tues?|wed|thurs?|fri|sat)s?\b/, (m) => {
        const want = DAYS.findIndex((x) => x.startsWith(m[2].slice(0, 3)));
        let n = (want - now.getDay() + 7) % 7;
        if (n === 0 && m[1] && m[1].trim() === "next") n = 7;
        return addDays(now, n);
      }],
      [/\bthe (\d{1,2})(st|nd|rd|th)\b/, (m) => {
        let d = new Date(now.getFullYear(), now.getMonth(), Number(m[1]));
        if (d < addDays(now, -1)) d = new Date(now.getFullYear(), now.getMonth() + 1, Number(m[1]));
        return d;
      }],
    ];
    for (const [re, fn] of tries) {
      const m = t.match(re);
      if (m) return { date: iso(fn(m)), match: m[0] };
    }
    return null;
  }

  // ---------- times ----------
  function to24(h, m, ap, hint) {
    h = Number(h); m = Number(m || 0);
    if (ap) { ap = ap[0]; if (ap === "p" && h < 12) h += 12; if (ap === "a" && h === 12) h = 0; }
    else if (hint === "pm" && h < 12) h += 12;
    else if (!hint && h >= 1 && h <= 7) h += 12; // "practice at 4" means 4pm
    return h > 23 || m > 59 ? null : `${pad(h)}:${pad(m)}`;
  }
  function findTime(text) {
    const t = text.toLowerCase();
    let m = t.match(/\b(?:from |at )?(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\s*(?:-|–|to|until|till)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\b/);
    if (m && (m[0].includes("from") || m[0].includes("at") || m[3] || m[6] || m[2] || m[5])) {
      const endAp = m[6];
      const start = to24(m[1], m[2], m[3] || (endAp && Number(m[1]) <= Number(m[4]) ? endAp : null));
      const end = to24(m[4], m[5], endAp, start && Number(start.slice(0, 2)) >= 12 ? "pm" : null);
      if (start) return { start, end, match: m[0] };
    }
    m = t.match(/\b(noon|midday|midnight)\b/);
    if (m) return { start: m[1] === "midnight" ? "00:00" : "12:00", end: null, match: m[0] };
    m = t.match(/\b(?:at|@)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\b/) || t.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)\b/) || t.match(/\b(\d{1,2}):(\d{2})\b()/);
    if (m) { const start = to24(m[1], m[2], m[3]); if (start) return { start, end: null, match: m[0] }; }
    if (/\b(tonight|this evening)\b/.test(t)) return null;
    return null;
  }

  // ---------- subjects ----------
  function findSubject(text, known) {
    const t = ` ${text.toLowerCase()} `;
    const list = [...new Set([...known.filter(Boolean), ...SUBJECTS])].sort((a, b) => b.length - a.length);
    for (const s of list) {
      const m = t.match(new RegExp(`\\b${esc(s.toLowerCase())}\\b`));
      if (m) {
        const same = known.find((k) => k && k.toLowerCase() === s.toLowerCase()) || known.find((k) => k && k.toLowerCase().startsWith(s.toLowerCase() + " "));
        const nice = same || ({ bio: "Biology", chem: "Chemistry", pe: "PE", precalc: "Precalc", gym: "PE" }[s] || s.split(" ").map(cap).join(" "));
        return { subject: nice, match: m[0].trim() };
      }
    }
    return null;
  }

  // ---------- matching existing items ----------
  function best(items, text, label) {
    const want = words(text);
    let top = null, topScore = 0;
    for (const it of items) {
      const have = new Set(words(label(it)));
      let score = want.filter((w) => have.has(w) || [...have].some((h) => h.length > 3 && (h.startsWith(w) || w.startsWith(h)))).length;
      if (score > topScore) { top = it; topScore = score; }
    }
    return topScore ? top : null;
  }

  // ---------- titles ----------
  function cleanTitle(text, cut) {
    let s = ` ${text} `;
    for (const c of cut.filter(Boolean)) s = s.replace(new RegExp(esc(c), "i"), " ");
    s = s.replace(/^\s*(hey|ok|okay|so|um|uh|please|can you|could you|i need you to)\b/i, " ")
      .replace(/\b(add|put|schedule|create|make|set up|remind me to|remind me about|remind me|i have|i've got|i got|there's|there is|i need to|i have to|new)\b/gi, " ")
      .replace(/\b(to|on|in|into) (my |the )?(calendar|homework( list)?|list|schedule|planner)\b/gi, " ")
      .replace(/\b(as )?(an? )?(event|homework|assignment)\b(?= *$)/i, " ")
      .replace(/\b(due|on|at|for|by|from|this|next|it'?s|that'?s|is)\s*$/i, " ")
      .replace(/^\s*(a|an|the|my|some)\b/i, " ")
      .replace(/\s+([,.!?])/g, "$1").replace(/[\s,.;!?]+$/g, "").replace(/^[\s,.;]+/g, "").replace(/\s{2,}/g, " ").trim();
    for (let i = 0; i < 3; i++) s = s.replace(/\s+(due|on|at|for|by|from|this|next|and)$/i, "").replace(/^(a|an|the|my|for|on|due)\s+/i, "").trim();
    return s ? cap(s) : "";
  }

  // ---------- questions ----------
  function answer(text, data, now) {
    const t = text.toLowerCase();
    const today = iso(now);
    const open = (data.homework || []).filter((h) => !h.done);
    const hwName = (h) => h.subject ? `${h.title} for ${h.subject}` : h.title;
    const dayWord = (d) => d === today ? "today" : d === iso(addDays(now, 1)) ? "tomorrow" : `on ${DAY_NAMES[fromIso(d).getDay()]}`;

    if (/\b(plan|recap|summary|overview|look like)\b.*\bweek\b|\bmy week\b/.test(t) && root.Briefing) return root.Briefing.weekly(data, now).body;
    if (/\b(overdue|late|behind|missing)\b/.test(t)) {
      const late = open.filter((h) => h.due < today);
      return late.length ? `You have ${late.length} overdue: ${joinAnd(late.map(hwName))}.` : "Nothing overdue. You're all caught up.";
    }
    const when = findDate(t, now);
    if (/\bthis week\b|\bweek\b/.test(t) && !when) {
      const end = iso(addDays(now, 7));
      const due = open.filter((h) => h.due >= today && h.due <= end).sort((a, b) => a.due.localeCompare(b.due));
      return due.length ? `Due this week: ${joinAnd(due.map((h) => `${hwName(h)} ${dayWord(h.due)}`))}.` : "Nothing due in the next seven days.";
    }
    const d = when ? when.date : today;
    const due = open.filter((h) => h.due === d);
    const evs = (data.events || []).filter((e) => e.date === d).sort((a, b) => (a.startTime || "99").localeCompare(b.startTime || "99"));
    const evText = evs.map((e) => e.startTime ? `${e.title} at ${time12(e.startTime)}` : e.title);
    const dw = dayWord(d);
    if (/\b(due|homework|assignments?)\b/.test(t)) return due.length ? `Due ${dw}: ${joinAnd(due.map(hwName))}.` : `Nothing due ${dw}.`;
    if (/\bfree\b/.test(t)) {
      if (!evs.length) return `Yes, nothing on the calendar ${dw}${due.length ? `, though ${joinAnd(due.map(hwName))} is due` : ""}.`;
      return `Not totally. ${cap(dw)} you have ${joinAnd(evText)}.`;
    }
    if (!evs.length && !due.length) return `Nothing on ${dw === "today" || dw === "tomorrow" ? dw : dw.replace("on ", "")}. It's a free day.`;
    const bits = [];
    if (evs.length) bits.push(joinAnd(evText));
    if (due.length) bits.push(`${joinAnd(due.map(hwName))} due`);
    return `${cap(dw)}: ${bits.join(", plus ")}.`;
  }

  // ---------- one request ----------
  function one(text, data, now) {
    const t = text.toLowerCase().trim();
    const known = [...new Set([...(data.subjects || []), ...(data.homework || []).map((h) => h.subject)].filter(Boolean))];
    const asking = /^(what|what's|whats|when|when's|do i|am i|is there|are there|how many|how much|anything|have i got|tell me|show me|plan|give me|read me)\b/.test(t) || /\?\s*$/.test(t);
    const doneMatch = t.match(/^(?:i )?(?:mark|check off|tick off|finished|completed|i finished|i completed|i did|done with|i'm done with|im done with)\b/) || /\b(as )?(done|finished|complete|completed)\s*$/.test(t);
    const delMatch = /^(delete|remove|cancel|get rid of|clear|take off|drop)\b/.test(t);

    if (doneMatch && !asking) {
      const open = (data.homework || []).filter((h) => !h.done);
      const subj = findSubject(t, known);
      let hit = best(open, t.replace(/\b(mark|check off|tick off|as|done|finished|complete|completed|with|i|i'm|im|did)\b/g, " "), (h) => `${h.title} ${h.subject || ""}`);
      if (!hit && subj) hit = open.filter((h) => (h.subject || "").toLowerCase() === subj.subject.toLowerCase()).sort((a, b) => a.due.localeCompare(b.due))[0];
      if (!hit) return { reply: "I couldn't find that assignment in your open homework.", actions: [] };
      return { reply: `Nice. ${hit.title} is checked off.`, actions: [{ type: "complete_homework", targetId: hit.id, title: hit.title }] };
    }
    if (delMatch && !asking) {
      const rest = t.replace(/^(delete|remove|cancel|get rid of|clear|take off|drop)\b/, "");
      const when = findDate(rest, now);
      const evs = (data.events || []).filter((e) => !when || e.date === when.date);
      const hws = (data.homework || []).filter((h) => !when || h.due === when.date);
      const ev = best(evs, rest, (e) => e.title), hw = best(hws, rest, (h) => `${h.title} ${h.subject || ""}`);
      const wantsHw = /\b(homework|assignment)\b/.test(rest);
      const pick = wantsHw ? (hw ? ["homework", hw] : null) : ev ? ["event", ev] : hw ? ["homework", hw] : null;
      if (!pick) return { reply: "I couldn't find anything matching that to delete.", actions: [] };
      return { reply: `Deleted ${pick[1].title}.`, actions: [{ type: pick[0] === "event" ? "delete_event" : "delete_homework", targetId: pick[1].id, title: pick[1].title }] };
    }
    if (asking) return { reply: answer(t, data, now), actions: [] };

    // adding something
    const when = findDate(t, now);
    const time = findTime(t);
    const subj = findSubject(t, known);
    const testy = /\b(test|quiz|exam|midterm|final)\b/.test(t) && !/\b(study|studying|review|corrections)\b/.test(t);
    const isHw = !testy && (HW_WORDS.test(t) || (subj && !time));
    const dueMatch = t.match(/\bdue\b/);
    if (isHw) {
      const due = when ? when.date : iso(addDays(now, 1));
      let title = cleanTitle(text, [when?.match, time?.match, dueMatch?.[0], subj && new RegExp(`\\b(for |in )?${esc(subj.match)}( class)?\\b`, "i").exec(text)?.[0]]);
      title = title.replace(/\b(homework|assignment)\b$/i, "").trim() || (subj ? `${subj.subject} homework` : "Homework");
      if (/^(study|studying)\b/i.test(title) === false && /^for\b/i.test(title)) title = title.replace(/^for\s+/i, "");
      return {
        reply: `Added ${title}${subj && !title.toLowerCase().includes(subj.subject.toLowerCase()) ? ` for ${subj.subject}` : ""}, due ${due === iso(now) ? "today" : due === iso(addDays(now, 1)) ? "tomorrow" : DAY_NAMES[fromIso(due).getDay()]}.`,
        actions: [{ type: "add_homework", title: cap(title), date: due, subject: subj ? subj.subject : null, startTime: null, endTime: null, notes: null, targetId: null }],
      };
    }
    if (when || time) {
      const date = when ? when.date : iso(now);
      const title = cleanTitle(text, [when?.match, time?.match]) || "Event";
      return {
        reply: `Added ${title} ${date === iso(now) ? "today" : date === iso(addDays(now, 1)) ? "tomorrow" : `on ${DAY_NAMES[fromIso(date).getDay()]}`}${time ? ` at ${time12(time.start)}` : ""}.`,
        actions: [{ type: "add_event", title, date, startTime: time ? time.start : null, endTime: time ? time.end : null, subject: null, notes: null, targetId: null }],
      };
    }
    return null;
  }

  function understand(text, data, now = new Date()) {
    const parts = text.split(/(?:[.;!]\s+|\band also\b|\balso\b|\band then\b|,\s*and\s+(?=(?:add|put|mark|delete|remove|cancel|i have)\b)|\band\s+(?=(?:add|put|mark|delete|remove|cancel)\b))/i).map((s) => s.trim()).filter(Boolean);
    const results = parts.map((p) => one(p, data, now));
    const got = results.filter(Boolean);
    if (!got.length) {
      return { reply: "I didn't catch a date or what to add. Try something like \"Math worksheet due Friday\" or \"Soccer practice Saturday at 10\".", actions: [], unsure: true };
    }
    return { reply: got.map((r) => r.reply).join(" "), actions: got.flatMap((r) => r.actions) };
  }

  root.LocalAssistant = { understand, findDate, findTime };
})(typeof self !== "undefined" ? self : globalThis);
