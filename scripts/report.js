// Create report (BETA): turns a dropped run file into a page like the site's run pages. The
// file never leaves the browser: report-files.js reads it, run-math.js (the same math the site
// is built with) works out the splits and paces, and the run pages' own scripts draw the map,
// charts and flyovers.
const version = new URL(import.meta.url).search;
const [{ readRun, zipNames, unzipOne, FileProblem }, math] = await Promise.all([
  import("./report-files.js" + version),
  import("./run-math.js" + version),
]);
const { METERS_PER_MILE, splitsAndSeries, useMovingTime, fastPace, routeSamples, splitRows, simplify, encodePolyline, formatDuration } = math;

const root = document.getElementById("report");
const drop = root.querySelector(".reportDrop");
const input = root.querySelector(".reportFile");
const status = root.querySelector(".reportStatus");
const pick = root.querySelector(".reportPick");
let busy = false, zip = null;

const say = (message, bad = false) => {
  status.textContent = message;
  status.classList.toggle("bad", bad);
};

// Runs one step at a time, and turns anything that goes wrong into a plain message.
async function attempt(step) {
  if (busy) return;
  busy = true;
  say("Reading your file…");
  await new Promise((r) => setTimeout(r, 30)); // let the message show before the work starts
  try {
    await step();
  } catch (err) {
    console.error(err);
    say(err instanceof FileProblem ? err.message : "Sorry, that file couldn't be read.", true);
  }
  busy = false;
}

const open = (file) =>
  attempt(async () => {
    pick.hidden = true;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const names = await zipNames(bytes);
    if (!names) return show(await readRun(bytes));
    if (!names.length) throw new FileProblem("There's no FIT, GPX or TCX file in that zip.");
    if (names.length === 1) return show(await readRun(await unzipOne(bytes, names[0])));
    zip = bytes;
    const select = pick.querySelector("select");
    select.replaceChildren(new Option("Choose…", ""), ...names.map((n) => new Option(n.split("/").pop(), n)));
    pick.hidden = false;
    say("");
  });

input.addEventListener("change", () => {
  if (input.files[0]) open(input.files[0]);
  input.value = ""; // so picking the same file again still counts
});
pick.querySelector("select").addEventListener("change", (e) => {
  const name = e.target.value;
  if (name) attempt(async () => show(await readRun(await unzipOne(zip, name))));
});

// Dropping works anywhere on the page, so a near miss doesn't open the file instead.
const hasFile = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
addEventListener("dragover", (e) => {
  if (!hasFile(e)) return;
  e.preventDefault();
  drop.classList.add("over");
});
addEventListener("dragleave", (e) => !e.relatedTarget && drop.classList.remove("over"));
addEventListener("drop", (e) => {
  if (!hasFile(e)) return;
  e.preventDefault();
  drop.classList.remove("over");
  if (drop.isConnected && e.dataTransfer.files[0]) open(e.dataTransfer.files[0]);
});

// ---------------------------------------------------------------- The report

// Average of one chart sample column over moving time.
function average(series, col) {
  let sum = 0, secs = 0;
  for (let i = 1; i < series.length; i++) {
    const dt = series[i][0] - series[i - 1][0];
    if (dt <= 0 || !series[i][col]) continue;
    sum += series[i][col] * dt;
    secs += dt;
  }
  return secs ? Math.round(sum / secs) : null;
}

// Meters climbed, for files that don't say: every climb from its low point to its high point.
// A climb or drop has to reach 3 m to count, so GPS wobble doesn't add up.
function climbed(series) {
  let low = null, high = null, up = 0, climbing = false;
  for (const [, , alt] of series) {
    if (alt == null) continue;
    if (low == null) low = high = alt;
    if (climbing) {
      high = Math.max(high, alt);
      if (high - alt >= 3) {
        up += high - low;
        low = alt;
        climbing = false;
      }
    } else {
      low = Math.min(low, alt);
      if (alt - low >= 3) {
        high = alt;
        climbing = true;
      }
    }
  }
  return climbing ? up + high - low : up;
}

