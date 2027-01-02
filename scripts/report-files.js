// Reads a run file for the Create report page: FIT (Garmin, COROS and most watches), GPX or
// TCX, on its own, gzipped, or in a zip. Everything happens in the browser.
//
// readRun() returns { name, start (ms), offset (ms from UTC, or null), device, records, session }.
// Each record is { timestamp (ms), distance (m), altitude (m), heartRate, cadence (one foot,
// per minute), fractionalCadence, lat, lng }, the shape lib/run-math.js reads.
//
// The FIT reader is our own small one: Garmin's library can't be published on a website
// (its license), so the site only uses that one while building.

const version = new URL(import.meta.url).search; // the page's ?v=, so a deploy refreshes this too
const { haversine } = await import("./run-math.js" + version);

const RUN_FILE = /\.(fit|gpx|tcx)(\.gz)?$/i;

// Problems worth telling the visitor about, in words they can act on.
export class FileProblem extends Error {}

// The run files in a zip: [names], newest first by name. Null if it isn't a zip.
export async function zipNames(bytes) {
  if (!isZip(bytes)) return null;
  const { unzipSync } = await import("./vendor/fflate.js" + version);
  const names = [];
  // Only looks at the names; nothing is unpacked yet (an Apple Health export is huge).
  unzipSync(bytes, { filter: (f) => (RUN_FILE.test(f.name) && !f.name.startsWith("__MACOSX") && names.push(f.name), false) });
  return names.sort((a, b) => b.localeCompare(a, "en", { numeric: true }));
}

export async function unzipOne(bytes, name) {
  const { unzipSync } = await import("./vendor/fflate.js" + version);
  return unzipSync(bytes, { filter: (f) => f.name === name })[name];
}

export async function readRun(bytes) {
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const { gunzipSync } = await import("./vendor/fflate.js" + version);
    bytes = gunzipSync(bytes);
  }
  let run;
  if (String.fromCharCode(...bytes.subarray(8, 12)) === ".FIT") run = readFit(bytes);
  else {
    const start = new TextDecoder().decode(bytes.subarray(0, 4000));
    if (!/<(\w+:)?(gpx|TrainingCenterDatabase)[\s>]/.test(start)) throw new FileProblem("That doesn't look like a FIT, GPX or TCX file.");
    const doc = new DOMParser().parseFromString(new TextDecoder().decode(bytes).trim(), "application/xml");
    if (doc.querySelector("parsererror")) throw new FileProblem("That file looks damaged or cut short.");
    run = doc.documentElement.localName === "gpx" ? readGpx(doc) : readTcx(doc);
  }
  if (run.sport && !/run|walk|hik|generic|other|training/i.test(run.sport)) {
    throw new FileProblem(`That's a ${run.sport.toLowerCase()} activity. Reports only work for runs.`);
  }
  run.records = tidy(run.records);
  if (run.records.length < 10) throw new FileProblem("That file has no usable run data: it needs times plus a route or distances.");
  run.start ??= run.records[0].timestamp;
  return run;
}

const isZip = (b) => b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4;

// Keeps records with a time, in order, and fills in distance from the route if the file has none.
function tidy(records) {
  let list = records.filter((r) => Number.isFinite(r.timestamp));
  if (!list.some((r) => r.distance > 0)) {
    list = list.filter((r) => r.lat != null);
    let total = 0, prev = null;
    for (const r of list) {
      if (prev) total += haversine([prev.lat, prev.lng], [r.lat, r.lng]);
      r.distance = total;
      prev = r;
    }
    if (total < 50) return [];
  }
  let last = null;
  list = list.filter((r) => {
    if (r.distance == null || (last && (r.timestamp <= last.timestamp || r.distance < last.distance))) return false;
    last = r;
    return true;
  });
  // Files count one foot's steps; a few apps count both. Nobody runs at 240 steps a minute.
  const cads = list.map((r) => r.cadence).filter((c) => c > 0).sort((a, b) => a - b);
  if (cads[cads.length >> 1] > 120) for (const r of list) if (r.cadence) r.cadence /= 2;
  return list;
}

