// Running page: hover readout on the cumulative-miles chart, and the route heatmap.

(function chartHover() {
  const wrap = document.querySelector(".chartWrap");
  if (!wrap) return;
  const svgTop = wrap.querySelector(".chartTop");
  const svgBot = wrap.querySelector(".chartBottom");
  const tip = wrap.querySelector(".tooltip");
  const points = JSON.parse(document.querySelector(".chartData").textContent); // [date, day, cumulative, last7, avg30]
  const n = points.length;

  const W = svgTop.viewBox.baseVal.width;
  const d = wrap.dataset;
  const L = +d.left, R = +d.right;
  const x = (i) => L + (i / (n - 1)) * (W - L - R);
  const yTop = (v) => +d.topT + (1 - v / +d.cmax) * (+d.topB - +d.topT);
  const yBot = (v) => +d.botT + (1 - v / +d.rmax) * (+d.botB - +d.botT);
  const fmtDate = (s) => new Date(s + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  const set = (el, attrs) => { for (const k in attrs) el.setAttribute(k, attrs[k]); };

  function show(evt) {
    const svg = evt.currentTarget;
    const pt = svg.createSVGPoint();
    pt.x = evt.clientX;
    pt.y = evt.clientY;
    const local = pt.matrixTransform(svg.getScreenCTM().inverse());
    const i = Math.max(0, Math.min(n - 1, Math.round(((local.x - L) / (W - L - R)) * (n - 1))));
    const [date, day, cum, w7, w30] = points[i];
    const px = x(i);

    for (const s of [svgTop, svgBot]) set(s.querySelector(".crosshair"), { x1: px, x2: px, visibility: "visible" });
    set(svgTop.querySelector(".dotC"), { cx: px, cy: yTop(cum), visibility: "visible" });
    set(svgBot.querySelector(".dot7"), { cx: px, cy: yBot(w7), visibility: "visible" });
    set(svgBot.querySelector(".dot30"), { cx: px, cy: yBot(w30), visibility: "visible" });

    tip.innerHTML =
      `<div class="tipDate">${fmtDate(date)}</div>` +
      `<div><b>${cum.toLocaleString("en-US")}</b> mi total</div>` +
      `<div><span class="swatch swatch7"></span>${w7} mi last 7 days</div>` +
      `<div><span class="swatch swatch30"></span>${w30} mi/wk 30-day avg</div>` +
      (day > 0 ? `<div>${day} mi that day</div>` : "");
    tip.hidden = false;

    // Place the tooltip beside the crosshair, at the pointer's height within the card.
    const box = wrap.getBoundingClientRect();
    const frac = px / W;
    tip.style.left = `${frac * 100}%`;
    tip.style.top = `${Math.min(Math.max(evt.clientY - box.top, 40), box.height - 40)}px`;
    tip.style.transform = `translate(${frac > 0.6 ? "calc(-100% - 12px)" : "12px"}, -50%)`;
  }

  function hide() {
    for (const el of wrap.querySelectorAll(".crosshair, .dot")) el.setAttribute("visibility", "hidden");
    tip.hidden = true;
  }

  for (const svg of [svgTop, svgBot]) {
    svg.addEventListener("pointermove", show);
    svg.addEventListener("pointerdown", show);
    svg.addEventListener("pointerleave", hide);
  }
})();

const REDUCED_MOTION = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

(function yearTabs() {
  const tabs = [...document.querySelectorAll(".yearTab")];
  const panels = [...document.querySelectorAll(".yearPanel")];
  for (const tab of tabs) {
    tab.addEventListener("click", (e) => {
      const next = panels.find((p) => p.dataset.year === tab.dataset.year);
      const prev = panels.find((p) => !p.hidden);
      for (const t of tabs) t.setAttribute("aria-selected", String(t === tab));
      if (prev === next) return;
      // Restoring a saved place (a script click) switches at once; a real click fades.
      if (!e.isTrusted || REDUCED_MOTION) {
        for (const p of panels) p.hidden = p !== next;
        return;
      }
      prev.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, easing: "ease-in" }).onfinish = () => {
        for (const p of panels) p.hidden = p !== next;
        next.animate([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 220, easing: "ease-out" });
      };
    });
  }
})();

// "All" run list: click a column in the sort bar to sort by it; click again to flip the order.
// Runs missing a value (no heart rate) always go to the bottom. The list shows one page at a
// time (25, 50, 100 or all runs); only that page's rows are on the page, which keeps it quick.
(function sortableRuns() {
  const list = document.querySelector(".allRuns");
  const bar = document.querySelector(".sortBar");
  if (!list || !bar) return;
  const rows = [...list.children];
  const btns = [...bar.querySelectorAll(".sortBtn")];
  // On phones the list scrolls sideways; the pinned sort bar scrolls with it.
  const scroller = list.closest(".logScroll"), head = bar.closest(".logScrollHead");
  if (scroller && head) scroller.addEventListener("scroll", () => (head.scrollLeft = scroller.scrollLeft), { passive: true });
  const pager = document.querySelector(".logPager");
  const sizeSel = pager?.querySelector(".pagerSelect");
  let page = 0;
  const pageSize = () => (!sizeSel || sizeSel.value === "all" ? rows.length : Number(sizeSel.value));
  const render = () => {
    const size = pageSize();
    const pages = Math.max(1, Math.ceil(rows.length / size));
    page = Math.min(Math.max(0, page), pages - 1);
    const from = page * size, to = Math.min(rows.length, from + size);
    list.replaceChildren(...rows.slice(from, to));
    if (!pager) return;
    const info = pager.querySelector(".pagerInfo");
    info.textContent = `${from + 1}–${to} of ${rows.length}`;
    // Wide enough for the longest it can read ("351–382 of 382"), so the buttons don't shift.
    const n = String(rows.length).length;
    info.style.minWidth = `${n * 3 + 5}ch`;
    pager.querySelector('[data-page="prev"]').disabled = page === 0;
    pager.querySelector('[data-page="next"]').disabled = page >= pages - 1;
    pager.querySelectorAll(".pagerBtn").forEach((b) => (b.hidden = pages === 1));
  };
  // Fade out, swap rows while hidden, fade back in.
  const swap = (fn) => {
    if (REDUCED_MOTION) return fn();
    list.classList.add("sorting");
    clearTimeout(list._sortTimer);
    list._sortTimer = setTimeout(() => {
      fn();
      list.classList.remove("sorting");
    }, 150);
  };
  pager?.addEventListener("click", (e) => {
    const btn = e.target.closest(".pagerBtn");
    if (!btn || btn.disabled) return;
    page += btn.dataset.page === "next" ? 1 : -1;
    swap(render);
    // Back to the top of the list, so the new page starts at its first run.
    (head || list).scrollIntoView({ behavior: REDUCED_MOTION ? "auto" : "smooth", block: "start" });
  });
  sizeSel?.addEventListener("change", () => {
    page = 0;
    swap(render);
  });
  render();
  const value = (row, key) => {
    const v = row.dataset[key];
    if (key === "date") return v;
    return v === "" ? null : Number(v);
  };
  bar.addEventListener("click", (e) => {
    const btn = e.target.closest(".sortBtn");
    if (!btn) return;
    const key = btn.dataset.sort;
    const current = btn.getAttribute("aria-sort");
    const dir = current ? (current === "ascending" ? "desc" : "asc") : btn.dataset.first;
    btns.forEach((b) => b.removeAttribute("aria-sort"));
    btn.setAttribute("aria-sort", dir === "asc" ? "ascending" : "descending");
    const sign = dir === "asc" ? 1 : -1;
    const reorder = () => {
      rows.sort((r1, r2) => {
        const a = value(r1, key), b = value(r2, key);
        if (a == null) return b == null ? 0 : 1;
        if (b == null) return -1;
        return (typeof a === "string" ? a.localeCompare(b) : a - b) * sign;
      });
      page = 0;
      render();
    };
    swap(reorder);
  });
})();

