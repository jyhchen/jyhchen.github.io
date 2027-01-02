// Shared by the Garmin data loader, the Apple Health importer and the Create report page.
// This file is published (as /scripts/run-math.js), so keep private things out of it.
export const METERS_PER_MILE = 1609.344;

// From samples { distance (m), timestamp, enhancedAltitude/altitude (m), heartRate }:
// per-mile splits and the run page's chart samples. Also used by the Apple Health importer.
export function splitsAndSeries(usable) {
  // Splits: [miles in split, seconds, elevation change in feet, average heart rate, average cadence]
  const splits = [];
  const alt = (r) => r.enhancedAltitude ?? r.altitude ?? null;
  const time = (r) => new Date(r.timestamp).getTime() / 1000;
  // Time-weighted average heart rate between two record indexes.
  const avgHr = (i0, i1) => {
    let sum = 0, secs = 0;
    for (let i = i0 + 1; i <= i1; i++) {
      const hr = usable[i].heartRate;
      if (hr == null) continue;
      const dt = time(usable[i]) - time(usable[i - 1]);
      sum += hr * dt;
      secs += dt;
    }
    return secs > 0 ? Math.round(sum / secs) : null;
  };
  // Running cadence in steps per minute. FIT stores strides per minute (one foot), plus a fraction.
  const spm = (r) => (r.cadence == null || r.cadence === 0 ? null : (r.cadence + (r.fractionalCadence ?? 0)) * 2);
  const avgCad = (i0, i1) => {
    let sum = 0, secs = 0;
    for (let i = i0 + 1; i <= i1; i++) {
      const c = spm(usable[i]);
      if (c == null) continue;
      const dt = time(usable[i]) - time(usable[i - 1]);
      sum += c * dt;
      secs += dt;
    }
    return secs > 0 ? Math.round(sum / secs) : null;
  };
  const elevFt = (r1, r0) => {
    const a1 = alt(r1), a0 = alt(r0);
    return a1 != null && a0 != null ? Math.round((a1 - a0) * 3.28084) : null;
  };
  if (usable.length > 1) {
    let prevIdx = 0;
    let boundary = METERS_PER_MILE;
    usable.forEach((r, i) => {
      if (r.distance >= boundary) {
        const prev = usable[prevIdx];
        splits.push([1, Math.round(time(r) - time(prev)), elevFt(r, prev), avgHr(prevIdx, i), avgCad(prevIdx, i)]);
        prevIdx = i;
        boundary += METERS_PER_MILE;
      }
    });
    const endIdx = usable.length - 1;
    const end = usable[endIdx], prev = usable[prevIdx];
    const rest = (end.distance - prev.distance) / METERS_PER_MILE;
    if (rest >= 0.1) {
      splits.push([Math.round(rest * 100) / 100, Math.round(time(end) - time(prev)), elevFt(end, prev), avgHr(prevIdx, endIdx), avgCad(prevIdx, endIdx)]);
    }
  }

  // Samples for the run page's charts, about one every 5 seconds:
  // [seconds from start, meters, altitude m (1 decimal) or null, heart rate or null, cadence spm or null]
  const series = [];
  if (usable.length > 1) {
    const t0 = time(usable[0]);
    let lastT = -Infinity;
    usable.forEach((r, i) => {
      const t = time(r) - t0;
      if (t - lastT < 5 && i !== usable.length - 1) return;
      const al = alt(r);
      const c = spm(r);
      series.push([Math.round(t), Math.round(r.distance), al == null ? null : Math.round(al * 10) / 10, r.heartRate ?? null, c == null ? null : Math.round(c)]);
      lastT = t;
    });
  }
  return { splits, series };
}

// Drops points closer than `meters` to the last kept point.
export function simplify(pts, meters) {
  if (pts.length < 3) return pts;
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    if (haversine(out.at(-1), pts[i]) >= meters) out.push(pts[i]);
  }
  out.push(pts.at(-1));
  return out;
}

export function haversine([lat1, lng1], [lat2, lng2]) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLng = (lng2 - lng1) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

export function encodePolyline(pts) {
  let out = "", pLat = 0, pLng = 0;
  const enc = (v) => {
    v = v < 0 ? ~(v << 1) : v << 1;
    let s = "";
    while (v >= 0x20) {
      s += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
      v >>= 5;
    }
    return s + String.fromCharCode(v + 63);
  };
  for (const [la, ln] of pts) {
    const lat = Math.round(la * 1e5), lng = Math.round(ln * 1e5);
    out += enc(lat - pLat) + enc(lng - pLng);
    pLat = lat;
    pLng = lng;
  }
  return out;
}