// ---------------------------------------------------------------- GPX and TCX

const all = (node, name) => [...node.getElementsByTagNameNS("*", name)];
const text = (node, name) => all(node, name)[0]?.textContent.trim() || null;
const number = (node, name) => {
  const t = text(node, name);
  return t != null && Number.isFinite(Number(t)) ? Number(t) : null;
};

function readGpx(doc) {
  const trk = all(doc, "trk")[0];
  return {
    name: trk ? [...trk.children].find((c) => c.localName === "name")?.textContent.trim() || null : null,
    sport: trk ? [...trk.children].find((c) => c.localName === "type")?.textContent.replace(/^\d+$/, "").trim() || null : null,
    device: null,
    offset: null,
    records: all(doc, "trkpt").map((p) => ({
      timestamp: Date.parse(text(p, "time")),
      lat: Number(p.getAttribute("lat")),
      lng: Number(p.getAttribute("lon")),
      altitude: number(p, "ele"),
      heartRate: number(p, "hr") || null,
      cadence: number(p, "cad"),
    })),
    session: {},
  };
}

function readTcx(doc) {
  const activity = all(doc, "Activity")[0];
  if (!activity) throw new FileProblem("That TCX file has no recorded activity in it.");
  const calories = all(activity, "Lap").reduce((sum, lap) => sum + (number(lap, "Calories") || 0), 0);
  const creator = [...activity.children].find((c) => c.localName === "Creator");
  return {
    name: null,
    sport: activity.getAttribute("Sport"),
    device: creator ? text(creator, "Name") : null,
    offset: null,
    records: all(activity, "Trackpoint").map((p) => {
      const hr = all(p, "HeartRateBpm")[0];
      return {
        timestamp: Date.parse(text(p, "Time")),
        lat: number(p, "LatitudeDegrees"),
        lng: number(p, "LongitudeDegrees"),
        altitude: number(p, "AltitudeMeters"),
        distance: number(p, "DistanceMeters"),
        heartRate: (hr && number(hr, "Value")) || null,
        cadence: number(p, "RunCadence") ?? number(p, "Cadence"),
      };
    }),
    session: { calories: calories || null },
  };
}

// ---------------------------------------------------------------- FIT

// The messages and fields a report needs: { message: { field: [name, scale, offset] } }.
const FIT = {
  0: { kind: "file", 1: ["maker"], 8: ["product"] },
  18: { kind: "session", 2: ["start"], 5: ["sport"], 7: ["elapsed", 1000], 9: ["meters", 100], 11: ["calories"], 16: ["avgHr"], 17: ["maxHr"], 22: ["ascent"] },
  20: { kind: "record", 0: ["lat"], 1: ["lng"], 2: ["altitude", 5, 500], 3: ["heartRate"], 4: ["cadence"], 5: ["distance", 100], 53: ["fractionalCadence", 128], 78: ["enhancedAltitude", 5, 500] },
  34: { kind: "activity", 5: ["local"] },
};
const MAKERS = { 1: "Garmin", 23: "Suunto", 32: "Wahoo", 123: "Polar", 294: "COROS" };
const SPORTS = { 0: "generic", 1: "running", 2: "cycling", 5: "swimming", 10: "training", 11: "walking", 17: "hiking" };
const FIT_EPOCH = 631065600; // FIT times count seconds from Dec 31, 1989

// One value: [size, reader, "no value" marker] by FIT base type.
const TYPES = {
  0: [1, "getUint8", 0xff], 1: [1, "getInt8", 0x7f], 2: [1, "getUint8", 0xff], 3: [2, "getInt16", 0x7fff], 4: [2, "getUint16", 0xffff],
  5: [4, "getInt32", 0x7fffffff], 6: [4, "getUint32", 0xffffffff], 10: [1, "getUint8", 0], 11: [2, "getUint16", 0], 12: [4, "getUint32", 0],
};

