// Sandbox (BETA): a scatter plot of any two run stats, with a least-squares straight line
// and polynomial fit, and r / R² for each. Everything is worked out here in the browser
// from one compact row per run (built in src/_data/garmin.js, sandboxRows).
(function sandbox() {
  const card = document.getElementById("sandbox");
  if (!card) return;
  const NS = "http://www.w3.org/2000/svg";
  const rows = JSON.parse(card.dataset.rows || "[]");
  const today = card.dataset.today || new Date().toISOString().slice(0, 10);
  const DAY = 86400000;
  const dayNum = (iso) => Date.parse(iso + "T12:00:00Z") / DAY;
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const mmss = (min) => {
    const s = Math.round(min * 60);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };
  const hmm = (min) => {
    const m = Math.round(min);
    return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}` : `${m} min`;
  };
  const dateLabel = (d, withDay) => {
    const dt = new Date(d * DAY);
    return withDay
      ? `${MONTHS[dt.getUTCMonth()]} ${dt.getUTCDate()}, ${dt.getUTCFullYear()}`
      : `${MONTHS[dt.getUTCMonth()]} '${String(dt.getUTCFullYear()).slice(2)}`;
  };
  const num = (digits) => (v) => v.toLocaleString("en-US", { maximumFractionDigits: digits });

  // The stats you can put on either axis. `i` is the column in each row; `unit` is what a
  // slope is "per" when the stat is on the X axis.
  const FEATURES = [
    { key: "date", label: "Date", get: (r) => dayNum(r[0]), fmt: (v) => dateLabel(v), full: (v) => dateLabel(v, true), unit: "day", perScale: 30, perLabel: "per 30 days" },
    { key: "miles", label: "Distance (mi)", i: 3, fmt: num(1), unit: "mi" },
    { key: "minutes", label: "Moving time", i: 4, fmt: hmm, unit: "min" },
    { key: "pace", label: "Pace (min/mi)", i: 5, fmt: mmss, unit: "min/mi", slopeFmt: (v) => `${v < 0 ? "−" : "+"}${Math.abs(v * 60).toFixed(1)} s/mi` },
    { key: "fastPace", label: "90th percentile pace (min/mi)", i: 19, fmt: mmss, unit: "min/mi", slopeFmt: (v) => `${v < 0 ? "−" : "+"}${Math.abs(v * 60).toFixed(1)} s/mi` },
    { key: "avgHr", label: "Avg heart rate (bpm)", i: 6, fmt: num(0), unit: "bpm" },
    { key: "maxHr", label: "Max heart rate (bpm)", i: 7, fmt: num(0), unit: "bpm" },
    { key: "cadence", label: "Cadence (spm)", i: 8, fmt: num(0), unit: "spm" },
    { key: "elev", label: "Elevation gain (ft)", i: 9, fmt: num(0), unit: "ft" },
    { key: "calories", label: "Calories", i: 10, fmt: num(0), unit: "cal" },
    { key: "weekday", label: "Day of week", i: 11, fmt: (v) => WEEKDAYS[Math.round(v)] ?? "", discrete: true, unit: "day" },
    { key: "week", label: "Miles in the 7 days before", i: 12, fmt: num(0), unit: "mi" },
    { key: "rest", label: "Days since previous run", i: 13, fmt: num(0), unit: "day" },
    { key: "temp", label: "Temperature (°C)", i: 14, fmt: num(0), unit: "°C" },
    { key: "feels", label: "Feels like (°C)", i: 15, fmt: num(0), unit: "°C" },
    { key: "humidity", label: "Humidity (%)", i: 16, fmt: num(0), unit: "%" },
    { key: "wind", label: "Wind (mph)", i: 17, fmt: num(0), unit: "mph" },
    { key: "dew", label: "Dew point (°C)", i: 18, fmt: num(0), unit: "°C" },
  ];
  const byKey = Object.fromEntries(FEATURES.map((f) => [f.key, f]));
  const valueOf = (f, r) => (f.get ? f.get(r) : r[f.i]);

  const svg = card.querySelector(".sandboxPlot");
  const tip = card.querySelector(".sandboxTip");
  const statsBox = card.querySelector(".sandboxStats");
  const xSel = card.querySelector('[data-axis="x"]');
  const ySel = card.querySelector('[data-axis="y"]');
  const rangeSel = card.querySelector('[data-filter="range"]');
  const fromIn = card.querySelector('[data-filter="from"]');
  const toIn = card.querySelector('[data-filter="to"]');
  const customBox = card.querySelector(".sandboxCustom");
  const modeSel = card.querySelector("[data-mode]");
  const binsSel = card.querySelector("[data-bins]");
  const groupSel = card.querySelector("[data-group]");
  const isHist = () => modeSel.value === "hist";
  const isBox = () => modeSel.value === "box";
  const isRoll = () => modeSel.value === "roll";
  const winSel = card.querySelector("[data-window]");
  const linBox = card.querySelector('[data-fit="linear"]');
  const polyBox = card.querySelector('[data-fit="poly"]');
  const outBox = card.querySelector('[data-fit="outliers"]');
  const degSel = card.querySelector('[data-fit="degree"]');
  // One "95% CI" switch, shown in both the scatter and rolling average controls.
  const ciBoxes = [...card.querySelectorAll("[data-ci]")];
  const ciOn = () => ciBoxes[0].checked;
  const colorSel = card.querySelector("[data-color]");
  const colorKey = card.querySelector(".colorKey");
  for (const sel of [xSel, ySel, colorSel]) {
    for (const f of FEATURES) sel.add(new Option(f.label, f.key));
  }

  // Start from the address bar (so a plot can be shared), else pace against heart rate.
  const params = new URLSearchParams(location.hash.slice(1));
  xSel.value = byKey[params.get("x")] ? params.get("x") : "avgHr";
  ySel.value = byKey[params.get("y")] ? params.get("y") : "pace";
  if (params.has("deg") && [...degSel.options].some((o) => o.value === params.get("deg"))) degSel.value = params.get("deg");
  if (["hist", "box", "roll"].includes(params.get("mode"))) modeSel.value = params.get("mode");
  if ([...groupSel.options].some((o) => o.value === params.get("group"))) groupSel.value = params.get("group");
  if ([...binsSel.options].some((o) => o.value === params.get("bins"))) binsSel.value = params.get("bins");
  if ([...winSel.options].some((o) => o.value === params.get("win"))) winSel.value = params.get("win");
  if ([...colorSel.options].some((o) => o.value === params.get("color"))) colorSel.value = params.get("color");
  // Custom range: the date pickers start at the first run and today.
  const firstDate = rows.length ? rows[0][0] : today;
  for (const input of [fromIn, toIn]) {
    input.min = firstDate;
    input.max = today;
  }
  fromIn.value = /^\d{4}-\d{2}-\d{2}$/.test(params.get("from") || "") ? params.get("from") : firstDate;
  toIn.value = /^\d{4}-\d{2}-\d{2}$/.test(params.get("to") || "") ? params.get("to") : today;
  if (params.has("range")) rangeSel.value = params.get("range");
  // The straight-line fit starts on, the polynomial and outliers off; each one's numbers show
  // only while it is on. "fit" in the URL remembers the choice ("none" = all off).
  const fitsOn = params.has("fit") ? params.get("fit").split(",") : ["linear"];
  linBox.checked = fitsOn.includes("linear");
  polyBox.checked = fitsOn.includes("poly");
  outBox.checked = fitsOn.includes("out");
  for (const b of ciBoxes) b.checked = params.get("ci") === "1";
  const saveState = () => {
    const p = new URLSearchParams({ x: xSel.value, y: ySel.value, deg: degSel.value, range: rangeSel.value });
    if (isHist()) (p.set("mode", "hist"), p.set("bins", binsSel.value));
    if (isBox()) (p.set("mode", "box"), p.set("group", groupSel.value));
    if (isRoll()) (p.set("mode", "roll"), p.set("win", winSel.value));
    if (rangeSel.value === "custom") (p.set("from", fromIn.value), p.set("to", toIn.value));
    const fits = [linBox.checked && "linear", polyBox.checked && "poly", outBox.checked && "out"].filter(Boolean).join(",");
    if (fits !== "linear") p.set("fit", fits || "none");
    if (colorSel.value !== "none") p.set("color", colorSel.value);
    if (ciOn()) p.set("ci", "1");
    const fs = filters.map((f) => [f.key.value, f.op.value, f.a.value, f.b.value].join("|")).join(";");
    if (fs) p.set("f", fs);
    history.replaceState(null, "", "#" + p);
  };

  // ------------------------------------------------------------------ filters

  // Any number of rows like "Avg heart rate · at least · 150". A row with an empty or
  // unreadable value is ignored. Pace takes m:ss (8:30), moving time h:mm (1:15) or minutes.
  const OPS = [
    ["gte", "at least (≥)"],
    ["gt", "more than (>)"],
    ["lte", "at most (≤)"],
    ["lt", "less than (<)"],
    ["between", "between"],
  ];
  const filterList = card.querySelector(".filterList");
  const filters = [];
  const parseValue = (feature, text) => {
    const t = String(text).trim();
    if (!t) return null;
    if (feature.key === "date") return /^\d{4}-\d{2}-\d{2}$/.test(t) ? dayNum(t) : null;
    if (feature.key === "weekday") return Number(t);
    const clock = t.match(/^(\d+):(\d{1,2})$/);
    if (clock) {
      const [a, b] = [Number(clock[1]), Number(clock[2])];
      // m:ss for pace, h:mm for moving time.
      if (feature.key === "pace" || feature.key === "fastPace") return a + b / 60;
      if (feature.key === "minutes") return a * 60 + b;
      return null;
    }
    const n = Number(t.replace(/,/g, ""));
    return Number.isFinite(n) ? n : null;
  };
  const placeholder = (feature) =>
    ({ pace: "8:30", fastPace: "7:45", minutes: "1:15 or 75", miles: "6.2", avgHr: "150", maxHr: "175", cadence: "170", elev: "200", calories: "500", week: "25", rest: "2", temp: "10", feels: "8", humidity: "70", wind: "10", dew: "12" })[feature.key] || "";
  // The value box fits the stat: a date picker, a weekday list, or text.
  const valueInput = (feature, old) => {
    let input;
    if (feature.key === "weekday") {
      input = document.createElement("select");
      WEEKDAYS.forEach((d, i) => input.add(new Option(d, String(i))));
    } else {
      input = document.createElement("input");
      input.type = feature.key === "date" ? "date" : "text";
      if (input.type === "text") {
        input.inputMode = feature.key === "pace" || feature.key === "fastPace" || feature.key === "minutes" ? "text" : "decimal";
        input.placeholder = placeholder(feature);
        input.size = 8;
      }
    }
    input.className = "sandboxSelect filterValue";
    if (old != null) input.value = old;
    input.addEventListener("change", () => update());
    // Typing updates the plot after a short pause.
    input.addEventListener("input", () => {
      clearTimeout(input._t);
      input._t = setTimeout(() => update(), 350);
    });
    return input;
  };
  function addFilter(init = {}) {
    const li = document.createElement("li");
    li.className = "filterRow";
    const key = document.createElement("select");
    key.className = "sandboxSelect";
    key.setAttribute("aria-label", "Stat to filter on");
    for (const f of FEATURES) key.add(new Option(f.label, f.key));
    key.value = byKey[init.key] ? init.key : "miles";
    const op = document.createElement("select");
    op.className = "sandboxSelect";
    op.setAttribute("aria-label", "Comparison");
    for (const [v, label] of OPS) op.add(new Option(label, v));
    op.value = OPS.some(([v]) => v === init.op) ? init.op : "gte";
    const and = document.createElement("span");
    and.className = "filterAnd";
    and.textContent = "and";
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "filterRemove";
    remove.setAttribute("aria-label", "Remove this filter");
    remove.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
    const row = { li, key, op, a: null, b: null };
    const build = (keepA, keepB) => {
      const feature = byKey[key.value];
      const a = valueInput(feature, keepA), b = valueInput(feature, keepB);
      a.setAttribute("aria-label", "Value");
      b.setAttribute("aria-label", "Upper value");
      row.a?.replaceWith(a);
      row.b?.replaceWith(b);
      row.a = a;
      row.b = b;
      const between = op.value === "between";
      b.hidden = !between;
      and.hidden = !between;
    };
    li.append(key, op);
    row.a = document.createElement("span");
    row.b = document.createElement("span");
    li.append(row.a, and, row.b, remove);
    build(init.a, init.b);
    key.addEventListener("change", () => (build(), update()));
    op.addEventListener("change", () => (build(row.a.value, row.b.value), update()));
    remove.addEventListener("click", () => {
      filters.splice(filters.indexOf(row), 1);
      li.remove();
      update();
    });
    filters.push(row);
    filterList.appendChild(li);
    return row;
  }
  const passes = (r) =>
    filters.every((f) => {
      const feature = byKey[f.key.value];
      const a = parseValue(feature, f.a.value);
      const b = parseValue(feature, f.b.value);
      if (a == null || (f.op.value === "between" && b == null)) return true; // not filled in yet
      const v = valueOf(feature, r);
      if (v == null) return false;
      switch (f.op.value) {
        case "gte": return v >= a;
        case "gt": return v > a;
        case "lte": return v <= a;
        case "lt": return v < a;
        default: return v >= Math.min(a, b) && v <= Math.max(a, b);
      }
    });
  card.querySelector(".sandboxAddFilter").addEventListener("click", () => {
    const row = addFilter();
    update();
    row.a.focus();
  });
  for (const part of (params.get("f") || "").split(";").filter(Boolean)) {
    const [k, o, a, b] = part.split("|");
    addFilter({ key: k, op: o, a, b });
  }

  // ------------------------------------------------------------------ math

  const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;

  // The t value for a 95% interval with `df` degrees of freedom (a table for the smallest,
  // then the usual series around 1.96, good to about 0.001).
  function t95(df) {
    if (df < 1) return Infinity;
    if (df <= 5) return [12.706, 4.303, 3.182, 2.776, 2.571][df - 1];
    const z = 1.959964;
    return z + (z ** 3 + z) / (4 * df) + (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * df ** 2) +
      (3 * z ** 7 + 19 * z ** 5 + 17 * z ** 3 - 15 * z) / (384 * df ** 3);
  }

  function linearFit(xs, ys) {
    const mx = mean(xs), my = mean(ys);
    let sxy = 0, sxx = 0, syy = 0;
    for (let k = 0; k < xs.length; k++) {
      sxy += (xs[k] - mx) * (ys[k] - my);
      sxx += (xs[k] - mx) ** 2;
      syy += (ys[k] - my) ** 2;
    }
    if (sxx === 0) return null;
    const slope = sxy / sxx;
    const r = syy === 0 ? 0 : sxy / Math.sqrt(sxx * syy);
    // 95% confidence interval for the line: `ci(x)` is how far above and below it reaches.
    const df = xs.length - 2;
    const s = df > 0 ? Math.sqrt(Math.max(0, syy - slope * sxy) / df) : NaN;
    const t = t95(df);
    const ci = (x) => t * s * Math.sqrt(1 / xs.length + (x - mx) ** 2 / sxx);
    return { slope, intercept: my - slope * mx, r, r2: r * r, f: (x) => my + slope * (x - mx), ci, slopeCi: t * s / Math.sqrt(sxx) };
  }

  // Least squares on x scaled to [-1, 1], which keeps the equations well behaved.
  function polyFit(xs, ys, degree) {
    const lo = Math.min(...xs), hi = Math.max(...xs);
    if (hi === lo || xs.length <= degree + 1) return null;
    const scale = (x) => ((x - lo) / (hi - lo)) * 2 - 1;
    const n = degree + 1;
    // Columns: the normal equations, their right-hand side, then an identity matrix that
    // turns into the inverse (needed for the confidence band).
    const A = Array.from({ length: n }, (_, i) => Array.from({ length: 2 * n + 1 }, (_, j) => (j === n + 1 + i ? 1 : 0)));
    for (let k = 0; k < xs.length; k++) {
      const u = scale(xs[k]);
      const pow = [1];
      for (let p = 1; p < 2 * n; p++) pow.push(pow[p - 1] * u);
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) A[i][j] += pow[i + j];
        A[i][n] += pow[i] * ys[k];
      }
    }
    // Gaussian elimination with partial pivoting.
    for (let c = 0; c < n; c++) {
      let best = c;
      for (let rr = c + 1; rr < n; rr++) if (Math.abs(A[rr][c]) > Math.abs(A[best][c])) best = rr;
      [A[c], A[best]] = [A[best], A[c]];
      if (Math.abs(A[c][c]) < 1e-12) return null;
      for (let rr = 0; rr < n; rr++) {
        if (rr === c) continue;
        const m = A[rr][c] / A[c][c];
        for (let j = c; j <= 2 * n; j++) A[rr][j] -= m * A[c][j];
      }
    }
    const coef = A.map((row, i) => row[n] / row[i]);
    const f = (x) => {
      const u = scale(x);
      let y = 0;
      for (let i = n - 1; i >= 0; i--) y = y * u + coef[i];
      return y;
    };
    const my = mean(ys);
    let ssRes = 0, ssTot = 0;
    for (let k = 0; k < xs.length; k++) {
      ssRes += (ys[k] - f(xs[k])) ** 2;
      ssTot += (ys[k] - my) ** 2;
    }
    const r2 = ssTot === 0 ? 0 : 1 - ssRes / ssTot;
    const adj = xs.length - degree - 1 > 0 ? 1 - ((1 - r2) * (xs.length - 1)) / (xs.length - degree - 1) : null;
    const inv = A.map((row, i) => row.slice(n + 1).map((v) => v / row[i]));
    const df = xs.length - n;
    const s = Math.sqrt(ssRes / df), t = t95(df);
    const ci = (x) => {
      const u = scale(x);
      const pow = [1];
      for (let p = 1; p < n; p++) pow.push(pow[p - 1] * u);
      let v = 0;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) v += pow[i] * inv[i][j] * pow[j];
      return t * s * Math.sqrt(Math.max(0, v));
    };
    return { f, r2, adj, ci };
  }

  // About `count` round tick values covering [lo, hi].
  function ticks(lo, hi, count) {
    const span = hi - lo || 1;
    const raw = span / count;
    const mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count) || 10 * mag;
    const out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(+v.toFixed(10));
    return out;
  }

  // Dates get month ticks instead of round numbers.
  function dateTicks(lo, hi) {
    const months = (hi - lo) / 30.4;
    const every = [1, 2, 3, 6, 12, 24].find((m) => months / m <= 7) || 48;
    const out = [];
    const d = new Date(lo * DAY);
    let y = d.getUTCFullYear(), m = d.getUTCMonth() + 1;
    for (;;) {
      if (m >= 12) (y += Math.floor(m / 12)), (m %= 12);
      const v = Date.UTC(y, m, 1) / DAY;
      if (v > hi) break;
      if (m % every === 0 || every === 1) out.push(v);
      m += 1;
    }
    return out;
  }

  // ------------------------------------------------------------------ drawing

  const W = 800, H = 480, PAD = { l: 66, r: 18, t: 16, b: 54 };
  const el = (name, attrs, parent) => {
    const node = document.createElementNS(NS, name);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (parent) parent.appendChild(node);
    return node;
  };
  // Room on the left for the y tick labels plus the rotated y title, so they never touch on
  // a phone, where the text is drawn larger. Measures the labels in the plot's own font.
  function fitLeftPad(labels) {
    let widest = 0;
    for (const t of labels) {
      const probe = el("text", { x: 0, y: -100, class: "sandboxTick" }, svg);
      probe.textContent = t;
      widest = Math.max(widest, probe.getBBox().width || t.length * 12);
      probe.remove();
    }
    const probe = el("text", { x: 0, y: -100, class: "sandboxAxisLabel" }, svg);
    const titleSize = parseFloat(getComputedStyle(probe).fontSize) || 13;
    probe.remove();
    // Title band (its rotated text runs from about x=0 to x=16 + a little), a gap, the labels, then 8 to the axis.
    PAD.l = Math.max(66, Math.ceil(16 + titleSize * 0.35 + 10 + widest + 8));
  }

  // Color by any stat. Temperatures run cool blue → gray → warm orange around the middle
  // value shown; everything else goes light → dark blue. Runs without the stat stay gray.
  const NO_DATA = "#b9b9b9";
  const RAMPS = {
    div: ["#2f6db3", "#cfcac4", "#cc4b0c"],
    seq: ["#bcd7ec", "#4a8fc4", "#0b3a6e"],
  };
  const WEATHER = new Set(["temp", "feels", "humidity", "wind", "dew"]);
  const mix = (a, b, t) => {
    const ca = parseInt(a.slice(1), 16), cb = parseInt(b.slice(1), 16);
    const ch = (s) => Math.round(((ca >> s) & 255) * (1 - t) + ((cb >> s) & 255) * t);
    return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
  };
  function colorScale(f, pts) {
    const vals = pts.map((p) => valueOf(f, p.r)).filter((v) => v != null && Number.isFinite(v)).sort((a, b) => a - b);
    if (vals.length < 2) return null;
    const kind = ["temp", "feels", "dew"].includes(f.key) ? "div" : "seq";
    // Run stats can have a few extreme values (one very long run, a long break) that would leave
    // every other dot the same shade, so the top and bottom 2% share the end colors.
    const clip = !WEATHER.has(f.key) && f.key !== "date" && !f.discrete;
    const at = (q) => vals[Math.round((vals.length - 1) * q)];
    let lo = clip ? at(0.02) : vals[0], hi = clip ? at(0.98) : vals[vals.length - 1];
    if (lo === hi) (lo = vals[0], hi = vals[vals.length - 1]);
    const median = vals[Math.floor(vals.length / 2)];
    const mid = (kind === "div" || clip) && median > lo && median < hi ? median : kind === "div" ? median : (lo + hi) / 2;
    const [c0, c1, c2] = RAMPS[kind];
    const color = (v) => {
      if (v == null || !Number.isFinite(v)) return NO_DATA;
      if (v <= mid) return mix(c0, c1, mid === lo ? 1 : Math.max(0, (v - lo) / (mid - lo)));
      return mix(c1, c2, hi === mid ? 0 : Math.min(1, (v - mid) / (hi - mid)));
    };
    return { lo, mid, hi, color, stops: [c0, c1, c2], under: vals[0] < lo, over: vals[vals.length - 1] > hi };
  }
  function renderColorKey(f, scale, missing) {
    colorKey.replaceChildren();
    colorKey.hidden = !scale;
    if (!scale) return;
    const name = document.createElement("span");
    name.className = "colorKeyName";
    name.textContent = f.label;
    const bar = document.createElement("span");
    bar.className = "colorKeyBar";
    bar.style.background = `linear-gradient(to right, ${scale.stops.join(", ")})`;
    const ends = document.createElement("span");
    ends.className = "colorKeyEnds";
    // ≤ and ≥ mark an end color that also covers more extreme runs.
    for (const [v, sign] of [[scale.lo, scale.under ? "≤ " : ""], [scale.mid, ""], [scale.hi, scale.over ? "≥ " : ""]]) {
      const s = document.createElement("span");
      s.textContent = sign + f.fmt(v);
      ends.appendChild(s);
    }
    const scaleWrap = document.createElement("span");
    scaleWrap.className = "colorKeyScale";
    scaleWrap.append(bar, ends);
    colorKey.append(name, scaleWrap);
    if (missing) {
      const none = document.createElement("span");
      none.className = "colorKeyNone";
      none.innerHTML = '<span class="colorKeySwatch"></span>';
      none.append(`${WEATHER.has(f.key) ? "No weather" : "No data"} (${missing})`);
      colorKey.append(none);
    }
  }

  let points = [];
  // Lasso: runs picked on the plot (kept across axis changes), and runs left out.
  const selected = new Set();
  const excluded = new Set();
  const idOf = (r) => r[2];

  function draw() {
    const fx = byKey[xSel.value], fy = byKey[ySel.value];
    let from = -Infinity, to = Infinity;
    if (rangeSel.value === "custom") {
      if (fromIn.value) from = dayNum(fromIn.value);
      if (toIn.value) to = dayNum(toIn.value);
      if (from > to) [from, to] = [to, from];
    } else if (Number(rangeSel.value)) {
      from = dayNum(today) - Number(rangeSel.value) + 1;
    }
    const base = rows.filter((r) => dayNum(r[0]) >= from && dayNum(r[0]) <= to && !excluded.has(idOf(r)) && passes(r));
    colorKey.hidden = true;
    drawCorrelations(base);
    if (isHist()) return drawHistogram(base, fx);
    if (isBox()) return drawBoxes(base, fx);
    if (isRoll()) return drawRolling(base, fx);
    points = base
      .map((r) => ({ r, x: valueOf(fx, r), y: valueOf(fy, r) }))
      .filter((p) => p.x != null && p.y != null && Number.isFinite(p.x) && Number.isFinite(p.y));

    svg.replaceChildren();
    statsBox.replaceChildren();
    tip.hidden = true;
    renderLassoBars();
    if (points.length < 3) {
      el("text", { x: W / 2, y: H / 2, "text-anchor": "middle", class: "sandboxEmpty" }, svg).textContent =
        "Not enough runs have both of these stats.";
      return;
    }

    const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
    const pad = (lo, hi, discrete) => {
      if (discrete) return [lo - 0.5, hi + 0.5];
      const m = (hi - lo || Math.abs(hi) || 1) * 0.05;
      return [lo - m, hi + m];
    };
    const [x0, x1] = pad(Math.min(...xs), Math.max(...xs), fx.discrete);
    const [y0, y1] = pad(Math.min(...ys), Math.max(...ys), fy.discrete);
    const sx = (v) => PAD.l + ((v - x0) / (x1 - x0)) * (W - PAD.l - PAD.r);
    const sy = (v) => H - PAD.b - ((v - y0) / (y1 - y0)) * (H - PAD.t - PAD.b);

    // Grid and axes.
    const grid = el("g", { class: "sandboxGrid" }, svg);
    const xt = fx.key === "date" ? dateTicks(x0, x1) : fx.discrete ? [0, 1, 2, 3, 4, 5, 6].filter((v) => v >= x0 && v <= x1) : ticks(x0, x1, 7);
    const yt = fy.key === "date" ? dateTicks(y0, y1) : fy.discrete ? [0, 1, 2, 3, 4, 5, 6].filter((v) => v >= y0 && v <= y1) : ticks(y0, y1, 6);
    fitLeftPad(yt.map((v) => fy.fmt(v)));
    for (const v of xt) {
      el("line", { x1: sx(v), x2: sx(v), y1: PAD.t, y2: H - PAD.b }, grid);
      el("text", { x: sx(v), y: H - PAD.b + 18, "text-anchor": "middle", class: "sandboxTick" }, svg).textContent = fx.fmt(v);
    }
    for (const v of yt) {
      el("line", { x1: PAD.l, x2: W - PAD.r, y1: sy(v), y2: sy(v) }, grid);
      el("text", { x: PAD.l - 8, y: sy(v) + 4, "text-anchor": "end", class: "sandboxTick" }, svg).textContent = fy.fmt(v);
    }
    el("line", { x1: PAD.l, x2: W - PAD.r, y1: H - PAD.b, y2: H - PAD.b, class: "sandboxAxis" }, svg);
    el("line", { x1: PAD.l, x2: PAD.l, y1: PAD.t, y2: H - PAD.b, class: "sandboxAxis" }, svg);
    el("text", { x: (PAD.l + W - PAD.r) / 2, y: H - 10, "text-anchor": "middle", class: "sandboxAxisLabel" }, svg).textContent = fx.label;
    el("text", { x: 0, y: 0, transform: `translate(16 ${(PAD.t + H - PAD.b) / 2}) rotate(-90)`, "text-anchor": "middle", class: "sandboxAxisLabel" }, svg).textContent = fy.label;

    // Dots. Days of the week get a little sideways jitter so they don't pile into one dot.
    const jitter = (p, f) => (f.discrete ? ((parseInt(p.r[0].replace(/-/g, ""), 10) * 9301 + 49297) % 233280) / 233280 * 0.5 - 0.25 : 0);
    const fc = byKey[colorSel.value];
    const scale = fc ? colorScale(fc, points) : null;
    const dots = el("g", { class: scale ? "sandboxDots colored" : "sandboxDots" }, svg);
    let missing = 0;
    for (const p of points) {
      p.px = sx(p.x + jitter(p, fx));
      p.py = sy(p.y + jitter(p, fy) * 0.999);
      p.node = el("circle", { cx: p.px, cy: p.py, r: 4.5 }, dots);
      if (scale) {
        const cv = valueOf(fc, p.r);
        if (cv == null) (missing++, p.node.classList.add("noData"));
        p.node.style.setProperty("--c", scale.color(cv));
      }
    }
    // Gray no-data dots go underneath the colored ones.
    if (scale) for (const n of [...dots.querySelectorAll(".noData")].reverse()) dots.prepend(n);
    renderColorKey(fc, scale, missing);
    markSelection();

    // Fit lines, clipped to the plot area.
    el("clipPath", { id: "sandboxClip" }, svg).appendChild(el("rect", { x: PAD.l, y: PAD.t, width: W - PAD.l - PAD.r, height: H - PAD.t - PAD.b }));
    const lines = el("g", { "clip-path": "url(#sandboxClip)" }, svg);
    // 95% bands sit under the dots.
    const bands = el("g", { "clip-path": "url(#sandboxClip)" });
    svg.insertBefore(bands, dots);
    const band = (fit, cls) => {
      const lo = Math.min(...fxs), hi = Math.max(...fxs);
      const xsAt = Array.from({ length: 161 }, (_, k) => lo + ((hi - lo) * k) / 160);
      const half = xsAt.map((x) => fit.ci(x));
      if (!half.every(Number.isFinite)) return;
      let d = "";
      xsAt.forEach((x, k) => (d += `${k ? "L" : "M"}${sx(x).toFixed(1)},${sy(fit.f(x) + half[k]).toFixed(1)}`));
      for (let k = xsAt.length - 1; k >= 0; k--) d += `L${sx(xsAt[k]).toFixed(1)},${sy(fit.f(xsAt[k]) - half[k]).toFixed(1)}`;
      el("path", { d: d + "Z", class: cls }, bands);
    };
    const curve = (f, cls) => {
      const lo = Math.min(...fxs), hi = Math.max(...fxs);
      let d = "";
      for (let k = 0; k <= 160; k++) {
        const x = lo + ((hi - lo) * k) / 160;
        d += `${k ? "L" : "M"}${sx(x).toFixed(1)},${sy(f(x)).toFixed(1)}`;
      }
      el("path", { d, class: cls }, lines);
    };
    // With runs lassoed (at least 3 in view), the fits use only those.
    const chosen = points.filter((p) => selected.has(idOf(p.r)));
    const fitPts = chosen.length >= 3 ? chosen : points;
    const fxs = fitPts.map((p) => p.x), fys = fitPts.map((p) => p.y);
    const lin = linearFit(fxs, fys);
    const poly = polyFit(fxs, fys, Number(degSel.value));
    if (lin && linBox.checked) curve(lin.f, "fitLine fitLinear");
    if (poly && polyBox.checked) curve(poly.f, "fitLine fitPoly");
    if (ciOn()) {
      if (lin && linBox.checked) band(lin, "ciBand ciLinear");
      if (poly && polyBox.checked) band(poly, "ciBand ciPoly");
    }

    // Outliers: runs whose distance from the straight-line fit is more than 2.5 standard
    // deviations of those distances (residuals), measured on the same runs the fit uses.
    let outliers = null;
    if (outBox.checked && lin && fitPts.length > 3) {
      const res = fitPts.map((p) => p.y - lin.f(p.x));
      const sd = Math.sqrt(res.reduce((t, v) => t + v * v, 0) / (res.length - 2));
      outliers = 0;
      for (const p of points) {
        const off = sd > 0 && Math.abs(p.y - lin.f(p.x)) > 2.5 * sd;
        p.node.classList.toggle("outlier", off);
        if (off) (outliers++, dots.appendChild(p.node));
      }
    }

    // Numbers under the plot.
    const stat = (label, value, cls) => {
      const wrap = document.createElement("div");
      wrap.className = "sandboxStat" + (cls ? " " + cls : "");
      const dt = document.createElement("dt");
      dt.textContent = label;
      const dd = document.createElement("dd");
      dd.textContent = value;
      wrap.append(dt, dd);
      statsBox.appendChild(wrap);
    };
    stat("Runs", chosen.length >= 3 ? `${chosen.length} of ${points.length}` : points.length);
    if (outliers != null) stat("Outliers (2.5σ)", outliers, "statOutlier");
    if (lin && linBox.checked) {
      const per = fx.perScale || 1;
      const slope = lin.slope * per;
      const slopeText = fy.slopeFmt ? fy.slopeFmt(slope) : `${slope < 0 ? "−" : "+"}${Math.abs(slope).toLocaleString("en-US", { maximumSignificantDigits: 3 })} ${fy.unit}`;
      stat("Linear r", lin.r.toFixed(3), "statLinear");
      stat("Linear R²", lin.r2.toFixed(3), "statLinear");
      stat("Slope", `${slopeText} ${fx.perLabel || "per " + fx.unit}`, "statLinear");
      if (ciOn() && Number.isFinite(lin.slopeCi)) {
        const m = lin.slopeCi * per;
        const mText = fy.slopeFmt ? fy.slopeFmt(m).replace(/^[−+]/, "") : `${Math.abs(m).toLocaleString("en-US", { maximumSignificantDigits: 3 })} ${fy.unit}`;
        stat("Slope 95% CI", `± ${mText}`, "statLinear");
      }
    }
    if (!polyBox.checked) {
      // Polynomial numbers only when its line is on.
    } else if (poly) {
      stat(`Poly (deg ${degSel.value}) R²`, poly.r2.toFixed(3), "statPoly");
      if (poly.adj != null) stat("Adjusted R²", poly.adj.toFixed(3), "statPoly");
    } else {
      stat("Polynomial", "needs more runs", "statPoly");
    }
  }

  // ------------------------------------------------------------------ histogram

  // One stat's spread: bars of how many runs fall in each range, with the mean and median
  // marked. Clicking a bar selects its runs (they stay picked in the scatter view too).
  let bars = [];
  // Rolling average: each run as a faint dot over time, and a line through the average of
  // the runs in the chosen number of days ending at each run.
  function drawRolling(base, f) {
    points = [];
    bars = [];
    svg.replaceChildren();
    statsBox.replaceChildren();
    tip.hidden = true;
    renderLassoBars();
    svg.classList.remove("hasSelection");
    if (f.key === "date") {
      el("text", { x: W / 2, y: H / 2, "text-anchor": "middle", class: "sandboxEmpty" }, svg).textContent = "Pick a stat other than Date.";
      return;
    }
    const win = Number(winSel.value);
    const vals = base
      .map((r) => ({ r, x: dayNum(r[0]), y: valueOf(f, r) }))
      .filter((p) => p.y != null && Number.isFinite(p.y))
      .sort((a, b) => a.x - b.x);
    if (vals.length < 3) {
      el("text", { x: W / 2, y: H / 2, "text-anchor": "middle", class: "sandboxEmpty" }, svg).textContent = "Not enough runs have this stat.";
      return;
    }
    // Trailing window: runs from (day - win + 1) through day.
    let lo = 0, sum = 0, sq = 0;
    for (let k = 0; k < vals.length; k++) {
      sum += vals[k].y;
      sq += vals[k].y ** 2;
      while (vals[lo].x <= vals[k].x - win) (sum -= vals[lo].y), (sq -= vals[lo++].y ** 2);
      const n = k - lo + 1;
      vals[k].avg = sum / n;
      vals[k].n = n;
      // 95% confidence interval for the window's average (needs 2+ runs in the window).
      vals[k].ci = n > 1 ? t95(n - 1) * Math.sqrt(Math.max(0, (sq - n * vals[k].avg ** 2) / (n - 1)) / n) : null;
    }
    // One line point per day (the last run that day carries the full day's average).
    const line = vals.filter((p, k) => k === vals.length - 1 || vals[k + 1].x !== p.x);

    const xs = vals.map((p) => p.x), ys = vals.map((p) => p.y);
    const xm = (Math.max(...xs) - Math.min(...xs) || 1) * 0.02;
    const ym = (Math.max(...ys) - Math.min(...ys) || 1) * 0.05;
    const x0 = Math.min(...xs) - xm, x1 = Math.max(...xs) + xm;
    const y0 = Math.min(...ys) - ym, y1 = Math.max(...ys) + ym;
    const xt = dateTicks(x0, x1), yt = ticks(y0, y1, 6);
    fitLeftPad(yt.map((v) => f.fmt(v)));
    const sx = (v) => PAD.l + ((v - x0) / (x1 - x0)) * (W - PAD.l - PAD.r);
    const sy = (v) => H - PAD.b - ((v - y0) / (y1 - y0)) * (H - PAD.t - PAD.b);

    const grid = el("g", { class: "sandboxGrid" }, svg);
    for (const v of xt) {
      el("line", { x1: sx(v), x2: sx(v), y1: PAD.t, y2: H - PAD.b }, grid);
      el("text", { x: sx(v), y: H - PAD.b + 18, "text-anchor": "middle", class: "sandboxTick" }, svg).textContent = byKey.date.fmt(v);
    }
    for (const v of yt) {
      el("line", { x1: PAD.l, x2: W - PAD.r, y1: sy(v), y2: sy(v) }, grid);
      el("text", { x: PAD.l - 8, y: sy(v) + 4, "text-anchor": "end", class: "sandboxTick" }, svg).textContent = f.fmt(v);
    }
    el("line", { x1: PAD.l, x2: W - PAD.r, y1: H - PAD.b, y2: H - PAD.b, class: "sandboxAxis" }, svg);
    el("line", { x1: PAD.l, x2: PAD.l, y1: PAD.t, y2: H - PAD.b, class: "sandboxAxis" }, svg);
    el("text", { x: (PAD.l + W - PAD.r) / 2, y: H - 10, "text-anchor": "middle", class: "sandboxAxisLabel" }, svg).textContent = "Date";
    el("text", { x: 0, y: 0, transform: `translate(16 ${(PAD.t + H - PAD.b) / 2}) rotate(-90)`, "text-anchor": "middle", class: "sandboxAxisLabel" }, svg).textContent = f.label;

    // 95% band under everything else: one shape per stretch of days with 2+ runs in the window.
    if (ciOn()) {
      el("clipPath", { id: "sandboxClip" }, svg).appendChild(el("rect", { x: PAD.l, y: PAD.t, width: W - PAD.l - PAD.r, height: H - PAD.t - PAD.b }));
      const bands = el("g", { "clip-path": "url(#sandboxClip)" }, svg);
      let run = [];
      const flush = () => {
        if (run.length > 1) {
          let d = "";
          run.forEach((p, k) => (d += `${k ? "L" : "M"}${sx(p.x).toFixed(1)},${sy(p.avg + p.ci).toFixed(1)}`));
          for (let k = run.length - 1; k >= 0; k--) d += `L${sx(run[k].x).toFixed(1)},${sy(run[k].avg - run[k].ci).toFixed(1)}`;
          el("path", { d: d + "Z", class: "ciBand ciLinear" }, bands);
        }
        run = [];
      };
      line.forEach((p, k) => {
        if (p.ci == null || (k && p.x - line[k - 1].x >= win)) flush();
        if (p.ci != null) run.push(p);
      });
      flush();
    }
    const dots = el("g", { class: "sandboxDots rollDots" }, svg);
    for (const p of vals) {
      p.px = sx(p.x);
      p.py = sy(p.y);
      p.node = el("circle", { cx: p.px, cy: p.py, r: 3.5 }, dots);
    }
    points = vals;
    let d = "";
    // A new stretch starts when the window before a run held no runs (a gap of win days or more).
    line.forEach((p, k) => (d += `${k && p.x - line[k - 1].x < win ? "L" : "M"}${sx(p.x).toFixed(1)},${sy(p.avg).toFixed(1)}`));
    el("path", { d, class: "fitLine fitLinear rollLine" }, svg);

    const show = f.full || f.fmt;
    const stat = (label, value) => {
      const wrap = document.createElement("div");
      wrap.className = "sandboxStat";
      const dt = document.createElement("dt");
      dt.textContent = label;
      const dd = document.createElement("dd");
      dd.textContent = value;
      wrap.append(dt, dd);
      statsBox.appendChild(wrap);
    };
    const last = line[line.length - 1];
    const low = line.reduce((a, b) => (b.avg < a.avg ? b : a));
    const high = line.reduce((a, b) => (b.avg > a.avg ? b : a));
    stat("Runs", vals.length);
    stat("Latest", `${show(last.avg)} (${last.n} run${last.n === 1 ? "" : "s"})`);
    if (ciOn() && last.ci != null) stat("Latest 95% CI", `${show(last.avg - last.ci)} – ${show(last.avg + last.ci)}`);
    stat("Lowest", `${show(low.avg)}, ${byKey.date.full(low.x)}`);
    stat("Highest", `${show(high.avg)}, ${byKey.date.full(high.x)}`);
  }

  function drawHistogram(base, f) {
    points = [];
    bars = [];
    svg.replaceChildren();
    statsBox.replaceChildren();
    tip.hidden = true;
    renderLassoBars();
    svg.classList.remove("hasSelection");
    const vals = base.map((r) => ({ r, v: valueOf(f, r) })).filter((p) => p.v != null && Number.isFinite(p.v));
    if (vals.length < 2) {
      el("text", { x: W / 2, y: H / 2, "text-anchor": "middle", class: "sandboxEmpty" }, svg).textContent = "Not enough runs have this stat.";
      return;
    }
    const sorted = vals.map((p) => p.v).sort((a, b) => a - b);
    const lo = sorted[0], hi = sorted[sorted.length - 1];

    // Bin edges: one per day for the weekday, otherwise round steps.
    let start, step, count;
    if (f.discrete) {
      (start = -0.5), (step = 1), (count = 7);
    } else {
      const want = binsSel.value === "auto" ? Math.max(5, Math.min(40, Math.ceil(Math.sqrt(vals.length) * 1.2))) : Number(binsSel.value);
      const span = hi - lo || 1;
      const raw = span / want;
      const mag = 10 ** Math.floor(Math.log10(raw));
      // Pace and moving time step in whole seconds / minutes where possible.
      step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((sz) => sz >= raw) || 10 * mag;
      if ((f.key === "pace" || f.key === "fastPace") && binsSel.value === "auto") step = Math.max(1 / 60, Math.round(step * 60 / 5) * 5 / 60 || 5 / 60);
      start = Math.floor(lo / step) * step;
      count = Math.max(1, Math.ceil((hi - start) / step + 1e-9));
      if (start + count * step <= hi) count++;
    }
    for (let k = 0; k < count; k++) bars.push({ a: start + k * step, b: start + (k + 1) * step, runs: [] });
    for (const p of vals) {
      const k = Math.min(count - 1, Math.max(0, Math.floor((p.v - start) / step)));
      bars[k].runs.push(p.r);
    }
    const maxN = Math.max(...bars.map((b) => b.runs.length));
    const x0 = start, x1 = start + count * step;
    fitLeftPad(ticks(0, maxN * 1.08, 5).filter((n) => Number.isInteger(n)).map(String));
    const sx = (v) => PAD.l + ((v - x0) / (x1 - x0)) * (W - PAD.l - PAD.r);
    const sy = (n) => H - PAD.b - (n / (maxN * 1.08)) * (H - PAD.t - PAD.b);

    // Grid, count axis, and labels.
    const grid = el("g", { class: "sandboxGrid" }, svg);
    for (const n of ticks(0, maxN * 1.08, 5).filter((n) => Number.isInteger(n))) {
      el("line", { x1: PAD.l, x2: W - PAD.r, y1: sy(n), y2: sy(n) }, grid);
      el("text", { x: PAD.l - 8, y: sy(n) + 4, "text-anchor": "end", class: "sandboxTick" }, svg).textContent = n;
    }
    const xt = f.discrete ? [0, 1, 2, 3, 4, 5, 6] : f.key === "date" ? dateTicks(x0, x1) : ticks(x0, x1, 7);
    for (const v of xt) el("text", { x: sx(v), y: H - PAD.b + 18, "text-anchor": "middle", class: "sandboxTick" }, svg).textContent = f.fmt(v);
    el("line", { x1: PAD.l, x2: W - PAD.r, y1: H - PAD.b, y2: H - PAD.b, class: "sandboxAxis" }, svg);
    el("line", { x1: PAD.l, x2: PAD.l, y1: PAD.t, y2: H - PAD.b, class: "sandboxAxis" }, svg);
    el("text", { x: (PAD.l + W - PAD.r) / 2, y: H - 10, "text-anchor": "middle", class: "sandboxAxisLabel" }, svg).textContent = f.label;
    el("text", { x: 0, y: 0, transform: `translate(16 ${(PAD.t + H - PAD.b) / 2}) rotate(-90)`, "text-anchor": "middle", class: "sandboxAxisLabel" }, svg).textContent = "Runs";

    // Bars, with the selected runs in each drawn darker on top.
    const g = el("g", { class: "histBars" }, svg);
    const anySel = vals.some((p) => selected.has(idOf(p.r)));
    for (const bar of bars) {
      if (!bar.runs.length) continue;
      const left = sx(bar.a) + 1, width = Math.max(1, sx(bar.b) - sx(bar.a) - 2);
      bar.node = el("rect", { x: left, y: sy(bar.runs.length), width, height: H - PAD.b - sy(bar.runs.length), rx: 3, class: anySel ? "dim" : "" }, g);
      const picked = bar.runs.filter((r) => selected.has(idOf(r))).length;
      if (picked) el("rect", { x: left, y: sy(picked), width, height: H - PAD.b - sy(picked), rx: 3, class: "picked" }, g);
      bar.hit = el("rect", { x: left - 1, y: PAD.t, width: width + 2, height: H - PAD.b - PAD.t, class: "histHit" }, g);
      bar.hit.addEventListener("pointerenter", () => showBarTip(bar, f, vals.length));
      bar.hit.addEventListener("click", (e) => {
        if (!e.shiftKey) selected.clear();
        for (const r of bar.runs) selected.add(idOf(r));
        draw();
      });
    }

    // Mean and median.
    const mean = sorted.reduce((sum, v) => sum + v, 0) / sorted.length;
    const mid = sorted.length / 2;
    const median = sorted.length % 2 ? sorted[Math.floor(mid)] : (sorted[mid - 1] + sorted[mid]) / 2;
    const sd = Math.sqrt(sorted.reduce((sum, v) => sum + (v - mean) ** 2, 0) / Math.max(1, sorted.length - 1));
    el("line", { x1: sx(mean), x2: sx(mean), y1: PAD.t, y2: H - PAD.b, class: "histMean" }, svg);
    el("line", { x1: sx(median), x2: sx(median), y1: PAD.t, y2: H - PAD.b, class: "histMedian" }, svg);

    const show = f.full || f.fmt;
    const stat = (label, value) => {
      const wrap = document.createElement("div");
      wrap.className = "sandboxStat";
      const dt = document.createElement("dt");
      dt.textContent = label;
      const dd = document.createElement("dd");
      dd.textContent = value;
      wrap.append(dt, dd);
      statsBox.appendChild(wrap);
    };
    stat("Runs", vals.length);
    stat("Mean", show(mean));
    stat("Median", show(median));
    // Spread in the stat's own units (days for dates).
    stat("Std dev", f.key === "date" ? `${Math.round(sd)} days` : f.key === "pace" || f.key === "fastPace" ? mmss(sd) : f.key === "minutes" ? hmm(sd) : num(1)(sd));
    stat("Min", show(sorted[0]));
    stat("Max", show(sorted[sorted.length - 1]));
  }
  // ------------------------------------------------------------------ box plot

  const MONTH_NAMES = MONTHS;
  const DIST_BANDS = [[0, 3, "Under 3 mi"], [3, 6, "3–6 mi"], [6, 10, "6–10 mi"], [10, 13.1, "10–13.1 mi"], [13.1, Infinity, "13.1+ mi"]];
  // Which group a run falls in, as [sort key, label].
  const groupOf = (r) => {
    switch (groupSel.value) {
      case "weekday": return [r[11], WEEKDAYS[r[11]]];
      case "month": return [Number(r[0].slice(5, 7)), MONTH_NAMES[Number(r[0].slice(5, 7)) - 1]];
      case "year": return [Number(r[0].slice(0, 4)), r[0].slice(0, 4)];
      case "distance": {
        const k = DIST_BANDS.findIndex(([a, b]) => r[3] >= a && r[3] < b);
        return k < 0 ? null : [k, DIST_BANDS[k][2]];
      }
      default: return [0, "All runs"];
    }
  };
  // Linear-interpolated quantile of a sorted list.
  const quantile = (sorted, q) => {
    const at = (sorted.length - 1) * q, lo = Math.floor(at), hi = Math.ceil(at);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (at - lo);
  };

  function drawBoxes(base, f) {
    points = [];
    svg.replaceChildren();
    statsBox.replaceChildren();
    tip.hidden = true;
    renderLassoBars();
    svg.classList.remove("hasSelection");
    const groups = new Map();
    for (const r of base) {
      const v = valueOf(f, r);
      const g = groupOf(r);
      if (v == null || !Number.isFinite(v) || !g) continue;
      if (!groups.has(g[1])) groups.set(g[1], { key: g[0], label: g[1], items: [] });
      groups.get(g[1]).items.push({ r, v });
    }
    const list = [...groups.values()].sort((a, b) => a.key - b.key);
    const all = list.flatMap((g) => g.items.map((p) => p.v));
    if (all.length < 2) {
      el("text", { x: W / 2, y: H / 2, "text-anchor": "middle", class: "sandboxEmpty" }, svg).textContent = "Not enough runs have this stat.";
      return;
    }
    for (const g of list) {
      const v = g.items.map((p) => p.v).sort((a, b) => a - b);
      g.q1 = quantile(v, 0.25);
      g.med = quantile(v, 0.5);
      g.q3 = quantile(v, 0.75);
      const iqr = g.q3 - g.q1;
      g.lo = v.find((x) => x >= g.q1 - 1.5 * iqr);
      g.hi = [...v].reverse().find((x) => x <= g.q3 + 1.5 * iqr);
      g.mean = v.reduce((s, x) => s + x, 0) / v.length;
      g.out = g.items.filter((p) => p.v < g.lo || p.v > g.hi);
    }
    const lo = Math.min(...all), hi = Math.max(...all);
    const m = (hi - lo || 1) * 0.06;
    const y0 = lo - m, y1 = hi + m;
    const sy = (v) => H - PAD.b - ((v - y0) / (y1 - y0)) * (H - PAD.t - PAD.b);
    fitLeftPad((f.key === "date" ? dateTicks(y0, y1) : f.discrete ? [0, 1, 2, 3, 4, 5, 6] : ticks(y0, y1, 6)).map((v) => f.fmt(v)));
    const slot = (W - PAD.l - PAD.r) / list.length;
    const cx = (k) => PAD.l + slot * (k + 0.5);
    const bw = Math.min(70, slot * 0.55);

    const grid = el("g", { class: "sandboxGrid" }, svg);
    const yt = f.key === "date" ? dateTicks(y0, y1) : f.discrete ? [0, 1, 2, 3, 4, 5, 6] : ticks(y0, y1, 6);
    for (const v of yt) {
      el("line", { x1: PAD.l, x2: W - PAD.r, y1: sy(v), y2: sy(v) }, grid);
      el("text", { x: PAD.l - 8, y: sy(v) + 4, "text-anchor": "end", class: "sandboxTick" }, svg).textContent = f.fmt(v);
    }
    el("line", { x1: PAD.l, x2: W - PAD.r, y1: H - PAD.b, y2: H - PAD.b, class: "sandboxAxis" }, svg);
    el("line", { x1: PAD.l, x2: PAD.l, y1: PAD.t, y2: H - PAD.b, class: "sandboxAxis" }, svg);
    el("text", { x: 0, y: 0, transform: `translate(16 ${(PAD.t + H - PAD.b) / 2}) rotate(-90)`, "text-anchor": "middle", class: "sandboxAxisLabel" }, svg).textContent = f.label;
    const groupName = groupSel.options[groupSel.selectedIndex].text;
    if (groupSel.value !== "none") el("text", { x: (PAD.l + W - PAD.r) / 2, y: H - 10, "text-anchor": "middle", class: "sandboxAxisLabel" }, svg).textContent = groupName;

    const show = f.full || f.fmt;
    const layer = el("g", { class: "boxes" }, svg);
    const anySel = list.some((g) => g.items.some((p) => selected.has(idOf(p.r))));
    list.forEach((g, k) => {
      const x = cx(k);
      el("text", { x, y: H - PAD.b + 18, "text-anchor": "middle", class: "sandboxTick" }, svg).textContent = `${g.label} (${g.items.length})`;
      const box = el("g", { class: "boxGroup" + (anySel && !g.items.some((p) => selected.has(idOf(p.r))) ? " dim" : "") }, layer);
      el("line", { x1: x, x2: x, y1: sy(g.hi), y2: sy(g.q3), class: "boxWhisker" }, box);
      el("line", { x1: x, x2: x, y1: sy(g.q1), y2: sy(g.lo), class: "boxWhisker" }, box);
      for (const v of [g.lo, g.hi]) el("line", { x1: x - bw / 4, x2: x + bw / 4, y1: sy(v), y2: sy(v), class: "boxWhisker" }, box);
      el("rect", { x: x - bw / 2, y: sy(g.q3), width: bw, height: Math.max(1, sy(g.q1) - sy(g.q3)), rx: 4, class: "boxBody" }, box);
      el("line", { x1: x - bw / 2, x2: x + bw / 2, y1: sy(g.med), y2: sy(g.med), class: "boxMedian" }, box);
      // Runs picked elsewhere show as red ticks beside the box.
      for (const p of g.items) if (selected.has(idOf(p.r))) el("line", { x1: x + bw / 2 + 3, x2: x + bw / 2 + 11, y1: sy(p.v), y2: sy(p.v), class: "boxPicked" }, box);
      const hit = el("rect", { x: x - slot / 2 + 2, y: PAD.t, width: slot - 4, height: H - PAD.b - PAD.t, class: "boxHit" }, box);
      hit.addEventListener("pointerenter", () => {
        tipAt(x, sy(g.q3), [
          [`${g.label} · ${g.items.length} run${g.items.length === 1 ? "" : "s"}`, true],
          [`Median ${show(g.med)} · mean ${show(g.mean)}`],
          [`Middle half ${show(g.q1)} – ${show(g.q3)}`],
          [`Whiskers ${show(g.lo)} – ${show(g.hi)}${g.out.length ? ` · ${g.out.length} outlier${g.out.length === 1 ? "" : "s"}` : ""}`],
        ]);
      });
      hit.addEventListener("click", (e) => {
        if (!e.shiftKey) selected.clear();
        for (const p of g.items) selected.add(idOf(p.r));
        draw();
      });
      // Outliers: one dot per run; hover for the run, click to open it.
      for (const p of g.out) {
        const dot = el("circle", { cx: x, cy: sy(p.v), r: 4.5, class: "boxOut" + (selected.has(idOf(p.r)) ? " picked" : "") }, layer);
        dot.addEventListener("pointerenter", () => tipAt(x, sy(p.v), [[p.r[1], true], [byKey.date.full(dayNum(p.r[0]))], [`${f.label}: ${show(p.v)}`]]));
        dot.addEventListener("click", () => (location.href = p.r[2]));
      }
    });

    const stat = (label, value) => {
      const wrap = document.createElement("div");
      wrap.className = "sandboxStat";
      const dt = document.createElement("dt");
      dt.textContent = label;
      const dd = document.createElement("dd");
      dd.textContent = value;
      wrap.append(dt, dd);
      statsBox.appendChild(wrap);
    };
    stat("Runs", all.length);
    stat("Groups", list.length);
    const byMed = list.filter((g) => g.items.length >= 3).sort((a, b) => a.med - b.med);
    if (byMed.length > 1) {
      stat("Lowest median", `${byMed[0].label} · ${show(byMed[0].med)}`);
      stat("Highest median", `${byMed.at(-1).label} · ${show(byMed.at(-1).med)}`);
    } else if (list.length === 1) {
      stat("Median", show(list[0].med));
      stat("Middle half", `${show(list[0].q1)} – ${show(list[0].q3)}`);
      stat("Outliers", list[0].out.length);
    }
  }
  // Popup at an SVG point: lines of [text, bold?].
  function tipAt(x, y, lines) {
    tip.replaceChildren();
    for (const [text, bold] of lines) {
      const node = document.createElement(bold ? "strong" : "span");
      node.textContent = text;
      tip.appendChild(node);
    }
    tip.hidden = false;
    const r = svg.getBoundingClientRect();
    const left = (x / W) * r.width, top = (y / H) * r.height;
    tip.style.left = `${Math.min(Math.max(left, 100), r.width - 100)}px`;
    tip.style.top = `${top}px`;
    tip.classList.toggle("below", top < 90);
  }

  function showBarTip(bar, f, total) {
    tip.replaceChildren();
    const title = document.createElement("strong");
    const show = f.full || f.fmt;
    title.textContent = f.discrete ? f.fmt(bar.a + 0.5) : `${show(bar.a)} – ${show(bar.b)}`;
    const n = document.createElement("span");
    n.textContent = `${bar.runs.length} run${bar.runs.length === 1 ? "" : "s"} · ${Math.round((bar.runs.length / total) * 100)}%`;
    tip.append(title, n);
    tip.hidden = false;
    const r = svg.getBoundingClientRect();
    const box = bar.node.getBBox();
    const left = ((box.x + box.width / 2) / W) * r.width, top = (box.y / H) * r.height;
    tip.style.left = `${Math.min(Math.max(left, 90), r.width - 90)}px`;
    tip.style.top = `${top}px`;
    tip.classList.toggle("below", top < 70);
  }

  // ------------------------------------------------------------------ hover

  let active = null;
  const toSvg = (e) => {
    const r = svg.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H, r];
  };
  const nearest = (e) => {
    const [x, y, r] = toSvg(e);
    const reach = 16 * (W / r.width);
    let best = null, bestD = reach * reach;
    for (const p of points) {
      const d = (p.px - x) ** 2 + (p.py - y) ** 2;
      if (d < bestD) (best = p), (bestD = d);
    }
    return best;
  };
  svg.addEventListener("pointermove", (e) => {
    if (isHist() || isBox()) {
      const cls = e.target.classList;
      if (!cls?.contains("histHit") && !cls?.contains("boxHit") && !cls?.contains("boxOut")) tip.hidden = true;
      return;
    }
    if (lasso?.moved) return;
    const p = nearest(e);
    if (p === active) return;
    active?.node.classList.remove("active");
    active = p;
    if (!p) {
      tip.hidden = true;
      svg.style.cursor = "";
      return;
    }
    p.node.classList.add("active");
    p.node.parentNode.appendChild(p.node); // on top
    svg.style.cursor = "pointer";
    const fx = byKey[xSel.value], fy = byKey[ySel.value];
    tip.replaceChildren();
    const title = document.createElement("strong");
    title.textContent = p.r[1];
    const when = document.createElement("span");
    when.textContent = byKey.date.full(dayNum(p.r[0]));
    const vals = document.createElement("span");
    vals.textContent = isRoll()
      ? `${fx.label}: ${(fx.full || fx.fmt)(p.y)} · ${winSel.value}-day average: ${(fx.full || fx.fmt)(p.avg)} (${p.n} run${p.n === 1 ? "" : "s"})`
      : `${fx.label}: ${(fx.full || fx.fmt)(p.x)} · ${fy.label}: ${(fy.full || fy.fmt)(p.y)}`;
    tip.append(title, when, vals);
    const fc = byKey[colorSel.value];
    if (fc && !isRoll() && fc !== fx && fc !== fy) {
      const cv = valueOf(fc, p.r);
      const line = document.createElement("span");
      line.textContent = `${fc.label}: ${cv == null ? "no data" : fc.fmt(cv)}`;
      tip.append(line);
    }
    tip.hidden = false;
    const r = svg.getBoundingClientRect();
    const left = (p.px / W) * r.width, top = (p.py / H) * r.height;
    tip.style.left = `${Math.min(Math.max(left, 90), r.width - 90)}px`;
    tip.style.top = `${top}px`;
    tip.classList.toggle("below", top < 90);
  });
  const hideTip = () => {
    active?.node.classList.remove("active");
    active = null;
    tip.hidden = true;
    svg.style.cursor = "";
  };
  svg.addEventListener("pointerleave", hideTip);
  // pointerleave can be missed (a fast move, a drag that started elsewhere), so also hide
  // the popup whenever the pointer is anywhere off the plot, on scroll, or when the window loses focus.
  document.addEventListener("pointermove", (e) => {
    if (!tip.hidden && !svg.contains(e.target)) hideTip();
  }, { passive: true });
  document.addEventListener("pointerdown", (e) => !svg.contains(e.target) && hideTip());
  window.addEventListener("scroll", hideTip, { passive: true });
  window.addEventListener("blur", hideTip);
  svg.addEventListener("click", (e) => {
    if (lassoJustEnded) return;
    const p = nearest(e);
    if (p) location.href = p.r[2];
  });

  // ------------------------------------------------------------------ lasso

  const lassoBar = card.querySelector(".lassoBar");
  const excludedBar = card.querySelector(".excludedBar");
  const lassoToggle = card.querySelector(".lassoToggle");
  function markSelection() {
    const any = points.some((p) => selected.has(idOf(p.r)));
    svg.classList.toggle("hasSelection", any);
    for (const p of points) p.node.classList.toggle("picked", selected.has(idOf(p.r)));
    // Picked dots on top.
    for (const p of points) if (selected.has(idOf(p.r))) p.node.parentNode.appendChild(p.node);
  }
  function renderLassoBars() {
    const inView = rows.filter((r) => selected.has(idOf(r)));
    lassoBar.hidden = selected.size === 0;
    if (selected.size) {
      lassoBar.querySelector(".lassoCount").textContent = `${selected.size} run${selected.size === 1 ? "" : "s"} selected`;
      const ul = lassoBar.querySelector("ul");
      ul.replaceChildren();
      for (const r of inView.slice().sort((a, b) => b[0].localeCompare(a[0]))) {
        const li = document.createElement("li");
        const a = document.createElement("a");
        a.href = r[2];
        a.textContent = r[1];
        const d = document.createElement("span");
        d.textContent = " · " + byKey.date.full(dayNum(r[0]));
        li.append(a, d);
        ul.appendChild(li);
      }
    }
    excludedBar.hidden = excluded.size === 0;
    excludedBar.querySelector(".excludedCount").textContent = `${excluded.size} run${excluded.size === 1 ? "" : "s"} left out`;
  }
  // Even-odd ray test: is (x, y) inside the polygon?
  const inside = (x, y, poly) => {
    let hit = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  };
  let lasso = null, lassoJustEnded = false;
  const lassoMode = () => lassoToggle.getAttribute("aria-pressed") === "true";
  lassoToggle.addEventListener("click", () => {
    const on = !lassoMode();
    lassoToggle.setAttribute("aria-pressed", String(on));
    svg.classList.toggle("lassoMode", on);
  });
  svg.addEventListener("pointerdown", (e) => {
    // A mouse can always lasso; on a touch screen, only with Lasso switched on (so the page still scrolls).
    if (isHist() || isBox() || isRoll() || (e.pointerType === "mouse" ? e.button !== 0 : !lassoMode())) return;
    const [x, y] = toSvg(e);
    lasso = { pts: [[x, y]], add: e.shiftKey, moved: false, path: null, id: e.pointerId };
  });
  svg.addEventListener("pointermove", (e) => {
    if (!lasso || e.pointerId !== lasso.id) return;
    const [x, y] = toSvg(e);
    const [x0, y0] = lasso.pts[0];
    if (!lasso.moved && Math.hypot(x - x0, y - y0) < 8) return;
    if (!lasso.moved) {
      lasso.moved = true;
      try { svg.setPointerCapture(e.pointerId); } catch (err) { /* keeps working without capture */ }
      lasso.path = el("path", { class: "lassoPath" }, svg);
      tip.hidden = true;
      active?.node.classList.remove("active");
      active = null;
    }
    lasso.pts.push([x, y]);
    lasso.path.setAttribute("d", "M" + lasso.pts.map((p) => p.map((v) => v.toFixed(1)).join(",")).join("L") + "Z");
  });
  const endLasso = (e) => {
    if (!lasso || e.pointerId !== lasso.id) return;
    const done = lasso;
    lasso = null;
    if (!done.moved) return; // a plain click
    lassoJustEnded = true;
    setTimeout(() => (lassoJustEnded = false), 0);
    done.path.remove();
    if (!done.add) selected.clear();
    for (const p of points) if (inside(p.px, p.py, done.pts)) selected.add(idOf(p.r));
    draw();
  };
  svg.addEventListener("pointerup", endLasso);
  svg.addEventListener("pointercancel", (e) => {
    if (lasso?.path) lasso.path.remove();
    lasso = null;
  });
  lassoBar.addEventListener("click", (e) => {
    const what = e.target.closest("[data-lasso]")?.dataset.lasso;
    if (!what) return;
    if (what === "exclude") for (const id of selected) excluded.add(id);
    if (what === "only") for (const p of points) if (!selected.has(idOf(p.r))) excluded.add(idOf(p.r));
    selected.clear();
    draw();
  });
  excludedBar.addEventListener("click", (e) => {
    if (!e.target.closest('[data-lasso="restore"]')) return;
    excluded.clear();
    draw();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && selected.size) {
      selected.clear();
      draw();
    }
  });

  // ------------------------------------------------------------------ correlation leaderboard

  // Pearson r for every pair of stats (day of week left out: it's a label, not an amount;
  // weather against weather left out too),
  // using the runs that have both. Three lists: pairs with distance, pairs with pace, and
  // every other pair. Each is sorted by the size of r, ignoring its sign.
  const CORR_TOP = 10;
  const CORR_MIN_RUNS = 10;
  const corrLists = [...document.querySelectorAll(".corrList")];
  const corrFeatures = FEATURES.filter((f) => !f.discrete);
  // Weather stats are left out against each other (temperature vs feels like says nothing about running).
  function pearson(rowsIn, fa, fb) {
    const as = [], bs = [];
    for (const r of rowsIn) {
      const a = valueOf(fa, r), b = valueOf(fb, r);
      if (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b)) continue;
      as.push(a), bs.push(b);
    }
    const n = as.length;
    if (n < CORR_MIN_RUNS) return null;
    const ma = mean(as), mb = mean(bs);
    let sab = 0, saa = 0, sbb = 0;
    for (let k = 0; k < n; k++) {
      sab += (as[k] - ma) * (bs[k] - mb);
      saa += (as[k] - ma) ** 2;
      sbb += (bs[k] - mb) ** 2;
    }
    if (saa === 0 || sbb === 0) return null;
    return { r: sab / Math.sqrt(saa * sbb), n };
  }
  function drawCorrelations(base) {
    if (!corrLists.length) return;
    const pairs = [];
    corrFeatures.forEach((a, i) => {
      for (const b of corrFeatures.slice(i + 1)) {
        if (WEATHER.has(a.key) && WEATHER.has(b.key)) continue;
        const c = pearson(base, a, b);
        if (c) pairs.push({ a, b, ...c });
      }
    });
    pairs.sort((p, q) => Math.abs(q.r) - Math.abs(p.r));
    const has = (p, key) => p.a.key === key || p.b.key === key;
    for (const ol of corrLists) {
      const key = ol.dataset.corr;
      const list = key === "other" ? pairs.filter((p) => !has(p, "miles") && !has(p, "pace")) : pairs.filter((p) => has(p, key));
      ol.replaceChildren();
      if (!list.length) {
        const li = document.createElement("li");
        li.className = "corrEmpty";
        li.textContent = `Needs at least ${CORR_MIN_RUNS} runs.`;
        ol.appendChild(li);
        continue;
      }
      for (const p of list.slice(0, CORR_TOP)) {
        // In the distance and pace lists, name only the other stat.
        const other = key === "other" ? null : p.a.key === key ? p.b : p.a;
        const li = document.createElement("li");
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "corrRow";
        const name = document.createElement("span");
        name.className = "corrName";
        const short = (f) => f.label.replace(/ \(.*\)$/, ""); // no units, to save room
        name.textContent = other ? short(other) : `${short(p.a)} × ${short(p.b)}`;
        const bar = document.createElement("span");
        bar.className = "corrBar";
        const fill = document.createElement("span");
        fill.className = p.r < 0 ? "neg" : "pos";
        fill.style.width = `${(Math.abs(p.r) * 50).toFixed(1)}%`;
        bar.appendChild(fill);
        const val = document.createElement("span");
        val.className = "corrVal";
        val.textContent = `${p.r < 0 ? "−" : "+"}${Math.abs(p.r).toFixed(2)}`;
        btn.append(name, bar, val);
        // Click: show this pair on the scatter plot.
        btn.addEventListener("click", () => {
          modeSel.value = "scatter";
          [xSel.value, ySel.value] = other ? [other.key, key] : [p.a.key, p.b.key];
          update();
          card.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
        });
        li.appendChild(btn);
        ol.appendChild(li);
      }
    }
  }

  // ------------------------------------------------------------------ controls

  const update = () => {
    degSel.disabled = !polyBox.checked;
    customBox.hidden = rangeSel.value !== "custom";
    card.classList.toggle("histMode", isHist());
    card.classList.toggle("boxMode", isBox());
    card.classList.toggle("rollMode", isRoll());
    card.querySelector(".xLabel").textContent = isHist() || isBox() || isRoll() ? "Stat" : "X axis";
    saveState();
    draw();
  };
  for (const c of [modeSel, binsSel, winSel, groupSel, xSel, ySel, rangeSel, degSel, linBox, polyBox, outBox, colorSel, fromIn, toIn]) c.addEventListener("change", update);
  for (const b of ciBoxes) b.addEventListener("change", () => {
    for (const o of ciBoxes) o.checked = b.checked;
    update();
  });
  card.querySelector(".sandboxSwap").addEventListener("click", () => {
    [xSel.value, ySel.value] = [ySel.value, xSel.value];
    update();
  });
  update();
})();