// Pauses and stops don't count. The chart samples are put on a "moving clock" that only
// runs while you're moving (faster than 0.5 m/s between samples), so a paused watch or a
// wait at a light adds no time. Then the charts, the route colors and replay, and the mile
// splits (worked out again from these samples) all use moving time. The original clock is
// kept in seriesClock for personal records, which time the whole effort, stops included.
const MOVING_SPEED = 0.5; // m/s
export function useMovingTime(a) {
  const s = a.series;
  if (!s || s.length < 2) return;
  a.seriesClock = s;
  let t = 0;
  const moving = [s[0].slice()];
  moving[0][0] = 0;
  for (let i = 1; i < s.length; i++) {
    const dt = s[i][0] - s[i - 1][0], dd = s[i][1] - s[i - 1][1];
    if (dt > 0 && dd / dt >= MOVING_SPEED) t += dt;
    const p = s[i].slice();
    p[0] = t;
    moving.push(p);
  }
  a.series = moving;
  const splits = splitsFromSeries(moving, s);
  if (splits.length) a.splits = splits;
}

// Mile splits from chart samples: [miles, moving seconds, elevation change ft, avg HR, avg cadence].
// Heart rate and cadence are averaged over moving time only.
function splitsFromSeries(m, clock) {
  const out = [];
  const d0 = m[0][1];
  // Moving time and altitude at distance d, interpolated between samples.
  const at = (d) => {
    let i = 1;
    while (i < m.length - 1 && m[i][1] < d) i++;
    const a = m[i - 1], b = m[i];
    const f = b[1] > a[1] ? Math.max(0, Math.min(1, (d - a[1]) / (b[1] - a[1]))) : 1;
    const alt = a[2] != null && b[2] != null ? a[2] + f * (b[2] - a[2]) : (b[2] ?? a[2]);
    return { t: a[0] + f * (b[0] - a[0]), alt };
  };
  const avg = (from, to, col) => {
    let sum = 0, secs = 0;
    for (let i = 1; i < m.length; i++) {
      if (m[i][1] <= from || m[i - 1][1] >= to) continue;
      const dt = m[i][0] - m[i - 1][0];
      const v = m[i][col];
      if (!dt || v == null || v === 0) continue;
      sum += v * dt;
      secs += dt;
    }
    return secs > 0 ? Math.round(sum / secs) : null;
  };
  const total = m.at(-1)[1] - d0;
  const ft = (x, y) => (x != null && y != null ? Math.round((y - x) * 3.28084) : null);
  let from = d0;
  for (let mile = 1; d0 + mile * METERS_PER_MILE <= m.at(-1)[1]; mile++) {
    const to = d0 + mile * METERS_PER_MILE;
    const A = at(from), B = at(to);
    out.push([1, Math.round(B.t - A.t), ft(A.alt, B.alt), avg(from, to, 3), avg(from, to, 4)]);
    from = to;
  }
  const rest = (d0 + total - from) / METERS_PER_MILE;
  if (rest >= 0.1) {
    const A = at(from), B = at(d0 + total);
    out.push([Math.round(rest * 100) / 100, Math.round(B.t - A.t), ft(A.alt, B.alt), avg(from, d0 + total, 3), avg(from, d0 + total, 4)]);
  }
  return out;
}

// 90th percentile pace: speed over every 30-second stretch of moving time, and the speed
// you beat only 10% of the time, as min/mi. Leaves out the first and last quarter mile
// (warming up, stopping the watch) and GPS glitches faster than 4:00/mi.
// Needs 5 minutes of samples; runs without samples (Apple Health) get null.
// Returns { pace: min/mi, at: [miles into the run] } where `at` lists every stretch run at
// that same pace (to the second), one spot per spell at that pace.
const SPELL_GAP = 0.25;
const MAX_SPELLS = 5; // only the longest spells get a star and a dotted line
export function fastPace(s) {
  if (!s || s.length < 2 || s.at(-1)[0] < 300) return null;
  const speeds = [];
  const edge = METERS_PER_MILE / 4;
  const lo = s[0][1] + edge, hi = s.at(-1)[1] - edge;
  let j = 0;
  for (let i = 1; i < s.length; i++) {
    while (j < i - 1 && s[i][0] - s[j + 1][0] >= 30) j++;
    const dt = s[i][0] - s[j][0], dd = s[i][1] - s[j][1];
    if (dt < 25 || dt > 60 || dd <= 0 || s[j][1] < lo || s[i][1] > hi) continue;
    const mps = dd / dt;
    if (mps > METERS_PER_MILE / 240) continue;
    speeds.push({ mps, at: ((s[i][1] + s[j][1]) / 2 - s[0][1]) / METERS_PER_MILE });
  }
  if (speeds.length < 20) return null;
  speeds.sort((a, b) => a.mps - b.mps);
  const p = speeds[Math.floor(0.9 * (speeds.length - 1))];
  const secs = (mps) => Math.round(METERS_PER_MILE / mps);
  // Stretches at that pace less than SPELL_GAP miles apart are one spell. The MAX_SPELLS longest
  // (most stretches at that pace) are kept, each marked at its middle.
  const spells = [];
  for (const q of speeds.filter((q) => secs(q.mps) === secs(p.mps)).sort((a, b) => a.at - b.at)) {
    const last = spells.at(-1);
    if (last && q.at - last[1] <= SPELL_GAP) (last[1] = q.at), last[2]++;
    else spells.push([q.at, q.at, 1]);
  }
  const at = spells
    .sort((a, b) => b[2] - a[2] || b[1] - b[0] - (a[1] - a[0]))
    .slice(0, MAX_SPELLS)
    .map(([a, b]) => (a + b) / 2)
    .sort((a, b) => a - b);
  return { pace: Math.round((METERS_PER_MILE / p.mps / 60) * 100) / 100, at };
}