// Months slide and fade open and closed instead of snapping.
(function smoothMonths() {
  if (REDUCED_MOTION) return;
  for (const details of document.querySelectorAll("details.month")) {
    const summary = details.querySelector("summary");
    const body = details.querySelector(".runList");
    let anim = null;
    summary.addEventListener("click", (e) => {
      e.preventDefault();
      const opening = !details.open || details.classList.contains("closing");
      const start = details.offsetHeight;
      anim?.cancel();
      details.classList.remove("closing");
      details.style.overflow = "hidden";
      if (opening) details.open = true;
      else details.classList.add("closing");
      const end = opening ? summary.offsetHeight + body.offsetHeight + parseFloat(getComputedStyle(body).marginTop || 0) : summary.offsetHeight;
      anim = details.animate([{ height: start + "px" }, { height: end + "px" }], { duration: 280, easing: "cubic-bezier(.2,.7,.2,1)" });
      body.animate([{ opacity: opening ? 0 : 1 }, { opacity: opening ? 1 : 0 }], { duration: opening ? 280 : 180, easing: "ease", fill: "forwards" })
        .onfinish = (ev) => ev.target.cancel();
      anim.onfinish = () => {
        if (!opening) details.open = false;
        details.classList.remove("closing");
        details.style.overflow = "";
        anim = null;
      };
    });
  }
})();

// Coming back from a run's page (by its "All runs" link or the browser's back button)
// returns to the same year, open months and scroll position.
(function rememberPlace() {
  const list = document.querySelector(".yearPanel");
  if (!list) return;
  const KEY = "runningPlace";
  const months = () => [...document.querySelectorAll("details.month")];

  const save = () => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify({
        y: window.scrollY,
        year: document.querySelector('.yearTab[aria-selected="true"]')?.dataset.year,
        open: months().map((d) => d.open),
      }));
    } catch (e) {}
  };
  window.addEventListener("pagehide", save);
  document.addEventListener("click", (e) => {
    if (e.target.closest("a")) save();
  });

  let fromRun = false;
  try {
    fromRun = /\/running\/[^/]+\/?$/.test(new URL(document.referrer).pathname);
  } catch (e) {}
  const nav = performance.getEntriesByType("navigation")[0];
  if (!fromRun && nav?.type !== "back_forward") return;

  let place;
  try {
    place = JSON.parse(sessionStorage.getItem(KEY));
  } catch (e) {}
  if (!place) return;
  if (place.year) document.querySelector(`.yearTab[data-year="${place.year}"]`)?.click();
  const all = months();
  if (place.open?.length === all.length) all.forEach((d, i) => (d.open = place.open[i]));
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  window.scrollTo(0, place.y);
})();

