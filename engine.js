// Swim time engine: CSV loading, time parsing/formatting, and cut-based conversion.
// Works in the browser (window.SwimEngine) and in Node (module.exports) for tests.
(function (root) {
  "use strict";

  // Events that differ in distance between courses. Everything else has the same name in both.
  const SCY_TO_LCM = { "500 Free": "400 Free", "1000 Free": "800 Free", "1650 Free": "1500 Free" };
  const LCM_TO_SCY = Object.fromEntries(Object.entries(SCY_TO_LCM).map(([a, b]) => [b, a]));

  // ---------- Time text <-> seconds ----------

  function parseTime(text) {
    if (text == null) return null;
    const s = String(text).trim();
    if (!s) return null;
    let m = s.match(/^(\d{1,3}):([0-5]?\d)(?:\.(\d{1,2}))?$/);
    if (m) return +m[1] * 60 + +m[2] + hundredths(m[3]);
    m = s.match(/^(\d{1,4})(?:\.(\d{1,2}))?$/);
    if (m) return +m[1] + hundredths(m[2]);
    return null;
  }
  function hundredths(frac) {
    return frac ? +frac.padEnd(2, "0") / 100 : 0;
  }

  function formatTime(seconds) {
    if (seconds == null || !isFinite(seconds) || seconds <= 0) return "—";
    const total = Math.round(seconds * 100);
    const mins = Math.floor(total / 6000);
    const rest = total - mins * 6000;
    const secs = Math.floor(rest / 100);
    const hh = String(rest % 100).padStart(2, "0");
    return mins > 0 ? `${mins}:${String(secs).padStart(2, "0")}.${hh}` : `${secs}.${hh}`;
  }

  function formatGap(seconds) {
    return (Math.round(Math.abs(seconds) * 100) / 100).toFixed(2);
  }

  // ---------- CSV ----------

  function parseCsvLine(line) {
    const out = [];
    let cur = "", quoted = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (quoted) {
        if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (c === '"') quoted = false;
        else cur += c;
      } else if (c === '"') quoted = true;
      else if (c === ",") { out.push(cur); cur = ""; }
      else cur += c;
    }
    out.push(cur);
    return out.map((v) => v.trim());
  }

  // Returns { levels: [...names slowest→fastest], rows: Map("M|SCY|50 Free" -> [seconds|null,...]) }
  function loadStandards(csvText) {
    const lines = csvText.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
    const header = parseCsvLine(lines[0]);
    const levels = header.slice(3);
    const rows = new Map();
    const order = [];
    for (const line of lines.slice(1)) {
      const cells = parseCsvLine(line);
      const [g, c, ev] = cells;
      if (!g || !c || !ev) continue;
      const key = `${g.toUpperCase()}|${c.toUpperCase()}|${ev}`;
      rows.set(key, levels.map((_, i) => parseTime(cells[3 + i])));
      order.push({ gender: g.toUpperCase(), course: c.toUpperCase(), event: ev });
    }
    return { levels, rows, order };
  }

  // ---------- Engine ----------

  // Cuts for one row as [{level, time}] with blanks removed (slowest → fastest).
  function cutsFor(std, gender, course, event) {
    const row = std.rows.get(`${gender}|${course}|${event}`);
    if (!row) return null;
    return row.map((time, level) => ({ level, time })).filter((c) => c.time != null);
  }

  // A time's position on the level scale: 0 = slowest cut, levels-1 = fastest cut.
  // Between two cuts it is the fraction of the gap; past either end it keeps going,
  // using the gap between the two outermost cuts at that end as the ruler.
  function positionOf(std, gender, course, event, seconds) {
    const cuts = cutsFor(std, gender, course, event);
    if (!cuts || cuts.length < 2) return null;
    const n = cuts.length;
    let a, b;
    if (seconds >= cuts[0].time) { a = cuts[0]; b = cuts[1]; }
    else if (seconds <= cuts[n - 1].time) { a = cuts[n - 2]; b = cuts[n - 1]; }
    else {
      for (let i = 0; i < n - 1; i++) {
        if (seconds <= cuts[i].time && seconds >= cuts[i + 1].time) { a = cuts[i]; b = cuts[i + 1]; break; }
      }
    }
    const frac = (a.time - seconds) / (a.time - b.time);
    return a.level + frac * (b.level - a.level);
  }

  // The time at a given position in another event (inverse of positionOf).
  function timeAt(std, gender, course, event, pos) {
    const cuts = cutsFor(std, gender, course, event);
    if (!cuts || cuts.length < 2 || pos == null) return null;
    const n = cuts.length;
    let a, b;
    if (pos <= cuts[0].level) { a = cuts[0]; b = cuts[1]; }
    else if (pos >= cuts[n - 1].level) { a = cuts[n - 2]; b = cuts[n - 1]; }
    else {
      for (let i = 0; i < n - 1; i++) {
        if (pos >= cuts[i].level && pos <= cuts[i + 1].level) { a = cuts[i]; b = cuts[i + 1]; break; }
      }
    }
    const frac = (pos - a.level) / (b.level - a.level);
    const t = a.time - frac * (a.time - b.time);
    return t > 0 ? t : null;
  }

  function convert(std, from, to, seconds) {
    const pos = positionOf(std, from.gender, from.course, from.event, seconds);
    return timeAt(std, to.gender, to.course, to.event, pos);
  }

  // Highest cut the time makes (at or faster), and the margin.
  // { made: true, level, name, gap } or, if slower than every cut, { made: false, level, name, gap } vs. the slowest cut.
  function bestCut(std, gender, course, event, seconds) {
    const cuts = cutsFor(std, gender, course, event);
    if (!cuts || !cuts.length) return null;
    const t = round2(seconds);
    let best = null;
    for (const c of cuts) if (t <= round2(c.time)) best = c;
    if (best) return { made: true, level: best.level, name: std.levels[best.level], gap: round2(best.time - t) };
    const slowest = cuts[0];
    return { made: false, level: -1, name: std.levels[slowest.level], gap: round2(t - slowest.time) };
  }
  function round2(x) { return Math.round(x * 100) / 100; }

  function describeCut(cut) {
    if (!cut) return "";
    return `${formatGap(cut.gap)} ${cut.made ? "under" : "over"} ${cut.name}`;
  }

  // Name of the matching event in the other course ("500 Free" SCY <-> "400 Free" LCM).
  function eventInCourse(event, fromCourse, toCourse) {
    if (fromCourse === toCourse) return event;
    const map = fromCourse === "SCY" ? SCY_TO_LCM : LCM_TO_SCY;
    return map[event] || event;
  }

  // ---------- SwimCloud paste parser ----------

  const STROKES = [
    [/^(free(style)?|fr|fre)$/i, "Free"],
    [/^(back(stroke)?|bk|bac)$/i, "Back"],
    [/^(breast(stroke)?|br|bre)$/i, "Breast"],
    [/^(fly|butterfly|fl|bu)$/i, "Fly"],
    [/^(im|i\.m\.|individual|medley)$/i, "IM"],
  ];
  const COURSE_TOKENS = { Y: "SCY", SCY: "SCY", YD: "SCY", YDS: "SCY", YARD: "SCY", YARDS: "SCY", L: "LCM", LCM: "LCM", M: null, S: "SCM", SCM: "SCM" };
  const SCY_ONLY = new Set([500, 1000, 1650]);
  const LCM_ONLY = new Set([400, 800, 1500]);
  const TIME_RE = /^(\d{1,3}:[0-5]\d\.\d{2}|\d{1,2}\.\d{2})[A-Za-z*#^+]*$/;

  // Finds every "event ... time" pair in pasted text.
  // Returns { swims: [{event, course, seconds, text}], skipped: [strings] }
  function parseSwimCloud(text, defaultCourse = "SCY") {
    const tokens = String(text)
      .replace(/[ \t]/g, " ")
      .split(/[\s,|]+/)
      .filter(Boolean);
    const swims = [];
    const skipped = [];
    for (let i = 0; i < tokens.length; i++) {
      const dist = tokens[i].match(/^(25|50|100|200|400|500|800|1000|1500|1650)$/);
      if (!dist) continue;
      const d = +dist[1];
      let j = i + 1;
      let course = null;
      let courseTokenSeen = false;
      const ct = (tokens[j] || "").toUpperCase().replace(/[.]/g, "");
      if (ct in COURSE_TOKENS) { course = COURSE_TOKENS[ct]; courseTokenSeen = true; j++; }
      let stroke = null;
      for (const [re, name] of STROKES) if (re.test(tokens[j] || "")) { stroke = name; break; }
      if (!stroke) continue;
      j++;
      // "Individual Medley" is two words; "Free Relay" etc. are relays and are skipped.
      if (/^medley$/i.test(tokens[j] || "")) j++;
      if (/^relay$/i.test(tokens[j] || "")) { i = j; continue; }
      // A course letter may also come after the stroke ("50 Free Y").
      const ct2 = (tokens[j] || "").toUpperCase();
      if (!courseTokenSeen && ct2 in COURSE_TOKENS && ct2.length <= 3 && COURSE_TOKENS[ct2]) { course = COURSE_TOKENS[ct2]; j++; }
      if (!course) course = SCY_ONLY.has(d) ? "SCY" : LCM_ONLY.has(d) ? "LCM" : defaultCourse;
      // The time is the first time-looking token within the next few tokens.
      let seconds = null, timeText = null;
      for (let k = j; k < Math.min(tokens.length, j + 4); k++) {
        const tm = tokens[k].match(TIME_RE);
        if (tm) { seconds = parseTime(tm[1]); timeText = tm[1]; j = k; break; }
        if (/^(25|50|100|200|400|500|800|1000|1500|1650)$/.test(tokens[k])) break;
      }
      const label = `${d} ${stroke}`;
      if (seconds == null) continue;
      if (course === "SCM") { skipped.push(`${label} ${timeText} (short course meters isn't supported)`); i = j; continue; }
      if (d === 25) { skipped.push(`${label} ${timeText} (no standards for 25s)`); i = j; continue; }
      swims.push({ event: label, course, seconds, text: timeText });
      i = j;
    }
    return { swims, skipped };
  }

  // NCAA events: everything except the 1000 Free (SCY), 800 Free (LCM) and the 50s of stroke.
  const NON_NCAA = new Set(["SCY|1000 Free", "LCM|800 Free", "50 Back", "50 Breast", "50 Fly"]);
  function isNcaaEvent(event, course) {
    return !NON_NCAA.has(event) && !NON_NCAA.has(`${course}|${event}`);
  }

  const api = {
    parseTime, formatTime, formatGap, loadStandards, positionOf, timeAt, convert,
    bestCut, describeCut, eventInCourse, parseSwimCloud, isNcaaEvent,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SwimEngine = api;
})(this);