// The route [[lat, lng], ...] with pace, heart rate and more at each point, from the chart samples:
// [lat, lng, sec/mi, bpm, ft, seconds in, miles in, spm]. Colors the map and drives the replay.
export function routeSamples(pts, series) {
  if (!series || series.length < 10) return null;
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + haversine(pts[i - 1], pts[i]));
  const routeTotal = cum.at(-1);
  const seriesTotal = series.at(-1)[1] - series[0][1];
  if (routeTotal < 400 || seriesTotal < 400) return null;
  const scale = seriesTotal / routeTotal;
  // First sample at or past distance d (samples are in distance order).
  const at = (d) => {
    let lo = 0, hi = series.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (series[mid][1] < d) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const d0 = series[0][1];
  return pts.map((p, i) => {
    const d = d0 + cum[i] * scale;
    const a0 = series[at(d - 200)], a1 = series[at(d + 200)];
    const dd = a1[1] - a0[1], dt = a1[0] - a0[0];
    const pace = dd > 50 ? (dt / dd) * METERS_PER_MILE : null;
    const i0 = at(d - 200), i1 = at(d + 200);
    let hrSum = 0, hrN = 0;
    let cadSum = 0, cadN = 0;
    for (let k = i0; k <= i1; k++) {
      if (series[k][3]) (hrSum += series[k][3]), hrN++;
      if (series[k][4]) (cadSum += series[k][4]), cadN++;
    }
    const alt = series[at(d)][2];
    // Elapsed seconds at this point (interpolated between samples), for the route replay.
    const k = at(d);
    let t = series[k][0];
    if (k > 0 && series[k][1] > series[k - 1][1]) {
      const f = (d - series[k - 1][1]) / (series[k][1] - series[k - 1][1]);
      t = series[k - 1][0] + Math.max(0, Math.min(1, f)) * (series[k][0] - series[k - 1][0]);
    }
    return [
      Math.round(p[0] * 1e5) / 1e5,
      Math.round(p[1] * 1e5) / 1e5,
      pace && pace < 30 * 60 ? Math.round(pace) : null,
      hrN ? Math.round(hrSum / hrN) : null,
      alt == null ? null : Math.round(alt * 3.28084),
      Math.round(t - series[0][0]),
      Math.round(((d - d0) / METERS_PER_MILE) * 100) / 100,
      cadN ? Math.round(cadSum / cadN) : null,
    ];
  });
}

// Google encoded polyline format: compact way to store and ship routes.
export function decodePolyline(str) {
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

export function formatDuration(totalSeconds) {
  const s = Math.round(totalSeconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

// Mile splits as the run page's table shows them. `fast` is what fastPace() returned.
export function splitRows(splits, fast) {
  return (splits || []).map(([mi, sec, elev, hr, cad], i, all) => ({
    cadence: cad ?? null,
    // Where this split starts and ends, in miles (for highlighting it on the map).
    from: Math.round(all.slice(0, i).reduce((sum, sp) => sum + sp[0], 0) * 1000) / 1000,
    to: Math.round(all.slice(0, i + 1).reduce((sum, sp) => sum + sp[0], 0) * 1000) / 1000,
    label: mi === 1 ? String(i + 1) : mi.toFixed(2),
    // The split the 90th percentile pace stretch came from, marked (!) on the run page.
    n: i + 1,
    fast: !!fast && fast.at.some((m) => m >= all.slice(0, i).reduce((sum, sp) => sum + sp[0], 0) && (m < all.slice(0, i + 1).reduce((sum, sp) => sum + sp[0], 0) || i === all.length - 1)),
    hr: hr ?? null,
    pace: formatDuration(sec / mi),
    elev: elev == null ? null : (elev > 0 ? "+" : "") + elev,
  }));
}