// "Color by" on a run page: redraws the route in short pieces shaded by pace, heart rate or
// elevation, from amber (easier / lower) to dark red (faster / harder / higher), scaled to
// this run's own range.
// Splits table on a run page: hovering a row previews that mile on the map (outlined, the
// rest of the route faded); clicking keeps it. Click it again, or press Escape, to clear.
// Parts hidden for privacy have no route to show.
function splitHighlight(map) {
  const el = document.getElementById("runMap");
  const rows = [...document.querySelectorAll(".splits tbody tr[data-from]")];
  if (!el.dataset.colorRoute || !rows.length) return;
  const segs = JSON.parse(el.dataset.colorRoute);
  // Two layers: the usual look under the replay trail, and the replay look above it.
  map.createPane("split");
  map.getPane("split").style.zIndex = 440;
  map.createPane("splitTop");
  map.getPane("splitTop").style.zIndex = 460;
  const renderer = L.canvas({ pane: "split", padding: 0.5 });
  const rendererTop = L.canvas({ pane: "splitTop", padding: 0.5 });
  const group = L.layerGroup().addTo(map);
  let selected = null;
  // Where the 90th percentile pace was run (miles in); a split with a star gets a star on the map there too.
  const fastAt = (el.dataset.fastAt || "").split(",").filter(Boolean).map(Number);
  const starIcon = L.divIcon({ className: "fastStar", html: "\u2605\uFE0E", iconSize: [22, 22], iconAnchor: [11, 11] });
  // The route point nearest each of those spots in this mile (none if that part is hidden for privacy).
  const starsFor = (row) => {
    const from = Number(row.dataset.from), to = Number(row.dataset.to);
    const pts = segs.flat().filter((p) => p[6] != null);
    const stars = [];
    for (const m of fastAt) {
      if (m < from || m > to) continue;
      let best = null;
      for (const p of pts) if (!best || Math.abs(p[6] - m) < Math.abs(best[6] - m)) best = p;
      if (best && Math.abs(best[6] - m) <= 0.05) stars.push(best);
    }
    return stars;
  };

  const piecesFor = (row) => {
    const from = Number(row.dataset.from), to = Number(row.dataset.to);
    return segs
      .map((seg) => seg.filter((p) => p[6] != null && p[6] >= from && p[6] <= to).map((p) => p.slice(0, 2)))
      .filter((pts) => pts.length > 1);
  };
  // Show one mile outlined (white casing under a bold dark line) with the rest faded; null shows none.
  // Once the replay reaches the start of that mile, it fades to a white line with a dark casing,
  // drawn above the replay trail, so it stands out from the route layers underneath.
  const setLook = (top, fade) => {
    for (const [name, on] of [["split", !top], ["splitTop", top]]) {
      const pane = map.getPane(name);
      pane.style.transition = fade && !REDUCED_MOTION ? "opacity 400ms ease" : "none";
      pane.style.opacity = on ? "1" : "0";
    }
  };
  let shown = null, shownReached = false;
  const reached = (row) => !!row && el.classList.contains("replayOn") && el._replayMiles != null && el._replayMiles >= Number(row.dataset.from);
  const show = (row) => {
    group.clearLayers();
    const pieces = row ? piecesFor(row) : [];
    el.classList.toggle("splitFocus", pieces.length > 0);
    const replay = reached(row);
    shown = row;
    shownReached = replay;
    const line = (pts, r, pane, color, weight, opacity) =>
      L.polyline(pts, { renderer: r, pane, color, weight, opacity, lineCap: "round", lineJoin: "round", interactive: false }).addTo(group);
    for (const pts of pieces) {
      line(pts, renderer, "split", "#ffffff", 10, 0.95);
      line(pts, renderer, "split", "#111111", 5, 1);
      line(pts, rendererTop, "splitTop", "#111111", 10, 0.95);
      line(pts, rendererTop, "splitTop", "#ffffff", 5, 1);
    }
    setLook(replay, false);
    if (row && pieces.length) for (const p of starsFor(row)) L.marker([p[0], p[1]], { icon: starIcon, interactive: false, keyboard: false }).addTo(group);
    return pieces;
  };
  el.addEventListener("replaychange", () => show(selected));
  // As the replay moves, fade the shown mile to the other look when the dot enters or leaves it.
  el.addEventListener("replaymove", () => {
    if (!shown) return;
    const r = reached(shown);
    if (r !== shownReached) (shownReached = r), setLook(r, true);
  });
  const select = (row) => {
    selected?.classList.remove("splitSelected");
    selected = row;
    row?.classList.add("splitSelected");
    const pieces = show(row);
    // Only move the map if that mile is off screen, zooming out just enough to include it.
    if (pieces.length) {
      const bounds = L.latLngBounds(pieces.flat());
      if (!map.getBounds().contains(bounds)) map.fitBounds(L.latLngBounds(map.getBounds().getSouthWest(), map.getBounds().getNorthEast()).extend(bounds), { padding: [10, 10] });
    }
  };
  const toggle = (row) => select(row === selected ? null : row);
  for (const row of rows) {
    row.tabIndex = 0;
    row.addEventListener("mouseenter", () => show(row));
    row.addEventListener("mouseleave", () => show(selected));
    row.addEventListener("click", () => toggle(row));
    row.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        toggle(row);
      }
    });
  }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") select(null);
  });
}

// Replay on a run page: a play button on the map traces the run from start to finish
// (about 15 seconds), with a moving dot and a readout of distance, time, pace and heart rate.
// Replay icons, drawn as SVG (symbol characters like the play triangle show up as emoji on some phones).
const REPLAY_ICONS = {
  play: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3.2v9.6L12.6 8z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 3h2.4v10H4.5zM9.1 3h2.4v10H9.1z" fill="currentColor"/></svg>',
  replay: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8a4.5 4.5 0 1 0 1.4-3.3M4.2 2.2v2.9h2.9" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  close: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
};