async function show(run) {
  const { records, session } = run;
  const a = splitsAndSeries(records);
  useMovingTime(a);
  const { series } = a;
  const meters = session.meters || series.at(-1)[1] - series[0][1];
  const seconds = series.at(-1)[0];
  const miles = meters / METERS_PER_MILE;
  if (!(seconds > 0) || miles < 0.1) throw new FileProblem("That run is too short for a report.");
  const elapsed = session.elapsed || (records.at(-1).timestamp - records[0].timestamp) / 1000;
  const fast = fastPace(series);
  const fastAt = fast ? fast.at.map((m) => Math.round(m * 1000) / 1000).join(",") : null;
  const rows = splitRows(a.splits, fast);
  const starred = rows.filter((s) => s.fast).map((s) => s.n);

  const page = document.getElementById("reportTemplate").content.cloneNode(true);
  const $ = (sel) => page.querySelector(sel);
  const name = run.name || "Run report";
  $(".reportName").textContent = name;
  // The watch's own clock if the file has it, or else this device's time zone.
  const date = new Date(run.start + (run.offset ?? 0)).toLocaleDateString("en-US", {
    weekday: "long", month: "long", day: "numeric", year: "numeric", ...(run.offset != null && { timeZone: "UTC" }),
  });
  $(".reportDate").textContent = date + (run.device ? ` · recorded on ${run.device}` : "");

  const ascent = session.ascent ?? climbed(series);
  const highest = session.maxHr || records.reduce((max, r) => Math.max(max, r.heartRate || 0), 0);
  const avgHr = session.avgHr || average(series, 3), cadence = average(series, 4);
  const cards = [
    ["Distance", miles.toFixed(1) + " mi"],
    ["Moving time", formatDuration(seconds)],
    ["Pace", formatDuration(seconds / miles) + " /mi"],
    fast && ["90th percentile pace", formatDuration(fast.pace * 60) + " /mi", starred.length && `during mile${starred.length > 1 ? "s" : ""} ${starred.join(", ")}`],
    ascent > 0 && ["Elevation gain", Math.round(ascent * 3.28084) + " ft"],
    avgHr && ["Avg heart rate", Math.round(avgHr) + " bpm"],
    highest && ["Max heart rate", highest + " bpm"],
    cadence && ["Cadence", cadence + " spm"],
    session.calories && ["Calories", String(session.calories)],
    elapsed - seconds > 30 && ["Elapsed time", formatDuration(elapsed)],
  ];
  const make = (tag, cls, txt) => Object.assign(document.createElement(tag), { className: cls, textContent: txt });
  for (const [label, value, sub] of cards.filter(Boolean)) {
    const card = make("div", "stat", "");
    card.append(make("div", "statLabel", label), make("div", "statValue", value));
    if (sub) card.append(make("div", "statSub", sub));
    $(".runPageStats").append(card);
  }

  // Map
  const pts = simplify(records.filter((r) => r.lat != null && r.lng != null).map((r) => [r.lat, r.lng]), 5);
  const mapped = pts.length > 1;
  if (mapped) {
    const map = $("#runMap");
    map.dataset.segments = JSON.stringify([encodePolyline(pts)]);
    const route = routeSamples(pts, series);
    if (route) map.dataset.colorRoute = JSON.stringify([route]);
    else $(".mapPickers").remove();
    if (fastAt) map.dataset.fastAt = fastAt;
  } else $(".mapCard").remove();

  // Splits
  if (!starred.length) $(".splitsNote").remove();
  for (const s of rows) {
    const tr = document.createElement("tr");
    tr.dataset.from = s.from;
    tr.dataset.to = s.to;
    const pace = make("td", "", s.pace + " /mi");
    if (s.fast) {
      const star = make("span", "fastFlag", "★");
      star.setAttribute("role", "img");
      star.setAttribute("aria-label", "90th percentile pace");
      pace.append(" ", star);
    }
    tr.append(make("td", "", s.label), pace, ...[[s.elev, " ft"], [s.hr, " bpm"], [s.cadence, " spm"]].map(([v, unit]) => make("td", "", v == null ? "–" : v + unit)));
    $(".splits tbody").append(tr);
  }
  if (!rows.length) $(".splitsCard").remove();

  // Charts
  if (fastAt) $(".runCharts").dataset.fastAt = fastAt;
  else $(".fastNote").remove();
  $(".runSeries").textContent = JSON.stringify(series);

  root.replaceChildren(page);
  document.title = `${name} (BETA)`;
  scrollTo(0, 0);
  await draw(mapped);
}

// The run pages' scripts draw whatever is on the page when they load, so they come last.
async function draw(mapped) {
  const load = (src, integrity) =>
    new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      if (integrity) Object.assign(s, { integrity, crossOrigin: "" });
      s.onload = resolve;
      s.onerror = () => reject(new Error("Couldn't load " + src));
      document.body.append(s);
    });
  await load("/scripts/run-charts.js" + version);
  if (!mapped) return;
  await load("https://unpkg.com/leaflet@1.9.4/dist/leaflet.js", "sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=");
  for (const f of ["running", "flyover-runners", "run-flyover"]) await load(`/scripts/${f}.js${version}`);
}