function readFit(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const found = { file: [], session: [], record: [], activity: [] };
  const damaged = () => new FileProblem("That FIT file looks damaged or cut short.");
  const headerSize = view.getUint8(0);
  const end = headerSize + view.getUint32(4, true);
  if (end > bytes.length) throw damaged();
  let pos = headerSize, clock = 0;
  const layouts = {}; // what each message number holds, as the file itself describes it

  while (pos < end) {
    const head = view.getUint8(pos++);
    const short = head & 0x80; // a one-byte time, counted from the last full one
    const local = short ? (head >> 5) & 3 : head & 15;
    if (!short && head & 0x40) {
      const little = view.getUint8(pos + 1) === 0;
      const layout = { little, message: view.getUint16(pos + 2, little), fields: [], size: 0 };
      let n = view.getUint8(pos + 4);
      pos += 5;
      for (; n > 0; n--, pos += 3) {
        const size = view.getUint8(pos + 1);
        layout.fields.push([view.getUint8(pos), layout.size, size, view.getUint8(pos + 2) & 31]);
        layout.size += size;
      }
      // Extra fields added by watch apps: skipped, but they take up room.
      if (head & 0x20) for (n = view.getUint8(pos++); n > 0; n--, pos += 3) layout.size += view.getUint8(pos + 1);
      layouts[local] = layout;
      continue;
    }
    const layout = layouts[local];
    if (!layout || pos + layout.size > bytes.length) throw damaged();
    const wanted = FIT[layout.message];
    const out = {};
    if (short) {
      clock += ((head & 31) - (clock & 31) + 32) & 31;
      out.time = clock;
    }
    for (const [id, at, size, base] of layout.fields) {
      const isTime = id === 253;
      if (!isTime && !wanted?.[id]) continue;
      let value;
      if (base === 7) value = new TextDecoder().decode(bytes.subarray(pos + at, pos + at + size)).split("\0")[0] || null;
      else {
        const type = TYPES[base];
        if (!type || size < type[0]) continue;
        value = view[type[1]](pos + at, layout.little);
        if (value === type[2]) continue;
      }
      if (isTime) out.time = clock = value;
      else {
        const [name, scale = 1, offset = 0] = wanted[id];
        out[name] = typeof value === "number" ? value / scale - offset : value;
      }
    }
    pos += layout.size;
    if (wanted) found[wanted.kind].push(out);
  }

  const ms = (t) => (t + FIT_EPOCH) * 1000;
  const degrees = (v) => (v == null ? null : v * (180 / 2 ** 31));
  // A multisport file has a session per sport: take the run.
  const session = found.session.find((s) => s.sport === 1) || found.session[0] || {};
  let records = found.record;
  if (found.session.length > 1 && session.start && session.elapsed) {
    records = records.filter((r) => r.time >= session.start && r.time <= session.start + session.elapsed);
  }
  const activity = found.activity[0];
  const file = found.file[0] || {};
  const maker = MAKERS[file.maker];
  return {
    name: null,
    sport: session.sport == null ? null : SPORTS[session.sport] || "different kind of",
    device: file.product ? (maker && !file.product.toLowerCase().startsWith(maker.toLowerCase()) ? `${maker} ${file.product}` : file.product) : maker || null,
    start: session.start ? ms(session.start) : null,
    // The watch's clock against UTC, so the date is the runner's own.
    offset: activity?.local && activity.time ? Math.round((activity.local - activity.time) / 900) * 900000 : null,
    records: records.map((r) => ({
      timestamp: r.time == null ? NaN : ms(r.time),
      lat: r.lng == null ? null : degrees(r.lat),
      lng: r.lat == null ? null : degrees(r.lng),
      altitude: r.enhancedAltitude ?? r.altitude ?? null,
      distance: r.distance ?? null,
      heartRate: r.heartRate || null,
      cadence: r.cadence ?? null,
      fractionalCadence: r.fractionalCadence ?? 0,
    })),
    session: { calories: session.calories, avgHr: session.avgHr, maxHr: session.maxHr, ascent: session.ascent, elapsed: session.elapsed, meters: session.meters },
  };
}