function routeReplay(map) {
  const el = document.getElementById("runMap");
  if (!el.dataset.colorRoute) return;
  const segs = JSON.parse(el.dataset.colorRoute).filter((seg) => seg.length > 1 && seg[0][5] != null);
  if (!segs.length) return;
  const start = segs[0][0][5], end = segs.at(-1).at(-1)[5];
  if (!(end > start)) return;
  const DURATION = 15000; // ms for the whole run

  const fmtTime = (sec) => {
    sec = Math.max(0, Math.round(sec));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
  };
  const fmtPace = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")} /mi`;

  // Its own layer on top, so it draws over the (dimmed) route or the colored route.
  map.createPane("replay");
  map.getPane("replay").style.zIndex = 450;
  const replayRenderer = L.canvas({ pane: "replay", padding: 0.5 });
  // The trail is drawn piece by piece, so each piece can take the "Color by" color (pace,
  // heart rate or elevation) of that stretch; with no coloring it's a dark line.
  const trail = L.layerGroup();
  const lineOpts = (color) => ({ renderer: replayRenderer, pane: "replay", color, weight: 5, opacity: 0.95, lineCap: "round", lineJoin: "round", interactive: false });
  const colorAt = (p, prev) => (el._trailColor && (el._trailColor(p) || (prev && el._trailColor(prev)))) || "#1a0a00";
  const tails = segs.map(() => L.polyline([], lineOpts("#1a0a00")));
  let drawn = segs.map(() => 0);
  const resetTrail = () => {
    trail.clearLayers();
    drawn = segs.map(() => 0);
  };
  el.addEventListener("routecolorchange", () => {
    resetTrail();
    if (map.hasLayer(head)) render();
  });
  const head = L.circleMarker(segs[0][0].slice(0, 2), { renderer: replayRenderer, pane: "replay", radius: 7, color: "#ffffff", weight: 3, fillColor: "#c62828", fillOpacity: 1, interactive: false });

  // The control: play/pause button, progress bar and readout, bottom-left of the map.
  const Control = L.Control.extend({
    options: { position: "bottomleft" },
    onAdd() {
      const box = L.DomUtil.create("div", "replayControl");
      box.innerHTML = `<button type="button" class="replayBtn" aria-label="Play the run">${REPLAY_ICONS.play}</button><button type="button" class="replayReset" aria-label="Stop and show the whole route" title="Show the whole route" hidden>${REPLAY_ICONS.close}</button><span class="replayInfo"><span class="replayBar"><span></span></span><span class="replayText">Play the run</span></span>`;
      L.DomEvent.disableClickPropagation(box);
      L.DomEvent.disableScrollPropagation(box);
      return box;
    },
  });
  const ctrl = new Control().addTo(map);
  const box = ctrl.getContainer();
  const btn = box.querySelector(".replayBtn");
  const resetBtn = box.querySelector(".replayReset");
  const bar = box.querySelector(".replayBar span");
  const text = box.querySelector(".replayText");

  // Where the runner is at elapsed time t: segment, index and the point between two samples.
  const locate = (t) => {
    for (let si = 0; si < segs.length; si++) {
      const seg = segs[si];
      if (t > seg.at(-1)[5] && si < segs.length - 1) continue;
      let lo = 0, hi = seg.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (seg[mid][5] <= t) lo = mid;
        else hi = mid - 1;
      }
      const a = seg[lo], b = seg[Math.min(lo + 1, seg.length - 1)];
      const f = b[5] > a[5] ? Math.max(0, Math.min(1, (t - a[5]) / (b[5] - a[5]))) : 0;
      const lerp = (i) => (a[i] == null || b[i] == null ? a[i] ?? b[i] : a[i] + (b[i] - a[i]) * f);
      return { si, i: lo, pos: [lerp(0), lerp(1)], miles: lerp(6), pace: a[2], hr: a[3] };
    }
  };

  let playing = false, t = start, last = 0, raf = 0;
  const overlay = map.getPanes().overlayPane;
  const render = () => {
    const at = locate(t);
    let restart = false;
    for (let si = 0; si < segs.length; si++) {
      const target = si < at.si ? segs[si].length - 1 : si > at.si ? 0 : at.i;
      if (drawn[si] > target) restart = true;
    }
    if (restart) resetTrail();
    segs.forEach((seg, si) => {
      const target = si < at.si ? seg.length - 1 : si > at.si ? 0 : at.i;
      for (let i = drawn[si] + 1; i <= target; i++) {
        L.polyline([seg[i - 1].slice(0, 2), seg[i].slice(0, 2)], lineOpts(colorAt(seg[i], seg[i - 1]))).addTo(trail);
      }
      drawn[si] = Math.max(drawn[si], target);
      if (si === at.si) {
        const next = seg[Math.min(at.i + 1, seg.length - 1)];
        tails[si].setLatLngs([seg[at.i].slice(0, 2), at.pos]).setStyle({ color: colorAt(next, seg[at.i]) });
      } else tails[si].setLatLngs([]);
    });
    head.setLatLng(at.pos);
    // Tell the splits table how far the replay has got (miles in).
    el._replayMiles = at.miles;
    el.dispatchEvent(new Event("replaymove"));
    bar.style.width = `${((t - start) / (end - start)) * 100}%`;
    text.textContent = [
      `${(at.miles ?? 0).toFixed(2)} mi`,
      fmtTime(t),
      at.pace ? fmtPace(at.pace) : null,
      at.hr ? `${at.hr} bpm` : null,
    ].filter(Boolean).join(" · ");
  };
  // Back to the start: no trail or dot, the whole route at full strength.
  const reset = () => {
    playing = false;
    cancelAnimationFrame(raf);
    t = start;
    show(false);
    resetTrail();
    bar.style.width = "0%";
    text.textContent = "Play the run";
    btn.innerHTML = REPLAY_ICONS.play;
    btn.setAttribute("aria-label", "Play the run");
  };
  const show = (on) => {
    resetBtn.hidden = !on;
    overlay.style.transition = "opacity 250ms ease";
    overlay.style.opacity = on ? "0.3" : "1";
    on ? trail.addTo(map) : trail.remove();
    tails.forEach((l) => (on ? l.addTo(map) : l.remove()));
    on ? head.addTo(map) : head.remove();
    // Tell the splits table, so a highlighted mile switches to white over the replay.
    const mapEl = document.getElementById("runMap");
    if (mapEl) mapEl._replayMiles = on ? locate(t).miles : null;
    if (mapEl && mapEl.classList.contains("replayOn") !== on) {
      mapEl.classList.toggle("replayOn", on);
      mapEl.dispatchEvent(new Event("replaychange"));
    }
  };
  const frame = (now) => {
    if (!playing) return;
    t = Math.min(end, t + ((now - last) / DURATION) * (end - start));
    last = now;
    render();
    if (t >= end) {
      playing = false;
      btn.innerHTML = REPLAY_ICONS.replay;
      btn.setAttribute("aria-label", "Replay the run");
      fadeOut();
      return;
    }
    raf = requestAnimationFrame(frame);
  };
  // At the finish, hold a moment, then fade the trail away and bring the route (and its
  // "Color by" colors, and any highlighted split) back, as if it had never been played.
  let fadeTimer = 0;
  const replayPane = map.getPane("replay");
  const cancelFade = () => {
    clearTimeout(fadeTimer);
    replayPane.style.transition = "";
    replayPane.style.opacity = "";
  };
  const fadeOut = () => {
    cancelFade();
    fadeTimer = setTimeout(() => {
      replayPane.style.transition = "opacity 600ms ease";
      replayPane.style.opacity = "0";
      overlay.style.transition = "opacity 600ms ease";
      overlay.style.opacity = "1";
      fadeTimer = setTimeout(() => {
        reset();
        cancelFade();
      }, 650);
    }, 900);
  };
  const pause = () => {
    cancelFade();
    playing = false;
    cancelAnimationFrame(raf);
    btn.innerHTML = REPLAY_ICONS.play;
    btn.setAttribute("aria-label", "Resume");
  };
  btn.addEventListener("click", () => {
    if (playing) return pause();
    cancelFade();
    if (t >= end || !map.hasLayer(head)) {
      t = start;
      show(true);
    }
    playing = true;
    btn.innerHTML = REPLAY_ICONS.pause;
    btn.setAttribute("aria-label", "Pause");
    last = performance.now();
    raf = requestAnimationFrame(frame);
  });
  resetBtn.addEventListener("click", () => (cancelFade(), reset()));
  // Click or drag along the bar to jump around the run. Grabbing it while playing pauses,
  // so the dot follows your finger instead of fighting the animation.
  const track = box.querySelector(".replayBar");
  const seek = (e) => {
    const r = track.getBoundingClientRect();
    if (fadeTimer) (cancelFade(), (fadeTimer = 0), (overlay.style.opacity = "0.3"));
    if (!map.hasLayer(head)) show(true);
    t = start + Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (end - start);
    render();
    if (!playing) {
      btn.innerHTML = t < end ? REPLAY_ICONS.play : REPLAY_ICONS.replay;
      btn.setAttribute("aria-label", t < end ? "Resume" : "Replay the run");
    }
  };
  let dragging = false;
  track.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (playing) pause();
    dragging = true;
    track.setPointerCapture(e.pointerId);
    track.classList.add("dragging");
    seek(e);
  });
  track.addEventListener("pointermove", (e) => dragging && seek(e));
  const stop = () => {
    dragging = false;
    track.classList.remove("dragging");
  };
  track.addEventListener("pointerup", stop);
  track.addEventListener("pointercancel", stop);
  // Arrow keys step through the run too.
  track.tabIndex = 0;
  track.setAttribute("role", "slider");
  track.setAttribute("aria-label", "Position in the run");
  track.addEventListener("keydown", (e) => {
    const step = { ArrowRight: 0.02, ArrowLeft: -0.02 }[e.key];
    if (!step) return;
    e.preventDefault();
    if (playing) pause();
    if (fadeTimer) (cancelFade(), (fadeTimer = 0), (overlay.style.opacity = "0.3"));
    if (!map.hasLayer(head)) show(true);
    t = Math.max(start, Math.min(end, t + step * (end - start)));
    render();
  });
}

