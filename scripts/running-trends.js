// Running page trend charts, drawn from data the build puts in #trendsData:
//   year over year (cumulative miles per year), calendar heatmap, and fitness
//   (pace at the same heart rate, by month). Each redraws when its width changes.
(function trends() {
  const dataEl = document.getElementById("trendsData");
  if (!dataEl) return;
  const data = JSON.parse(dataEl.textContent);
  const NS = "http://www.w3.org/2000/svg";
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const MONTH_START = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334]; // day of year, non-leap

  const el = (tag, attrs, parent, text) => {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (text != null) n.textContent = text;
    if (parent) parent.appendChild(n);
    return n;
  };
  // SVG path for a smooth curve through points [x, y] with x increasing, that never
  // overshoots between neighbouring points (monotone cubic, Fritsch-Carlson).
  const monotonePath = (P) => {
    const n = P.length;
    if (n < 2) return "";
    const dx = [], m = [];
    for (let i = 0; i < n - 1; i++) {
      dx.push(P[i + 1][0] - P[i][0]);
      m.push(dx[i] ? (P[i + 1][1] - P[i][1]) / dx[i] : 0);
    }
    const tan = [m[0]];
    for (let i = 1; i < n - 1; i++) tan.push(m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2);
    tan.push(m[n - 2]);
    for (let i = 0; i < n - 1; i++) {
      if (!m[i]) { tan[i] = 0; tan[i + 1] = 0; continue; }
      const a = tan[i] / m[i], b = tan[i + 1] / m[i], h = a * a + b * b;
      if (h > 9) { const k = 3 / Math.sqrt(h); tan[i] = k * a * m[i]; tan[i + 1] = k * b * m[i]; }
    }
    let d = `M${P[0][0].toFixed(1)} ${P[0][1].toFixed(1)}`;
    for (let i = 0; i < n - 1; i++) {
      const h3 = dx[i] / 3;
      d += `C${(P[i][0] + h3).toFixed(1)} ${(P[i][1] + tan[i] * h3).toFixed(1)} ${(P[i + 1][0] - h3).toFixed(1)} ${(P[i + 1][1] - tan[i + 1] * h3).toFixed(1)} ${P[i + 1][0].toFixed(1)} ${P[i + 1][1].toFixed(1)}`;
    }
    return d;
  };
  const fmtPace = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
  const niceMax = (v) => {
    const step = Math.pow(10, Math.floor(Math.log10(v || 1)));
    for (const m of [1, 2, 2.5, 5, 10]) if (m * step >= v) return m * step;
    return 10 * step;
  };
  const fmtDate = (iso) =>
    new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

  // Tooltip shared by a card: positioned inside the card, kept on screen.
  function tooltip(card) {
    const tip = document.createElement("div");
    tip.className = "tooltip";
    tip.hidden = true;
    card.appendChild(tip);
    return {
      show(html, clientX, clientY) {
        tip.innerHTML = html;
        tip.hidden = false;
        const box = card.getBoundingClientRect();
        let x = clientX - box.left + 14;
        if (x + tip.offsetWidth > box.width - 8) x = clientX - box.left - tip.offsetWidth - 14;
        tip.style.left = Math.max(8, x) + "px";
        tip.style.top = Math.max(8, clientY - box.top - tip.offsetHeight - 12) + "px";
      },
      hide() {
        tip.hidden = true;
      },
      // A pinned tooltip stays open and its links can be clicked; clicking elsewhere closes it.
      pinned: false,
      pin() {
        this.pinned = true;
        tip.classList.add("pinned");
      },
      unpin() {
        this.pinned = false;
        tip.classList.remove("pinned");
        tip.hidden = true;
      },
      el: tip,
    };
  }

  // Redraw a chart whenever its box changes width.
  function responsive(svg, draw) {
    let last = 0;
    const run = () => {
      const w = Math.round(svg.getBoundingClientRect().width);
      if (w && Math.abs(w - last) > 4) {
        last = w;
        draw(w);
      }
    };
    new ResizeObserver(run).observe(svg);
    run();
    return () => {
      last = 0;
      run();
    };
  }

  // Fade a card's chart out, run update, fade back in (skipped for reduced motion).
  const REDUCE = matchMedia("(prefers-reduced-motion: reduce)").matches;
  function swap(card, update) {
    if (REDUCE) return update();
    clearTimeout(card._fade);
    card.classList.add("trendSwapping");
    card._fade = setTimeout(() => {
      update();
      card.classList.remove("trendSwapping");
    }, 160);
  }

  // ------------------------------------------------------------ Year over year
  (function yoyChart() {
    const svg = document.querySelector(".yoyChart");
    if (!svg || !data.yoy.length) return;
    const card = svg.closest(".card");
    const tip = tooltip(card);
    const years = data.yoy;
    const current = years[years.length - 1].year;
    // The current year is the accent; the year you compare against is dark gray; others are light.
    const compareSel = card.querySelector(".yoyCompare");
    let compare = compareSel ? compareSel.value : null;
    const color = (y) => (y.year === current ? "#8a3412" : y.year === compare ? "#6b625a" : "#c9c0b6");
    const headline = card.querySelector(".yoyDiff");
    const updateHeadline = () => {
      if (!headline || !compare) return;
      const now = data.atToday.find((a) => a.year === current).miles;
      const then = data.atToday.find((a) => a.year === compare).miles;
      const d = now - then;
      headline.textContent = `${Math.abs(d).toLocaleString("en-US")} mi ${d >= 0 ? "ahead of" : "behind"}`;
    };

    // Cumulative miles on a given day of year (step line: holds until the next run).
    const valueAt = (y, day) => {
      if (day > y.endDay) return null;
      let c = 0;
      for (const [d, m] of y.points) {
        if (d > day) break;
        c = m;
      }
      return c;
    };

    const redrawYoy = responsive(svg, (W) => {
      const H = 260, L = 44, R = 92, T = 12, B = 28;
      svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
      svg.innerHTML = "";
      const yMax = niceMax(Math.max(...years.map((y) => y.total)) * 1.05);
      const x = (d) => L + (d / 364) * (W - L - R);
      const y = (m) => H - B - (m / yMax) * (H - T - B);

      for (const v of [0, yMax / 2, yMax]) {
        el("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), class: "grid" }, svg);
        el("text", { x: L - 8, y: y(v) + 4, "text-anchor": "end", class: "axis" }, svg, Math.round(v).toLocaleString("en-US"));
      }
      const every = W < 520 ? 3 : 1;
      MONTH_START.forEach((d, i) => {
        if (i % every === 0) el("text", { x: x(d), y: H - 8, class: "axis" }, svg, MONTHS[i]);
      });

      // Lines, oldest first so the current year draws on top.
      const ends = [];
      years.forEach((yr, i) => {
        let path = `M${x(0)} ${y(0)}`;
        let lastM = 0;
        for (const [d, m] of yr.points) {
          path += `H${x(d)}V${y(m)}`;
          lastM = m;
        }
        path += `H${x(yr.endDay)}`;
        el("path", { d: path, class: "yoyLine", stroke: color(yr, i), "stroke-width": yr.year === current ? 2.5 : yr.year === compare ? 2.25 : 1.75 }, svg);
        ends.push({ yr, i, yPos: y(lastM), xPos: x(yr.endDay) });
      });

      // Direct labels at each line's end, nudged apart so they don't overlap.
      ends.sort((a, b) => a.yPos - b.yPos);
      for (let k = 1; k < ends.length; k++) if (ends[k].yPos - ends[k - 1].yPos < 16) ends[k].yPos = ends[k - 1].yPos + 16;
      for (const e of ends) {
        el("text", { x: e.xPos + 6, y: e.yPos + 4, class: "endLabel" + (e.yr.year === current ? " endLabelNow" : "") }, svg, `${e.yr.year} · ${e.yr.total.toLocaleString("en-US")}`);
      }

      const cross = el("line", { y1: T, y2: H - B, class: "crosshair", visibility: "hidden" }, svg);
      const dots = years.map((yr, i) => el("circle", { r: 4.5, class: "yoyDot", fill: color(yr, i), visibility: "hidden" }, svg));
      const hit = el("rect", { x: L, y: 0, width: W - L - R, height: H, class: "hit" }, svg);

      const move = (e) => {
        const pt = svg.createSVGPoint();
        pt.x = e.clientX;
        pt.y = e.clientY;
        const local = pt.matrixTransform(svg.getScreenCTM().inverse());
        const day = Math.max(0, Math.min(364, Math.round(((local.x - L) / (W - L - R)) * 364)));
        cross.setAttribute("x1", x(day));
        cross.setAttribute("x2", x(day));
        cross.setAttribute("visibility", "visible");
        const date = new Date(Date.UTC(2001, 0, 1 + day)).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
        let rows = "";
        [...years].reverse().forEach((yr) => {
          const i = years.indexOf(yr);
          const v = valueAt(yr, day);
          const dot = dots[i];
          if (v == null) {
            dot.setAttribute("visibility", "hidden");
            return;
          }
          dot.setAttribute("cx", x(day));
          dot.setAttribute("cy", y(v));
          dot.setAttribute("visibility", "visible");
          rows += `<div><span class="tipSwatch" style="background:${color(yr, i)}"></span>${yr.year}: <b>${Math.round(v).toLocaleString("en-US")} mi</b></div>`;
        });
        tip.show(`<div class="tipDate">By ${date}</div>${rows}`, e.clientX, e.clientY);
      };
      hit.addEventListener("pointermove", move);
      hit.addEventListener("pointerleave", () => {
        cross.setAttribute("visibility", "hidden");
        dots.forEach((d) => d.setAttribute("visibility", "hidden"));
        tip.hide();
      });
    });
    updateHeadline();
    compareSel?.addEventListener("change", () => {
      compare = compareSel.value;
      swap(card, () => {
        updateHeadline();
        redrawYoy();
      });
    });
  })();

  // ------------------------------------------------------------ Calendar heatmap
  (function calendarChart() {
    const svg = document.querySelector(".calendarChart");
    if (!svg) return;
    const card = svg.closest(".card");
    const tip = tooltip(card);
    const select = card.querySelector(".calendarSelect");
    const summary = card.querySelector(".calendarSummary");
    const byDate = new Map(data.calendar.map(([d, m, runs]) => [d, { m, runs }]));
    const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
    const runList = (hit, links) =>
      hit.runs
        .map(([page, mi, name]) => (links ? `<a href="${page}" class="runLink">${esc(name)}</a> · ${mi} mi` : `${esc(name)} · ${mi} mi`))
        .map((t) => `<div>${t}</div>`)
        .join("");
    // Miles -> shade (one hue, light to dark). 0 = no run. The lightest shade is dark enough
    // to stand apart from the empty (rest day) squares. Keep the legend in running.njk in step.
    const BINS = [3, 6, 10];
    const SHADES = ["#e39a55", "#c46a2c", "#9a4116", "#5e2008"];
    const shade = (m) => SHADES[BINS.findIndex((b) => m < b) === -1 ? 3 : BINS.findIndex((b) => m < b)];

    const iso = (t) => new Date(t).toISOString().slice(0, 10);
    const range = () => {
      const v = select ? select.value : "recent";
      if (v === "recent") {
        const end = Date.parse(data.today + "T00:00:00Z");
        return [end - 364 * 86400000, end];
      }
      return [Date.parse(v + "-01-01T00:00:00Z"), Date.parse(v + "-12-31T00:00:00Z")];
    };

    const draw = (W) => {
      const [start, end] = range();
      // Columns are weeks starting Sunday.
      const first = start - new Date(start).getUTCDay() * 86400000;
      const weeks = Math.ceil((end - first) / (7 * 86400000)) + 1;
      const L = 30, T = 18;
      const per = Math.floor((W - L) / weeks); // room per week column, cell + gap
      const gap = per >= 13 ? 3 : 2;
      const cell = Math.max(9, Math.min(16, per - gap));
      const H = T + 7 * (cell + gap);
      // On narrow screens the grid is wider than the card: it scrolls sideways.
      const full = Math.max(W, L + weeks * (cell + gap));
      svg.style.width = full + "px";
      svg.setAttribute("viewBox", `0 0 ${full} ${H}`);
      svg.innerHTML = "";
      ["Mon", "Wed", "Fri"].forEach((d, i) => el("text", { x: 0, y: T + (1 + i * 2) * (cell + gap) + cell - 1, class: "axis calAxis" }, svg, d));

      // Big days: at or above the 95th percentile of miles among the run days shown get a white outline.
      const shown = [];
      for (let t = start; t <= end; t += 86400000) {
        const h = byDate.get(iso(t));
        if (h) shown.push(h.m);
      }
      shown.sort((a, b) => a - b);
      const big = shown.length ? shown[Math.min(shown.length - 1, Math.ceil(0.95 * shown.length) - 1)] : Infinity;

      let days = 0, miles = 0, streak = 0, best = 0;
      // The longest streak (the latest one if two tie) gets a black outline around its days.
      let streakFrom = null, bestFrom = null, bestTo = null;
      const cellAt = new Map(); // date -> [x, y, col, row]
      let lastMonth = -1;
      for (let t = first, i = 0; t <= end; t += 86400000, i++) {
        const col = Math.floor(i / 7), row = i % 7;
        const cx = L + col * (cell + gap), cy = T + row * (cell + gap);
        const date = new Date(t);
        if (t < start) continue;
        if (row === 0 && date.getUTCMonth() !== lastMonth && date.getUTCDate() <= 7) {
          lastMonth = date.getUTCMonth();
          el("text", { x: cx, y: 12, class: "axis calAxis" }, svg, MONTHS[lastMonth]);
        }
        const d = iso(t);
        cellAt.set(d, [cx, cy, col, row]);
        const hit = byDate.get(d);
        const future = d > data.today;
        const rect = el("rect", {
          x: cx, y: cy, width: cell, height: cell, rx: 2,
          class: "calDay" + (hit ? " calRun" : "") + (hit && hit.m >= big ? " calBig" : "") + (future ? " calFuture" : ""),
          fill: hit ? shade(hit.m) : "rgba(0,0,0,0.07)",
        }, svg);
        if (hit) {
          days++;
          miles += hit.m;
          if (!streak) streakFrom = d;
          streak++;
          if (streak >= best) (best = streak), (bestFrom = streakFrom), (bestTo = d);
        } else if (!future) streak = 0;
        const many = hit && hit.runs.length > 1;
        rect.addEventListener("pointermove", (e) => {
          // A finger on the grid is scrolling, not hovering: no tooltip.
          if (tip.pinned || e.pointerType === "touch") return;
          tip.show(
            `<div class="tipDate">${fmtDate(d)}</div>${hit ? `<b>${hit.m} mi</b>${many ? ` · ${hit.runs.length} runs` : ""}${runList(hit, false)}` : future ? "" : "Rest day"}`,
            e.clientX, e.clientY,
          );
        });
        rect.addEventListener("pointerleave", () => tip.pinned || tip.hide());
        if (hit) {
          rect.addEventListener("click", (e) => {
            // One run: open it. Several: keep the list open so each one can be clicked.
            if (!many) return void (location.href = hit.runs[0][0]);
            e.stopPropagation();
            tip.unpin();
            tip.show(`<div class="tipDate">${fmtDate(d)} · ${hit.runs.length} runs</div>${runList(hit, true)}`, e.clientX, e.clientY);
            tip.pin();
          });
        }
      }
      // Outline the longest streak: an edge on every side of its days that doesn't touch another streak day.
      if (best > 1) {
        const inStreak = new Set();
        for (const [d, c] of cellAt) if (d >= bestFrom && d <= bestTo) inStreak.add(c[2] + "," + c[3]);
        const h = gap / 2;
        let path = "";
        for (const [d, [x, y, col, row]] of cellAt) {
          if (d < bestFrom || d > bestTo) continue;
          const x0 = x - h, x1 = x + cell + h, y0 = y - h, y1 = y + cell + h;
          if (!inStreak.has(col + "," + (row - 1))) path += `M${x0},${y0}H${x1}`;
          if (!inStreak.has(col + "," + (row + 1))) path += `M${x0},${y1}H${x1}`;
          if (!inStreak.has(col - 1 + "," + row)) path += `M${x0},${y0}V${y1}`;
          if (!inStreak.has(col + 1 + "," + row)) path += `M${x1},${y0}V${y1}`;
        }
        el("path", { d: path, class: "calStreak" }, svg);
      }
      // A month that starts in one of the last weeks ("Dec") can run past the right edge:
      // slide it left so it ends at the edge instead of being clipped.
      for (const label of svg.querySelectorAll("text.calAxis")) {
        const b = label.getBBox();
        if (b.x + b.width > full - 2) label.setAttribute("x", Math.max(L, full - 2 - b.width));
      }
      wrap.scrollLeft = wrap.scrollWidth;
      if (summary) summary.textContent = `${days} days run · ${Math.round(miles).toLocaleString("en-US")} mi · longest streak ${best} day${best === 1 ? "" : "s"}`;
    };

    const wrap = svg.parentElement;
    let width = 0;
    const redraw = () => draw(width);
    new ResizeObserver(() => {
      const w = Math.round(wrap.getBoundingClientRect().width);
      if (w && Math.abs(w - width) > 4) {
        width = w;
        redraw();
      }
    }).observe(wrap);
    // Switching years fades the grid out and back in, like the other pickers.
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let fading;
    select?.addEventListener("change", () => {
      tip.unpin();
      if (reduce) return redraw();
      clearTimeout(fading);
      card.classList.add("calSwapping");
      fading = setTimeout(() => {
        redraw();
        card.classList.remove("calSwapping");
      }, 160);
    });
    document.addEventListener("click", (e) => {
      if (tip.pinned && !tip.el.contains(e.target)) tip.unpin();
    });
    document.addEventListener("keydown", (e) => e.key === "Escape" && tip.unpin());
  })();

  // ------------------------------------------------------------ Fitness
  // Heartbeats per mile over time. Faint dots are each month / week / run (by range);
  // the bold line is a rolling average of neighboring points, weighted by miles.
  (function fitnessChart() {
    const svg = document.querySelector(".fitnessChart");
    const runs = data.fitness; // [date, beats, miles, minutes, page]
    if (!svg || !runs) return;
    const card = svg.closest(".card");
    const tip = tooltip(card);
    const select = card.querySelector(".fitRangeSelect");
    const DAY = 86400000;
    const t = (iso) => Date.parse(iso + "T00:00:00Z");
    const today = t(data.today);
    // Range -> [start time, bucket kind, minimum minutes per bucket, rolling window in points]
    const setup = (key) => {
      const r = data.ranges.find((x) => x[0] === key) || data.ranges[0];
      const days = r[2];
      const start = days ? today - (days - 1) * DAY : -Infinity;
      if (!days || days > 200) return [start, "month", 20, 3];
      if (days > 40) return [start, "week", 10, 4];
      return [start, "run", 0, 5];
    };
    const bucketKey = (iso, kind) => {
      if (kind === "month") return iso.slice(0, 7) + "-15";
      if (kind === "week") {
        const d = t(iso);
        const monday = d - ((new Date(d).getUTCDay() + 6) % 7) * DAY;
        return new Date(monday + 3 * DAY).toISOString().slice(0, 10); // plot mid-week
      }
      return iso;
    };

    const draw = (W) => {
      const [start, kind, minMin, win] = setup(select ? select.value : "lifetime");
      const groups = new Map();
      for (const [date, beats, miles, minutes, page] of runs) {
        if (t(date) < start || t(date) > today) continue;
        const k = bucketKey(date, kind);
        const g = groups.get(k) || { beats: 0, miles: 0, minutes: 0, n: 0, page };
        g.beats += beats;
        g.miles += miles;
        g.minutes += minutes;
        g.n++;
        groups.set(k, g);
      }
      const pts = [...groups.entries()]
        .filter(([, g]) => g.minutes >= minMin && g.miles > 0)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, g]) => ({ k, x: t(k), v: g.beats / g.miles, ...g }));
      // Rolling average over the window of points ending at each one... centered, weighted by miles.
      const half = Math.floor(win / 2);
      pts.forEach((p, i) => {
        let b = 0, m = 0;
        for (let j = Math.max(0, i - half); j <= Math.min(pts.length - 1, i + half); j++) {
          b += pts[j].beats;
          m += pts[j].miles;
        }
        p.smooth = b / m;
      });

      const vo2 = data.vo2; // [date, value] each time Garmin's estimate changed
      // Extra room at the sides for the rotated axis titles.
      const H = 260, L = 66, R = vo2 ? 52 : 16, T = 12, B = 28;
      svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
      svg.innerHTML = "";
      if (pts.length < 2) {
        el("text", { x: W / 2, y: H / 2, "text-anchor": "middle", class: "axis" }, svg, "Not enough heart-rate data in this range yet");
        return;
      }
      const vals = pts.map((p) => p.v);
      const step = 50;
      const lo = Math.floor((Math.min(...vals) - 20) / step) * step;
      const hi = Math.ceil((Math.max(...vals) + 20) / step) * step;
      const x0 = kind === "run" ? start : pts[0].x, x1 = kind === "run" ? today : pts[pts.length - 1].x;
      const x = (v) => L + ((v - x0) / Math.max(1, x1 - x0)) * (W - L - R);
      const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);

      const ticks = [lo, Math.round((lo + hi) / 2 / 10) * 10, hi];
      for (const v of ticks) {
        el("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), class: "grid" }, svg);
        el("text", { x: L - 8, y: y(v) + 4, "text-anchor": "end", class: "axis" }, svg, Math.round(v).toLocaleString("en-US"));
      }
      const midY = (T + H - B) / 2;
      const axisTitle = (text, xPos, turn) =>
        el("text", { x: xPos, y: midY, "text-anchor": "middle", class: "axisTitle", transform: `rotate(${turn} ${xPos} ${midY})` }, svg, text);
      axisTitle("Heartbeats per mile", 14, -90);
      if (vo2) axisTitle("VO2 max", W - 10, 90);
      // Date labels: about every 110px.
      const n = Math.max(2, Math.floor((W - L - R) / 110));
      const span = x1 - x0;
      // Monthly views label "Aug '25"; weekly and per-run views label "Dec 10".
      const byMonth = kind === "month";
      const fmtX = (v) => {
        const dt = new Date(v);
        return byMonth
          ? `${dt.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" })} '${String(dt.getUTCFullYear()).slice(2)}`
          : dt.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
      };
      for (let i = 0; i <= n; i++) {
        const v = x0 + (span * i) / n;
        el("text", { x: x(v), y: H - 8, "text-anchor": i === 0 ? "start" : i === n ? "end" : "middle", class: "axis" }, svg,
          fmtX(v));
      }

      // Smooth curve through the rolling averages (Catmull-Rom to Bezier).
      const P = pts.map((p) => [x(p.x), y(p.smooth)]);
      let d = `M${P[0][0].toFixed(1)} ${P[0][1].toFixed(1)}`;
      for (let i = 0; i < P.length - 1; i++) {
        const p0 = P[i - 1] || P[i], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2] || p2;
        const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
        const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
        d += `C${c1[0].toFixed(1)} ${c1[1].toFixed(1)} ${c2[0].toFixed(1)} ${c2[1].toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
      }
      // VO2 max on its own scale (right axis). Starts at the value in effect at the left
      // edge of the chart.
      const vo2At = (v) => {
        let val = null;
        for (const [date, n] of vo2 || []) if (t(date) <= v) val = n;
        return val;
      };
      if (vo2) {
        const steps = [[x0, vo2At(x0) ?? vo2[0][1]], ...vo2.filter(([date]) => t(date) > x0 && t(date) <= x1).map(([date, n]) => [t(date), n])];
        const vs = steps.map((s) => s[1]);
        const vlo = Math.min(...vs) - 1, vhi = Math.max(...vs) + 1;
        const vy = (v) => T + (1 - (v - vlo) / (vhi - vlo)) * (H - T - B);
        const vstep = Math.max(1, Math.ceil((vhi - vlo) / 4));
        for (let v = Math.ceil(vlo); v <= vhi; v += vstep) {
          el("text", { x: W - R + 8, y: vy(v) + 4, "text-anchor": "start", class: "axis" }, svg, v);
        }
        // A smooth curve through each change, flat after the latest one. Monotone, so it
        // never bulges past the values on either side of a change.
        const VP = [...steps.map(([sx, sv]) => [x(Math.max(x0, sx)), vy(sv)]), [x(x1), vy(steps[steps.length - 1][1])]];
        el("path", { d: monotonePath(VP), class: "vo2Line" }, svg);
      }
      const dots = pts.map((p) => el("circle", { cx: x(p.x), cy: y(p.v), r: 3.5, class: "fitRaw" }, svg));
      el("path", { d, class: "fitLine" }, svg);

      const label = (p) => {
        const dt = new Date(p.x);
        if (kind === "month") return dt.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
        if (kind === "week") return "Week of " + new Date(p.x - 3 * DAY).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
        return dt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
      };
      pts.forEach((p, i) => {
        const hit = el("circle", { cx: x(p.x), cy: y(p.v), r: 12, class: "hit" }, svg);
        const hr = Math.round(p.beats / p.minutes);
        const pace = (p.minutes * 60) / p.miles;
        hit.addEventListener("pointermove", (e) => {
          dots[i].setAttribute("r", 6);
          dots[i].classList.add("fitRawOn");
          tip.show(
            `<div class="tipDate">${label(p)}</div><b>${Math.round(p.v).toLocaleString("en-US")} beats/mi</b> · trend ${Math.round(p.smooth).toLocaleString("en-US")}<div>${hr} bpm at ${fmtPace(pace)} /mi · ${p.miles.toFixed(1)} mi${kind === "run" ? "" : ` · ${p.n} run${p.n === 1 ? "" : "s"}`}</div>${vo2At(p.x) ? `<div>VO2 max ${vo2At(p.x)}</div>` : ""}`,
            e.clientX, e.clientY,
          );
        });
        hit.addEventListener("pointerleave", () => {
          dots[i].setAttribute("r", 3.5);
          dots[i].classList.remove("fitRawOn");
          tip.hide();
        });
        if (kind === "run") hit.addEventListener("click", () => (location.href = p.page));
      });
    };

    const redraw = responsive(svg, draw);
    select?.addEventListener("change", () => swap(card, redraw));
  })();
})();
