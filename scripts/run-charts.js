// Run page charts: elevation, heart rate and pace over distance, each with a rolling
// average whose window (5 min, 10 min or 1 mile) comes from the dropdown. Near the
// start, before a full window has passed, each point averages everything so far.
(function runCharts() {
  const card = document.querySelector(".runCharts");
  if (!card) return;
  // Samples: [seconds from start, meters, altitude m or null, heart rate or null, cadence spm or null]
  const raw = JSON.parse(card.querySelector(".runSeries").textContent);
  const MI = 1609.344;
  const FT = 3.28084;
  const L = 52, R = 16;
  let W = 800; // narrower drawing on phones, so the panels keep their height and labels stay readable
  const svgs = [...card.querySelectorAll("svg.panel")];
  const select = card.querySelector(".windowSelect");
  const NS = "http://www.w3.org/2000/svg";

  const t = raw.map((p) => p[0]);
  const d = raw.map((p) => p[1]);
  const totalMi = d[d.length - 1] / MI;
  const x = (meters) => L + (meters / MI / totalMi) * (W - L - R);
  // Where the 90th percentile pace was run (miles from the start), each shown as a dotted line.
  const fastAt = (card.dataset.fastAt || "").split(",").filter(Boolean).map((m) => Number(m) * MI + d[0]);

  const fmtPace = (secPerMile) => {
    const s = Math.round(secPerMile);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };

  // Rolling averages over the window ending at each sample.
  function rolling(windowKey) {
    const byTime = windowKey[0] === "t";
    const size = Number(windowKey.slice(1));
    const key = byTime ? t : d;
    const out = { elev: [], hr: [], pace: [], cadence: [], gain };
    let j = 0;
    // Running sums (time-weighted) for altitude and heart rate.
    const cumA = [0], cumAw = [0], cumH = [0], cumHw = [0], cumC = [0], cumCw = [0];
    for (let i = 1; i < raw.length; i++) {
      const dt = t[i] - t[i - 1];
      const a = raw[i][2], h = raw[i][3];
      cumA.push(cumA[i - 1] + (a != null ? a * dt : 0));
      cumAw.push(cumAw[i - 1] + (a != null ? dt : 0));
      cumH.push(cumH[i - 1] + (h != null ? h * dt : 0));
      cumHw.push(cumHw[i - 1] + (h != null ? dt : 0));
      const c = raw[i][4] ?? null;
      cumC.push(cumC[i - 1] + (c != null ? c * dt : 0));
      cumCw.push(cumCw[i - 1] + (c != null ? dt : 0));
    }
    for (let i = 0; i < raw.length; i++) {
      while (key[i] - key[j] > size) j++;
      const from = i === j ? Math.max(0, i - 1) : j; // a single sample still needs a neighbour
      const aw = cumAw[i] - cumAw[from];
      const hw = cumHw[i] - cumHw[from];
      out.elev.push(aw > 0 ? ((cumA[i] - cumA[from]) / aw) * FT : raw[i][2] != null ? raw[i][2] * FT : null);
      out.hr.push(hw > 0 ? (cumH[i] - cumH[from]) / hw : raw[i][3]);
      const cw = cumCw[i] - cumCw[from];
      out.cadence.push(cw > 0 ? (cumC[i] - cumC[from]) / cw : raw[i][4] ?? null);
      const dd = d[i] - d[from];
      const pace = dd > 20 ? ((t[i] - t[from]) / dd) * MI : null; // seconds per mile
      out.pace.push(pace != null && pace < 30 * 60 ? pace : null);
    }
    return out;
  }

  function niceRange(values, pad, step) {
    const v = values.filter((n) => n != null);
    if (!v.length) return null;
    let lo = Math.min(...v), hi = Math.max(...v);
    const p = Math.max((hi - lo) * pad, step / 2);
    lo = Math.floor((lo - p) / step) * step;
    hi = Math.ceil((hi + p) / step) * step;
    return [lo, hi];
  }

  function el(tag, attrs, parent) {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }

  function pathFor(values, y) {
    let s = "", pen = false;
    values.forEach((v, i) => {
      if (v == null) { pen = false; return; }
      s += (pen ? "L" : "M") + x(d[i]).toFixed(1) + " " + y(v).toFixed(1);
      pen = true;
    });
    return s;
  }

  // Net elevation gained so far: climbs add, descents subtract. A change only counts once it
  // moves at least 1 m from the last counted level, so GPS/barometer jitter doesn't add up.
  const gain = (() => {
    const out = [];
    let total = 0, base = null;
    for (const p of raw) {
      const a = p[2];
      if (a != null) {
        if (base == null) base = a;
        else if (Math.abs(a - base) >= 1) {
          total += a - base;
          base = a;
        }
      }
      out.push(base == null ? null : total * FT);
    }
    return out;
  })();

  const panels = {
    elev: { unit: "ft", step: 10, label: (v) => Math.round(v) + " ft", rawVals: raw.map((p) => (p[2] == null ? null : p[2] * FT)) },
    gain: { unit: "ft", step: 10, label: (v) => (Math.round(v) > 0 ? "+" : "") + Math.round(v) + " ft net", tick: (v) => (Math.round(v) > 0 ? "+" : "") + Math.round(v) },
    cadence: { unit: "spm", step: 5, label: (v) => Math.round(v) + " spm", rawVals: raw.map((p) => p[4] ?? null) },
    hr: { unit: "bpm", step: 10, label: (v) => Math.round(v) + " bpm", rawVals: raw.map((p) => p[3]) },
    pace: { unit: "/mi", step: 30, label: (v) => fmtPace(v) + " /mi", invert: true, tick: fmtPace },
  };

  let current;
  function draw() {
    current = rolling(select.value);
    // Draw at the chart's real width, so 1 unit = 1 pixel and labels match the page text.
    W = Math.max(320, Math.round(svgs[0].getBoundingClientRect().width || card.clientWidth));
    for (const svg of svgs) {
      const m = svg.dataset.metric;
      const cfg = panels[m];
      const vals = current[m];
      const h = m === "pace" ? 176 : 150;
      svg.setAttribute("viewBox", `0 0 ${W} ${h}`);
      const top = 14, bottom = m === "pace" ? h - 36 : h - 12;
      svg.innerHTML = "";
      const title = card.querySelector(`.panelValue[data-for="${m}"]`).closest(".panelTitle");
      const range = niceRange(cfg.rawVals && m !== "pace" ? cfg.rawVals.concat(vals) : vals, 0.08, cfg.step);
      if (!range) {
        svg.hidden = true;
        title.hidden = true;
        continue;
      }
      const [lo, hi] = range;
      const y = (v) => {
        const f = (v - lo) / (hi - lo);
        return cfg.invert ? top + f * (bottom - top) : bottom - f * (bottom - top);
      };
      cfg.y = y;

      // Grid + y labels at the range ends and middle.
      const grid = el("g", { class: "grid" }, svg);
      for (const v of [lo, (lo + hi) / 2, hi]) {
        el("line", { x1: L, x2: W - R, y1: y(v), y2: y(v) }, grid);
        const lab = el("text", { x: L - 8, y: y(v) + 5, "text-anchor": "end", class: "axis" }, svg);
        lab.textContent = cfg.tick ? cfg.tick(v) : Math.round(v);
      }
      // x labels (miles) on the bottom panel only.
      if (m === "pace") {
        const perMile = (W - L - R) / totalMi;
        const stepMi = [1, 2, 5, 10].find((n) => n * perMile >= 48) || 20;
        for (let mi = 0; mi <= totalMi + 0.01; mi += stepMi) {
          const lab = el("text", { x: x(mi * MI), y: h - 10, "text-anchor": "middle", class: "axis" }, svg);
          lab.textContent = mi === 0 ? "0 mi" : mi;
        }
      }
      for (const at of fastAt) el("line", { x1: x(at), x2: x(at), y1: top, y2: bottom, class: "fastMark" }, svg);
      // Raw samples, faint; rolling average on top.
      if (cfg.rawVals) el("path", { d: pathFor(cfg.rawVals, y), class: "rawLine" }, svg);
      el("path", { d: pathFor(vals, y), class: "rollLine" }, svg);
      el("line", { class: "crosshair", y1: top, y2: bottom, x1: -10, x2: -10 }, svg);
      el("circle", { class: "dot rollDot", r: 5, cx: -10, cy: -10 }, svg);
      el("rect", { class: "hit", x: L, y: 0, width: W - L - R, height: h }, svg);
    }
    clear();
  }

  function show(i) {
    card.classList.add("hovering");
    for (const svg of svgs) {
      const m = svg.dataset.metric;
      const v = current[m][i];
      const cx = x(d[i]);
      const line = svg.querySelector(".crosshair");
      const dot = svg.querySelector(".rollDot");
      line.setAttribute("x1", cx);
      line.setAttribute("x2", cx);
      if (v != null && panels[m].y) {
        dot.setAttribute("cx", cx);
        dot.setAttribute("cy", panels[m].y(v));
      } else {
        dot.setAttribute("cx", -10);
      }
      card.querySelector(`.panelValue[data-for="${m}"]`).textContent =
        v != null ? `${panels[m].label(v)} at mile ${(d[i] / MI).toFixed(2)}` : "";
    }
  }

  function clear() {
    card.classList.remove("hovering");
    for (const svg of svgs) {
      svg.querySelector(".crosshair")?.setAttribute("x1", -10);
      svg.querySelector(".crosshair")?.setAttribute("x2", -10);
      svg.querySelector(".rollDot")?.setAttribute("cx", -10);
    }
    for (const span of card.querySelectorAll(".panelValue")) span.textContent = "";
  }

  function indexAt(evt, svg) {
    const pt = svg.createSVGPoint();
    pt.x = evt.clientX;
    pt.y = evt.clientY;
    const local = pt.matrixTransform(svg.getScreenCTM().inverse());
    const meters = ((local.x - L) / (W - L - R)) * totalMi * MI;
    let lo = 0, hi = d.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (d[mid] < meters) lo = mid + 1; else hi = mid;
    }
    return lo;
  }

  for (const svg of svgs) {
    svg.addEventListener("pointermove", (e) => show(indexAt(e, svg)));
    svg.addEventListener("pointerleave", clear);
  }
  // Changing the window fades the lines out, redraws, and fades them back in.
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let fading;
  select.addEventListener("change", () => {
    if (reduce) return draw();
    clearTimeout(fading);
    card.classList.add("chartSwapping");
    fading = setTimeout(() => {
      draw();
      card.classList.remove("chartSwapping");
    }, 160);
  });
  // Redraw when the width changes (e.g. rotating a phone or resizing the window).
  let lastW = card.clientWidth, timer;
  window.addEventListener("resize", () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (Math.abs(card.clientWidth - lastW) > 20) draw();
      lastW = card.clientWidth;
    }, 150);
  });
  draw();
})();