function routeColors(map, plain, renderer) {
  const el = document.getElementById("runMap");
  const select = document.querySelector(".routeColorSelect");
  const legend = document.querySelector(".paceLegend");
  if (!el.dataset.colorRoute || !select) return;
  const segs = JSON.parse(el.dataset.colorRoute); // [[[lat, lng, sec/mi, bpm, ft, sec, mi, spm], ...], ...]
  // Grade (percent uphill or downhill) at each point, over about 250 ft either side; stored at index 8.
  for (const seg of segs) {
    seg.forEach((p, k) => {
      if (p[4] == null || p[6] == null) return (p[8] = null);
      let a = k, b = k;
      while (a > 0 && p[6] - seg[a - 1][6] <= 0.05 && seg[a - 1][4] != null) a--;
      while (b < seg.length - 1 && seg[b + 1][6] - p[6] <= 0.05 && seg[b + 1][4] != null) b++;
      const run = (seg[b][6] - seg[a][6]) * 5280;
      p[8] = run > 100 ? ((seg[b][4] - seg[a][4]) / run) * 100 : null;
    });
  }
  const fmtPace = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")} /mi`;
  // For each option: which value and how to label it. The scale always runs green (low number)
  // to red (high number): faster pace, lower heart rate, lower ground and downhill are green.
  const METRICS = {
    pace: { i: 2, fmt: fmtPace, lowLabel: "faster", highLabel: "slower" },
    hr: { i: 3, fmt: (v) => `${Math.round(v)} bpm`, lowLabel: "lower", highLabel: "higher" },
    elev: { i: 4, fmt: (v) => `${Math.round(v)} ft`, lowLabel: "lower", highLabel: "higher" },
    cadence: { i: 7, fmt: (v) => `${Math.round(v)} spm`, lowLabel: "lower", highLabel: "higher" },
    grade: { i: 8, fmt: (v) => `${v > 0 ? "+" : ""}${v.toFixed(1)}%`, lowLabel: "downhill", highLabel: "uphill", symmetric: true },
  };
  // Green -> yellow -> red.
  const STOPS = [[46, 158, 68], [240, 196, 45], [198, 40, 40]];
  const mix = (t) => {
    const [a, b, f] = t < 0.5 ? [STOPS[0], STOPS[1], t * 2] : [STOPS[1], STOPS[2], (t - 0.5) * 2];
    return `rgb(${a.map((c, i) => Math.round(c + (b[i] - c) * f)).join(",")})`;
  };
  const layers = {};

  // Build a metric's colored layer the first time it's picked.
  const build = (key) => {
    const m = METRICS[key];
    const vals = segs.flat().map((p) => p[m.i]).filter((v) => v != null).sort((a, b) => a - b);
    if (vals.length < 5) return null;
    // Ignore the top and bottom 5% (GPS blips, stoplights) when setting the scale.
    let lo = vals[Math.floor(vals.length * 0.05)], hi = vals[Math.floor(vals.length * 0.95)];
    // Grade is centered on flat (yellow), so uphill and downhill are judged the same way.
    if (m.symmetric) {
      const g = Math.max(1, Math.abs(lo), Math.abs(hi));
      lo = -g;
      hi = g;
    }
    const color = (v) => mix(Math.max(0, Math.min(1, (v - lo) / Math.max(m.symmetric ? 0.1 : 1, hi - lo))));
    const layer = L.layerGroup();
    for (const seg of segs) {
      for (let i = 1; i < seg.length; i++) {
        const v = seg[i][m.i] ?? seg[i - 1][m.i];
        if (v == null) continue;
        // Leaflet wants plain [lat, lng] pairs, not the extra values.
        L.polyline([seg[i - 1].slice(0, 2), seg[i].slice(0, 2)], { renderer, color: color(v), weight: 5, opacity: 1, lineCap: "round", interactive: false }).addTo(layer);
      }
    }
    // Legend runs low (green, left) to high (red, right).
    const [easyVal, hardVal] = [lo, hi];
    const colorOf = (p) => (p[m.i] == null ? null : color(p[m.i]));
    return { layer, colorOf, legend: [m.lowLabel, m.fmt(easyVal), m.fmt(hardVal), m.highLabel] };
  };

  // Hide options this run has no data for.
  for (const opt of select.options) {
    if (opt.value !== "none" && !segs.flat().some((p) => p[METRICS[opt.value].i] != null)) opt.hidden = true;
  }

  let shown = null;
  const update = () => {
    const key = select.value;
    if (shown) shown.layer.remove();
    shown = null;
    if (key !== "none") {
      if (!(key in layers)) layers[key] = build(key);
      shown = layers[key];
    }
    plain.forEach((l) => (shown ? l.remove() : l.addTo(map)));
    if (shown) {
      shown.layer.addTo(map);
      const [a, b, c, d] = shown.legend;
      legend.querySelector(".legendLowLabel").textContent = a;
      legend.querySelector(".legendLow").textContent = b;
      legend.querySelector(".legendHigh").textContent = c;
      legend.querySelector(".legendHighLabel").textContent = d;
    }
    legend.hidden = !shown;
    // The replay trail uses the same colors.
    el._trailColor = shown ? shown.colorOf : null;
    el.dispatchEvent(new Event("routecolorchange"));
  };
  // Every run page starts plain (None); the choice isn't carried between runs.
  select.value = "none";
  select.addEventListener("change", update);
  update();
}

