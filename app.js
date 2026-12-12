(function () {
  "use strict";
  const E = window.SwimEngine;
  const $ = (id) => document.getElementById(id);
  const STORE = "swim-converter:v1";

  const saved = (() => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } })();
  const state = Object.assign(
    { gender: "M", course: "SCY", event: "50 Free", time: "", rgender: "M", rview: "BOTH", revents: "ALL", rbest: "ALL", paste: "" },
    saved
  );
  function save() { try { localStorage.setItem(STORE, JSON.stringify(state)); } catch { /* private mode */ } }

  let std = null;

  // ---------- Segmented controls ----------
  function setSegment(container, value) {
    const buttons = [...container.querySelectorAll("button")];
    const idx = Math.max(0, buttons.findIndex((b) => (b.dataset.value || b.id) === value));
    buttons.forEach((b, i) => b.setAttribute(b.getAttribute("role") === "tab" ? "aria-selected" : "aria-checked", String(i === idx)));
    container.style.setProperty("--n", buttons.length);
    container.style.setProperty("--i", idx);
  }
  function bindSegment(field, onChange) {
    const el = document.querySelector(`[data-field="${field}"]`);
    setSegment(el, state[field]);
    // Respond on press, not release.
    el.addEventListener("pointerdown", (e) => {
      const b = e.target.closest("button");
      if (!b || e.button !== 0) return;
      choose(b.dataset.value);
    });
    el.addEventListener("click", (e) => { // keyboard activation (pointer already handled)
      const b = e.target.closest("button");
      if (b && e.detail === 0) choose(b.dataset.value);
    });
    function choose(v) {
      if (state[field] === v) return;
      const prev = state[field];
      state[field] = v;
      setSegment(el, v);
      onChange(v, prev);
      save();
    }
  }

  // ---------- Tabs ----------
  const tabs = document.querySelector(".tabs");
  function showTab(name) {
    const convert = name !== "rank";
    $("panel-convert").hidden = !convert;
    $("panel-rank").hidden = convert;
    document.querySelector(".foot").hidden = !convert; // the Ranker has its own color legend
    setSegment(tabs, convert ? "tab-convert" : "tab-rank");
    if (location.hash !== (convert ? "" : "#rank")) history.replaceState(null, "", convert ? location.pathname : "#rank");
  }
  tabs.addEventListener("pointerdown", (e) => { const b = e.target.closest("button"); if (b && e.button === 0) showTab(b.id === "tab-rank" ? "rank" : "convert"); });
  tabs.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b && e.detail === 0) showTab(b.id === "tab-rank" ? "rank" : "convert"); });
  window.addEventListener("hashchange", () => showTab(location.hash === "#rank" ? "rank" : "convert"));

  // ---------- Converter ----------
  const COLUMNS = [["M", "SCY"], ["M", "LCM"], ["W", "SCY"], ["W", "LCM"]];

  function eventsFor(gender, course) {
    return std.order.filter((r) => r.gender === gender && r.course === course).map((r) => r.event);
  }

  // One table row per event, keyed by its SCY name, in CSV order.
  function canonicalEvents() {
    const seen = new Map();
    for (const r of std.order) {
      const scy = E.eventInCourse(r.event, r.course, "SCY");
      if (!seen.has(scy)) seen.set(scy, { scy, lcm: E.eventInCourse(scy, "SCY", "LCM") });
    }
    return [...seen.values()];
  }

  function fillEventSelect() {
    const sel = $("c-event");
    const list = eventsFor(state.gender, state.course);
    if (!list.includes(state.event)) state.event = list[0];
    sel.innerHTML = list.map((ev) => `<option${ev === state.event ? " selected" : ""}>${ev}</option>`).join("");
  }

  const stroke = (ev) => ev.split(" ").slice(1).join(" ");

  function renderConverter() {
    const input = $("c-time");
    const seconds = E.parseTime(state.time);
    const hint = $("c-hint");
    const hasRow = std.rows.has(`${state.gender}|${state.course}|${state.event}`);
    if (seconds == null || !hasRow) {
      $("c-result").hidden = true;
      hint.hidden = false;
      const bad = state.time.trim() && seconds == null && input.dataset.touched;
      hint.textContent = bad ? "That doesn't look like a time. Try 22.19 or 1:45.32." : "Enter a time like 22.19 or 1:45.32.";
      hint.classList.toggle("error", !!bad);
      input.setAttribute("aria-invalid", bad ? "true" : "false");
      return;
    }
    hint.hidden = true;
    input.setAttribute("aria-invalid", "false");

    const result = $("c-result");
    const from = { gender: state.gender, course: state.course, event: state.event };
    const cut = E.bestCut(std, from.gender, from.course, from.event, seconds);
    $("c-cut-name").innerHTML = `<span class="dot"></span>${esc(cut.made ? cut.name : `Slower than ${cut.name}`)}`;
    result.querySelector(".cut-card").className = `cut-card ${levelClass(cut)}`;
    $("c-cut-gap").textContent = `${E.formatGap(cut.gap)} ${cut.made ? "under" : "over"}`;

    let prevStroke = null;
    const rows = canonicalEvents().map(({ scy, lcm }) => {
      const label = scy === lcm ? scy : `${scy.split(" ")[0]}/${lcm}`;
      const s = stroke(scy);
      const cls = prevStroke && s !== prevStroke ? ' class="stroke-start"' : "";
      prevStroke = s;
      const cells = COLUMNS.map(([g, c]) => {
        const ev = c === "SCY" ? scy : lcm;
        const t = E.convert(std, from, { gender: g, course: c, event: ev }, seconds);
        const isSrc = g === from.gender && c === from.course && ev === from.event;
        return `<td class="${isSrc ? "src" : ""}${t == null ? " na" : ""}">${E.formatTime(t)}</td>`;
      }).join("");
      return `<tr${cls}><td class="ev">${label}</td>${cells}</tr>`;
    });
    $("c-body").innerHTML = rows.join("");
    if (result.hidden) { // re-run the arrive animation only when the result first appears
      const card = result.querySelector(".cut-card");
      card.style.animation = "none"; void card.offsetWidth; card.style.animation = "";
    }
    result.hidden = false;
  }

  function initConverter() {
    fillEventSelect();
    bindSegment("gender", () => { fillEventSelect(); renderConverter(); });
    bindSegment("course", (v, prev) => {
      state.event = E.eventInCourse(state.event, prev, v);
      fillEventSelect();
      renderConverter();
    });
    $("c-event").addEventListener("change", (e) => { state.event = e.target.value; save(); renderConverter(); });
    const input = $("c-time");
    input.value = state.time;
    input.addEventListener("input", () => { state.time = input.value; save(); renderConverter(); });
    input.addEventListener("blur", () => { input.dataset.touched = "1"; renderConverter(); });
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") input.blur(); });
    renderConverter();
  }

  // ---------- Ranker ----------
  function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

  // Color class for a cut: lvl-0 = no cut, lvl-1..9 = levels slowest → fastest.
  function levelClass(cut) {
    return `lvl-${cut && cut.made ? Math.min(cut.level + 1, 9) : 0}`;
  }
  function legendHtml() {
    const names = ["No cut", ...std.levels];
    return `<div class="legend" aria-label="Cut colors">${names
      .map((n, i) => `<span class="lvl-${Math.min(i, 9)}"><span class="dot"></span>${esc(n)}</span>`).join("")}</div>`;
  }

  function renderRanker() {
    const out = $("r-results");
    if (!state.paste.trim()) { out.innerHTML = ""; return; }
    const { swims, skipped } = E.parseSwimCloud(state.paste);
    const g = state.rgender;

    // Keep the best time per course + event.
    const best = new Map();
    for (const s of swims) {
      if (!std.rows.has(`${g}|${s.course}|${s.event}`)) {
        skipped.push(`${s.course} ${s.event} ${s.text} (no standards for this event)`);
        continue;
      }
      const k = `${s.course}|${s.event}`;
      if (!best.has(k) || s.seconds < best.get(k).seconds) best.set(k, s);
    }

    // Every swim, any gender or course, is placed on the Men's SCY 50 Free scale so they rank in one list.
    let hiddenByFilter = 0;
    let items = [...best.values()]
      .filter((s) => state.rview === "BOTH" || s.course === state.rview)
      .filter((s) => {
        const keep = state.revents !== "NCAA" || E.isNcaaEvent(s.event, s.course);
        if (!keep) hiddenByFilter++;
        return keep;
      })
      .map((s) => ({
        ...s,
        eq: E.convert(std, { gender: g, course: s.course, event: s.event }, { gender: "M", course: "SCY", event: "50 Free" }, s.seconds),
        cut: E.bestCut(std, g, s.course, s.event, s.seconds),
        pair: E.eventInCourse(s.event, s.course, "SCY"), // 400 Free LCM pairs with 500 Free SCY
      }))
      .filter((s) => s.eq != null);

    // Best course per event: keep only the faster-ranking course of each event.
    if (state.rbest === "BEST") {
      const byEvent = new Map();
      for (const s of items) if (!byEvent.has(s.pair) || s.eq < byEvent.get(s.pair).eq) byEvent.set(s.pair, s);
      items = [...byEvent.values()];
    }
    items.sort((a, b) => a.eq - b.eq);

    let html = "";
    if (items.length) {
      html += `<div class="rank-section"><h2 class="section-head">Ranked by Men's SCY 50 Free equivalent</h2><ol class="rank-list">`;
      items.forEach((s, i) => {
        const cutText = s.cut.made
          ? `<span class="dot"></span><b>${esc(s.cut.name)}</b> · ${E.formatGap(s.cut.gap)} under`
          : `<span class="dot"></span><b>No cut</b> · ${E.formatGap(s.cut.gap)} over ${esc(s.cut.name)}`;
        html += `<li class="rank-item ${levelClass(s.cut)}" style="animation-delay:${Math.min(i, 12) * 20}ms">
          <span class="rank-n">${i + 1}</span>
          <span class="rank-ev">${esc(s.event)} <em class="course-tag">${s.course}</em><span>${E.formatTime(s.seconds)}</span></span>
          <span class="rank-cut${s.cut.made ? "" : " over"}">${cutText}</span>
          <span class="rank-eq"><strong>${E.formatTime(s.eq)}</strong><small>Men's 50 SCY</small></span>
        </li>`;
      });
      html += `</ol></div>`;
      html += legendHtml();
    }
    if (!html) {
      const msg = best.size
        ? `No ${state.revents === "NCAA" ? "NCAA " : ""}${state.rview === "BOTH" ? "" : state.rview + " "}swims in this paste.`
        : "No swims found. Paste lines with an event and a time, like “100 Fly SCY 49.77”.";
      html = `<div class="rank-section"><div class="empty">${msg}</div></div>`;
    }
    if (hiddenByFilter) html += `<p class="skipped">${hiddenByFilter} non-NCAA event${hiddenByFilter > 1 ? "s" : ""} hidden.</p>`;
    if (skipped.length) html += `<p class="skipped">Skipped: ${skipped.map(esc).join("; ")}</p>`;
    out.innerHTML = html;
  }

  function initRanker() {
    bindSegment("rgender", renderRanker);
    bindSegment("rview", renderRanker);
    bindSegment("revents", renderRanker);
    bindSegment("rbest", renderRanker);
    const ta = $("r-paste");
    ta.value = state.paste;
    ta.addEventListener("input", () => { state.paste = ta.value; save(); renderRanker(); });
    renderRanker();
  }

  // ---------- Start ----------
  showTab(location.hash === "#rank" ? "rank" : "convert");
  fetch("data/standards.csv", { cache: "no-cache" })
    .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.text(); })
    .then((text) => {
      std = E.loadStandards(text);
      $("foot-levels").textContent = `Cuts, slowest to fastest: ${std.levels.join(" · ")}`;
      initConverter();
      initRanker();
    })
    .catch((err) => {
      const el = $("load-error");
      el.hidden = false;
      el.textContent = location.protocol === "file:"
        ? "Open this page through a web server (or GitHub Pages). Browsers block loading data/standards.csv from a file."
        : `Couldn't load the time standards (${err.message}).`;
    });
})();