(async function routeMap() {
  const el = document.getElementById("runMap");
  if (!el || !window.L) return;
  // A single run's page carries its own route; the Running page loads every route.
  const single = "segments" in el.dataset;
  const encoded = single ? JSON.parse(el.dataset.segments) : await fetch(el.dataset.routes).then((r) => r.json());
  if (!encoded.length) {
    const card = el.closest(".mapCard");
    if (card) card.hidden = true;
    return;
  }
  // The Running page's routes come as [date, polyline]; a run page's are plain polylines.
  const dated = encoded.map((r) => (Array.isArray(r) ? { date: r[0], pts: decodePolyline(r[1]) } : { date: "", pts: decodePolyline(r) }));
  const routes = dated.map((r) => r.pts);

  // The full-page map (/running/map/) lets the scroll wheel zoom; on the Running page it would
  // hijack scrolling, so there it's off.
  const full = "full" in el.dataset;
  const map = L.map(el, { scrollWheelZoom: full, preferCanvas: true, zoomSnap: 0.25 });
  // OpenStreetMap tiles (shown in greyscale via CSS so the routes stand out).
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);

  const renderer = L.canvas({ padding: 0.5 });
  if (single) {
    const plain = routes.map((pts) => L.polyline(pts, { renderer, color: "#e04f0a", weight: 4, opacity: 0.9, interactive: false }).addTo(map));
    // A little zoomed out, with extra room at the bottom so the play button and progress
    // bar (bottom left) don't sit on top of the route.
    map.fitBounds(L.latLngBounds(routes.flat()), { paddingTopLeft: [30, 30], paddingBottomRight: [30, 80] });
    routeColors(map, plain, renderer);
    routeReplay(map);
    splitHighlight(map);
    return;
  }

  // A heat map in the style of Strava's: the more passes, the hotter the color, on a dark map.
  // The full-size map's first dropdown can switch it to Stacked (below).
  // The range picker (lifetime, 365 days, 24/12/4 weeks) redraws just the runs in that window.
  el.classList.add("heatMap");
  const rangePicker = document.querySelector(".mapRangeSelect");
  const RANGE_KEY = "mapRange";
  for (const r of dated) r.mid = r.pts[Math.floor(r.pts.length / 2)];
  const inBounds = (p, b) => p[0] >= b[0][0] - 0.05 && p[0] <= b[1][0] + 0.05 && p[1] >= b[0][1] - 0.05 && p[1] <= b[1][1] + 0.05;
  const sinceFor = (days) => {
    if (!days) return "";
    const d = new Date((el.dataset.today || new Date().toISOString().slice(0, 10)) + "T12:00:00Z");
    d.setUTCDate(d.getUTCDate() - (days - 1));
    return d.toISOString().slice(0, 10);
  };
  // Every pass over a pixel adds heat. Laps and out-and-backs in one run each count: coming
  // back to a pixel after 120 m or more is another pass. The colors run from one pass to the
  // most-run spot on screen, so they're worked out again whenever the map moves or zooms.
  const STEP = 10, NEW_PASS = 120; // meters
  const LEAST_HOT = 8; // the hottest color takes at least this many passes
  const HEAT = [ // how hot (0 to 1), then red, green, blue, opacity
    [0, 252, 76, 2, 0],
    [0.12, 200, 50, 0, 0.55],
    [0.4, 252, 76, 2, 0.9],
    [0.7, 255, 160, 50, 1],
    [1, 255, 250, 215, 1],
  ];
  const STACK = [224, 79, 10]; // Stacked's orange (#e04f0a)
  const heatColors = new Uint8ClampedArray(256 * 4);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    const k = Math.max(1, HEAT.findIndex((h) => h[0] >= t));
    const [a, b] = [HEAT[k - 1], HEAT[k]];
    const f = (t - a[0]) / (b[0] - a[0]);
    for (let c = 1; c <= 4; c++) heatColors[i * 4 + c - 1] = (a[c] + (b[c] - a[c]) * f) * (c === 4 ? 255 : 1);
  }
  const heatPixels = new Uint32Array(heatColors.buffer); // the same colors, one number each (quick to copy)
  // Each route as even steps, in map pixels at zoom 0.
  for (const r of dated) {
    const at = (p) => map.project(p, 0);
    const first = at(r.pts[0]);
    r.steps = [first.x, first.y];
    for (let i = 1; i < r.pts.length; i++) {
      const a = at(r.pts[i - 1]), b = at(r.pts[i]);
      const n = Math.max(1, Math.round(map.distance(r.pts[i - 1], r.pts[i]) / STEP));
      for (let k = 1; k <= n; k++) r.steps.push(a.x + ((b.x - a.x) * k) / n, a.y + ((b.y - a.y) * k) / n);
    }
  }
  const canvas = document.createElement("canvas");
  let overlay = null, drawn = null;
  // Draws Heat, or Stacked: one orange, see-through, that gets darker with every pass.
  const drawHeat = (stacked) => {
    const zoom = map.getZoom();
    // A bit more than the screen, so there's heat to drag into view.
    const size = map.getSize(), pad = size.multiplyBy(0.25).round();
    const corner = map.project(map.getCenter(), zoom).subtract(size.divideBy(2)).subtract(pad);
    const full = size.add(pad.multiplyBy(2));
    // Sharp on good screens, within reason on very big ones.
    const sharp = Math.min(2, window.devicePixelRatio || 1, Math.max(1, Math.sqrt(3e6 / (full.x * full.y))));
    const W = Math.round(full.x * sharp), H = Math.round(full.y * sharp);
    if (!W || !H) return;
    const scale = map.getZoomScale(zoom, 0) * sharp, left = corner.x * sharp, top = corner.y * sharp;
    const heat = new Float32Array(W * H), lastRun = new Int32Array(W * H), lastStep = new Int32Array(W * H);
    const reach = Math.max(1, Math.round(sharp)), again = NEW_PASS / STEP;
    const since = sinceFor(Number(rangePicker?.value) || 0);
    dated.forEach((r, n) => {
      if (since && r.date < since) return;
      const run = n + 1, s = r.steps;
      let px = s[0] * scale - left, py = s[1] * scale - top;
      for (let i = 2; i < s.length; i += 2) {
        const x = s[i] * scale - left, y = s[i + 1] * scale - top;
        if (Math.max(x, px) > 0 && Math.min(x, px) < W && Math.max(y, py) > 0 && Math.min(y, py) < H) {
          const parts = Math.max(1, Math.ceil(Math.max(Math.abs(x - px), Math.abs(y - py))));
          for (let k = 1; k <= parts; k++) {
            const cx = Math.round(px + ((x - px) * k) / parts), cy = Math.round(py + ((y - py) * k) / parts);
            for (let dy = -reach; dy <= reach; dy++) {
              for (let dx = -reach; dx <= reach; dx++) {
                const qx = cx + dx, qy = cy + dy;
                if (dx * dx + dy * dy > reach * reach || qx < 0 || qy < 0 || qx >= W || qy >= H) continue;
                const q = qy * W + qx;
                if (lastRun[q] !== run || i / 2 - lastStep[q] >= again) heat[q]++;
                lastRun[q] = run;
                lastStep[q] = i / 2;
              }
            }
          }
        }
        px = x;
        py = y;
      }
    });
    // Soften the edges into a glow.
    const soft = new Float32Array(W * H);
    for (const [from, to, step] of [[heat, soft, 1], [soft, heat, W]]) {
      for (let q = step; q < from.length - step; q++) to[q] = (from[q - step] + 2 * from[q] + from[q + step]) / 4;
    }
    // The hottest color goes to the top 1% of what's on screen, not one freak pixel.
    const onScreen = [];
    const mx = pad.x * sharp, my = pad.y * sharp;
    for (let y = Math.ceil(my); y < H - my; y++) for (let x = Math.ceil(mx); x < W - mx; x++) if (heat[y * W + x] >= 0.5) onScreen.push(heat[y * W + x]);
    const ranked = Float32Array.from(onScreen).sort();
    const top99 = Math.max(LEAST_HOT, ranked[Math.floor(ranked.length * 0.99)] || 0);
    // Stacked: how see-through one pass is, so the most-run spots come out nearly solid.
    const onePass = Math.min(0.6, Math.max(0.2, 1 - 0.03 ** (1 / top99)));
    const image = new ImageData(W, H), pixels = new Uint32Array(image.data.buffer);
    for (let q = 0; q < heat.length; q++) {
      if (!heat[q]) continue;
      if (stacked) {
        image.data.set(STACK, q * 4);
        image.data[q * 4 + 3] = 255 * (1 - (1 - onePass) ** heat[q]);
        continue;
      }
      pixels[q] = heatPixels[Math.min(255, Math.round((Math.log1p(heat[q]) / Math.log1p(top99)) * 255))];
    }
    canvas.width = W;
    canvas.height = H;
    canvas.getContext("2d").putImageData(image, 0, 0);
    drawn = L.latLngBounds(map.unproject(corner, zoom), map.unproject(corner.add(full), zoom));
    // Leaflet stretches the picture along while zooming, until it's redrawn at the end.
    if (overlay) overlay.setBounds(drawn);
    else overlay = L.svgOverlay(canvas, drawn, { interactive: false }).addTo(map);
  };
  // Only the full-size map has this dropdown.
  const stylePicker = document.querySelector(".mapStyleSelect");
  const draw = () => {
    const stacked = stylePicker?.value === "stacked";
    el.classList.toggle("heatMap", !stacked); // Stacked goes on the light map
    drawHeat(stacked);
  };
  map.on("moveend resize", draw);
  // Dragged or flown past the edge of the picture: draw more on the way.
  let lastDraw = 0;
  map.on("move", () => {
    if (!drawn || drawn.contains(map.getBounds()) || performance.now() - lastDraw < 150) return;
    draw();
    lastDraw = performance.now();
  });
  // Fade the lines out, redraw, fade back in.
  const redraw = () => {
    const pane = map.getPanes().overlayPane;
    if (REDUCED_MOTION) return draw();
    pane.style.transition = "opacity 160ms ease";
    pane.style.opacity = "0";
    setTimeout(() => {
      draw();
      pane.style.opacity = "1";
    }, 170);
  };
  stylePicker?.addEventListener("change", redraw);
  if (rangePicker) {
    // Every visit starts from the default range (choices aren't remembered); clear any saved
    // by earlier versions of the page.
    try { localStorage.removeItem(RANGE_KEY); } catch (e) {}
    rangePicker.addEventListener("change", redraw);
  }
  // (first draw happens below, once the starting city is picked)

  // City picker: areas come sorted by number of runs, so the first is home.
  const areas = JSON.parse(el.dataset.areas || "[]");
  const picker = document.querySelector(".areaSelect");
  const expand = document.querySelector(".mapExpand");
  if (areas.length) {
    // Open on the city in the link (?area=2), else the one with the most recent run.
    const param = new URLSearchParams(location.search).get("area");
    const newest = dated.reduce((a, b) => (b.date > a.date ? b : a), dated[0]);
    const latest = Math.max(0, areas.findIndex((g) => inBounds(newest.mid, g.bounds)));
    const first = param !== null && areas[Number(param)] ? Number(param) : latest;
    if (picker) picker.value = String(first);
    map.fitBounds(areas[first].bounds, { padding: [16, 16] }); // (this draws the heat too)
    // Glide to the chosen city: a smooth pan if it's near, a fly-over if it's far.
    picker?.addEventListener("change", () => {
      if (expand) expand.href = `/running/map/?area=${picker.value}`;
      if (full) history.replaceState(null, "", `?area=${picker.value}`);
      const b = areas[Number(picker.value)].bounds;
      if (REDUCED_MOTION) map.fitBounds(b, { padding: [16, 16] });
      else map.flyToBounds(b, { padding: [16, 16], duration: 1.4, easeLinearity: 0.2 });
    });
    return;
  }

  // Frame the area with the most running, so one far-away race doesn't zoom the map out.
  const mids = routes.map((pts) => pts[Math.floor(pts.length / 2)]);
  const median = (arr) => arr.slice().sort((a, b) => a - b)[Math.floor(arr.length / 2)];
  const centre = L.latLng(median(mids.map((p) => p[0])), median(mids.map((p) => p[1])));
  const local = routes.filter((_, i) => centre.distanceTo(mids[i]) < 40000);
  map.fitBounds(L.latLngBounds(local.flat()), { padding: [16, 16] });

  function decodePolyline(str) {
    const pts = [];
    let i = 0, lat = 0, lng = 0;
    while (i < str.length) {
      for (const which of [0, 1]) {
        let shift = 0, result = 0, b;
        do {
          b = str.charCodeAt(i++) - 63;
          result |= (b & 0x1f) << shift;
          shift += 5;
        } while (b >= 0x20);
        const delta = result & 1 ? ~(result >> 1) : result >> 1;
        if (which === 0) lat += delta; else lng += delta;
      }
      pts.push([lat / 1e5, lng / 1e5]);
    }
    return pts;
  }
})();

// Stats tiles: switch between lifetime, 365 days, 24, 12 and 4 weeks.
(function statsRange() {
  const select = document.querySelector(".rangeSelect");
  const box = document.querySelector(".stats[data-ranges]");
  if (!select || !box) return;
  const ranges = JSON.parse(box.dataset.ranges);
  const fill = (r) => {
    for (const el of box.querySelectorAll("[data-stat]")) {
      const key = el.dataset.stat;
      if (key === "longest") {
        el.innerHTML = "";
        const node = r.longestUrl ? Object.assign(document.createElement("a"), { href: r.longestUrl, className: "statLink" }) : document.createElement("span");
        node.textContent = r.longest;
        el.appendChild(node);
      } else {
        el.textContent = r[key];
      }
    }
  };
  select.addEventListener("change", () => {
    const r = ranges[Number(select.value)];
    if (REDUCED_MOTION) return fill(r);
    box.classList.add("swapping");
    setTimeout(() => {
      fill(r);
      box.classList.remove("swapping");
    }, 160);
  });
})();

// Personal records: switch between lifetime, 365 days, 24, 12 and 4 weeks.
(function prRange() {
  const select = document.querySelector(".prRangeSelect");
  const racesBox = document.querySelector(".prRacesBox");
  const grid = document.querySelector(".prGrid[data-ranges]");
  if (!select || !grid) return;
  const ranges = JSON.parse(grid.dataset.ranges);
  const tile = (pr) => {
    const el = document.createElement(pr.time ? "a" : "div");
    el.className = "stat prTile" + (pr.time ? "" : " prEmpty");
    if (pr.time) {
      el.href = pr.page;
      el.title = `${pr.name}, ${pr.date}`;
    }
    const add = (cls, text) => {
      const d = document.createElement("div");
      d.className = cls;
      d.textContent = text;
      el.appendChild(d);
    };
    add("statLabel", pr.label);
    add("statValue", pr.time || "Loading...");
    if (pr.time) add("prMeta", `${pr.pace} /mi · ${pr.date}`);
    return el;
  };
  // Reads both controls when it runs, so quick changes to either always end up right.
  const fill = () => {
    const r = ranges[Number(select.value)];
    grid.replaceChildren(...(!racesBox || racesBox.checked ? r.records : r.noRaces).map(tile));
  };
  const swap = () => {
    if (REDUCED_MOTION) return fill();
    grid.classList.add("swapping");
    setTimeout(() => {
      fill();
      grid.classList.remove("swapping");
    }, 160);
  };
  select.addEventListener("change", swap);
  racesBox?.addEventListener("change", swap);
})();

// Distance comparisons: the picker shows the same comparisons for a different time range
// (each range is rendered on the page; this just swaps which one shows). Every visit starts
// on Lifetime.
(function compareRanges() {
  const select = document.querySelector(".compareRangeSelect");
  const panels = [...document.querySelectorAll(".compareRange")];
  if (!select || panels.length < 2) return;
  const KEY = "compareRange";
  const showRange = () => panels.forEach((p, i) => (p.hidden = String(i) !== select.value));
  try { localStorage.removeItem(KEY); } catch (e) {} // saved by earlier versions
  showRange();
  const wrap = document.querySelector(".compareRanges");
  let timer = 0;
  select.addEventListener("change", () => {
    if (REDUCED_MOTION || !wrap) return showRange();
    clearTimeout(timer);
    wrap.classList.add("swapping");
    timer = setTimeout(() => {
      showRange();
      wrap.classList.remove("swapping");
    }, 160);
  });
})();
