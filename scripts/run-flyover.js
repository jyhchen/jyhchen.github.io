// Flyover (BETA) on a run page: a tilted camera chases the run along its route. Picked from
// the map card's View dropdown: "Map flyover" (streets and 3D buildings from OpenFreeMap, no
// key) or "Satellite flyover" (aerial photos from the USGS National Map, free and public
// domain, US only; for runs in Taiwan, the NLSC's aerial photos instead, with OpenFreeMap's
// 3D buildings on top). Both show the ground's hills and
// valleys in 3D (AWS Terrain Tiles, free and public, no key). "Color by" colors it like the course map. It plays in the map's place, with a button on its play bar for full
// screen. The map library (MapLibre GL) and the tiles only load when a flyover is picked.
// On the expanded map page (/running/<id>/map/) its play bar also has an Export button: it
// makes the whole flyover into an MP4 video, one frame at a time (with a progress bar), with
// the readout and map credits drawn in. Click it again, or Cancel, to stop without saving.
// The last finished video stays in the page's memory until it's reloaded or closed, so
// clicking Export again with the same settings saves it again right away.
// The Runner dropdown (shown while a flyover is open) swaps the red dot for Tung Tung Tung
// Sahur: a wooden log with a bat (drawn in scripts/flyover-runners.js), jogging along the route, quicker
// on faster stretches, leaving footprints that fade away behind him. Or Corn (he/him), a small light
// brown toy poodle (also in flyover-runners.js), trotting along with a short wagging pom-pom tail, two little
// teeth and paw prints. It's drawn on the map itself, so it's in exported videos too. Both
// are drawn turned all the way round, so they face along the trail on short bends the camera
// doesn't follow. The Camera dropdown puts the camera behind the runner (the usual) or in
// front of him, flying backwards so you see his face.
// It uses the same privacy-trimmed route as the map: where a privacy zone splits the route,
// the camera cuts straight to the next piece instead of flying over it.
(function runFlyover() {
  const viewSel = document.querySelector(".mapViewSelect");
  const mapEl = document.getElementById("runMap");
  if (!viewSel || !mapEl || !mapEl.dataset.colorRoute) return;
  // Route points: [lat, lng, sec/mi, bpm, ft, elapsed sec, miles in, spm]
  const segs = JSON.parse(mapEl.dataset.colorRoute).filter((s) => s.length > 1 && s[0][5] != null);
  if (!segs.length) return void viewSel.closest("label").remove();

  const LIB = "https://unpkg.com/maplibre-gl@5.24.1/dist/";
  const JS_HASH = "sha384-nXMl9YiLoSG5KBPTFgvxVuIqQQcqIvo0bFrvoEaGJC6r7IibIzF1S36Zbf/sKBtL";
  const CSS_HASH = "sha384-uTttxo/aOKbdE5RlD/SPzSDoDmNvGlUYPjONi2MN/b7c9HPSvW07OIuyP7uL6jxK";
  // Aerial photos for the Satellite flyover: USGS (US only; its tiles stop at zoom 16, closer
  // than that they're stretched), or for runs in Taiwan, the NLSC's photos (Taiwan's national
  // mapping agency, free to use with credit, sharp to zoom 18). TAIWAN: the box around Taiwan,
  // Penghu, Kinmen and Matsu that their photos cover.
  const TAIWAN = { west: 117.8, east: 122.5, south: 21.4, north: 26.5 };
  const inTaiwan = segs.every((s) => s.every(([lat, lng]) => lng >= TAIWAN.west && lng <= TAIWAN.east && lat >= TAIWAN.south && lat <= TAIWAN.north));
  const PHOTOS = inTaiwan
    ? { tiles: ["https://wmts.nlsc.gov.tw/wmts/PHOTO2/default/GoogleMapsCompatible/{z}/{y}/{x}"], maxzoom: 18,
        credit: 'Aerial photos: <a href="https://maps.nlsc.gov.tw/" target="_blank">內政部國土測繪中心 (NLSC)</a>' }
    : { tiles: ["https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}"], maxzoom: 16,
        credit: 'Imagery: <a href="https://www.usgs.gov/programs/national-geospatial-program/national-map" target="_blank">USGS The National Map</a>' };
  // The two looks: OpenFreeMap streets with 3D buildings, or the aerial photos above with the
  // same 3D buildings, see-through.
  const STYLES = {
    map: "https://tiles.openfreemap.org/styles/liberty",
    satellite: {
      version: 8,
      sources: {
        openmaptiles: { type: "vector", url: "https://tiles.openfreemap.org/planet" },
        photos: { type: "raster", tiles: PHOTOS.tiles, tileSize: 256, maxzoom: PHOTOS.maxzoom },
      },
      layers: [
        { id: "background", type: "background", paint: { "background-color": "#cfd6c4" } },
        { id: "photos", type: "raster", source: "photos" },
        {
          id: "buildings",
          type: "fill-extrusion",
          source: "openmaptiles",
          "source-layer": "building",
          minzoom: 14,
          paint: {
            "fill-extrusion-color": "#e8e2d6",
            "fill-extrusion-height": ["coalesce", ["get", "render_height"], 6],
            "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
            "fill-extrusion-opacity": 0.7,
          },
        },
      ],
    },
  };
  // Extra credit for the satellite photos, behind the small (i) button in the map's top corner
  // (the OpenFreeMap tiles bring their own).
  const TERRAIN_CREDIT = 'Elevation: <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank">AWS Terrain Tiles</a>';
  const CREDITS = {
    map: TERRAIN_CREDIT,
    satellite: PHOTOS.credit + " · " + TERRAIN_CREDIT,
  };
  // Hills and valleys: bare-ground heights (no bridges or overpasses), raised a bit so gentle
  // slopes show. 1 is true to life.
  const TERRAIN = {
    type: "raster-dem",
    tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
    encoding: "terrarium",
    tileSize: 256,
    maxzoom: 15,
  };
  const TERRAIN_HEIGHT = 1.5;
  const ZOOM = 16.3, PITCH = 62; // camera height and tilt
  const LOOK_AHEAD = 0.08; // miles ahead the camera faces
  const FACE_AHEAD = 0.015; // miles ahead the runner faces
  // Whole flight: about 5 seconds a mile, between 25 seconds and 2 minutes.
  const totalMiles = segs.at(-1).at(-1)[6] || 1;
  const DURATION = Math.min(120000, Math.max(25000, totalMiles * 5000));
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const ICONS = {
    play: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3.2v9.6L12.6 8z" fill="currentColor"/></svg>',
    pause: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 3h2.4v10H4.5zM9.1 3h2.4v10H9.1z" fill="currentColor"/></svg>',
    replay: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8a4.5 4.5 0 1 0 1.4-3.3M4.2 2.2v2.9h2.9" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    full: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    export: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5v7.5M4.8 7 8 10.2 11.2 7M3 13.5h10" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    stop: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="4" y="4" width="8" height="8" rx="1.2" fill="currentColor"/></svg>',
    exitFull: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 2.5V6H2.5M13.5 6H10V2.5M10 13.5V10h3.5M2.5 10H6v3.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  };

  // Export (expanded map page only, and only where the browser has its own video encoder).
  const canExport = !!(document.querySelector(".runMapPage") && window.VideoEncoder && window.VideoFrame);

  // Load MapLibre once, only when needed.
  let loading = null;
  const loadLib = () =>
    (loading ||= new Promise((resolve, reject) => {
      const css = document.createElement("link");
      Object.assign(css, { rel: "stylesheet", href: LIB + "maplibre-gl.css", integrity: CSS_HASH, crossOrigin: "anonymous" });
      document.head.appendChild(css);
      const js = document.createElement("script");
      Object.assign(js, { src: LIB + "maplibre-gl.js", integrity: JS_HASH, crossOrigin: "anonymous" });
      js.onload = () => resolve(window.maplibregl);
      js.onerror = () => {
        loading = null;
        reject(new Error("couldn't load the 3D map"));
      };
      document.head.appendChild(js);
    }));

  // Timeline: the pieces back to back, with no time spent in the gaps between them.
  const pieces = [];
  let clock = 0;
  for (const seg of segs) {
    const t0 = seg[0][5], t1 = seg.at(-1)[5];
    pieces.push({ seg, t0, t1, from: clock });
    clock += Math.max(1, t1 - t0);
  }
  const runSecs = clock;
  // Jogging clock for Tung Tung Tung Sahur: run seconds, sped up on stretches faster than
  // this run's average pace and slowed on slower ones. stride[i] is the clock at point i.
  const avgPace = runSecs / totalMiles;
  const strideRate = (pt) => (pt[2] ? Math.min(1.6, Math.max(0.6, avgPace / pt[2])) : 1);
  for (const pc of pieces) {
    const s = pc.seg;
    pc.stride = [0];
    for (let i = 1; i < s.length; i++) pc.stride[i] = pc.stride[i - 1] + (s[i][5] - s[i - 1][5]) * strideRate(s[i - 1]);
  }
  // Where the runner is at play time p (seconds of running, gaps skipped).
  const locate = (p) => {
    let k = pieces.findIndex((pc, i) => i === pieces.length - 1 || p < pieces[i + 1].from);
    const pc = pieces[k];
    const t = Math.min(pc.t1, pc.t0 + (p - pc.from));
    const s = pc.seg;
    let lo = 0, hi = s.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (s[mid][5] <= t) lo = mid;
      else hi = mid - 1;
    }
    const a = s[lo], b = s[Math.min(lo + 1, s.length - 1)];
    const f = b[5] > a[5] ? (t - a[5]) / (b[5] - a[5]) : 0;
    const mix = (i) => (a[i] == null || b[i] == null ? a[i] ?? b[i] : a[i] + (b[i] - a[i]) * f);
    const stride = pc.stride[lo] + (t - a[5]) * strideRate(a);
    return { k, i: lo, lng: mix(1), lat: mix(0), miles: mix(6), t, pace: a[2], hr: a[3], stride };
  };
  // A point LOOK_AHEAD miles further along the same piece, for the camera to face.
  const ahead = (at, dist = LOOK_AHEAD) => {
    const s = pieces[at.k].seg;
    const want = at.miles + dist;
    for (let i = at.i + 1; i < s.length; i++) if (s[i][6] >= want) return s[i];
    return s.at(-1);
  };
  const bearingTo = (a, b) => {
    const rad = Math.PI / 180;
    const y = Math.sin((b.lng - a.lng) * rad) * Math.cos(b.lat * rad);
    const x = Math.cos(a.lat * rad) * Math.sin(b.lat * rad) - Math.sin(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos((b.lng - a.lng) * rad);
    return (Math.atan2(y, x) / rad + 360) % 360;
  };
  const fmtTime = (sec) => {
    sec = Math.max(0, Math.round(sec));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
  };
  const fmtPace = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")} /mi`;

  let box = null, map = null, playing = false, p = 0, last = 0, raf = 0, heading = null, facing = null, shownPiece = -1;
  // The route as short pieces (point to point), each with the color the course map's
  // "Color by" gives it (none picked: plain orange). firstOf[k] is where piece k starts.
  const ORANGE = "#e04f0a";
  let parts = [], firstOf = [];
  const colorParts = () => {
    const colorOf = mapEl._trailColor; // set by running.js; null when Color by is None
    parts = [];
    firstOf = [];
    pieces.forEach((pc, k) => {
      firstOf[k] = parts.length;
      let prev = ORANGE;
      for (let i = 1; i < pc.seg.length; i++) {
        const a = pc.seg[i - 1], b = pc.seg[i];
        const color = (colorOf && (colorOf(b) || colorOf(a))) || (colorOf ? prev : ORANGE);
        prev = color;
        parts.push({ type: "Feature", id: parts.length, properties: { color }, geometry: { type: "LineString", coordinates: [[a[1], a[0]], [b[1], b[0]]] } });
      }
    });
  };
  colorParts();
  const routeData = () => ({ type: "FeatureCollection", features: parts });
  // The trail (everything run so far) is the route's own pieces, switched on one by one with
  // a "run" mark (fast, no redrawing the route), plus a short tail from the last point to
  // the dot. Sending the whole trail to the map every frame made the runner lag and jitter.
  let trailShown = 0;
  const showTrail = (at) => {
    const n = firstOf[at.k] + at.i;
    if (n < trailShown) {
      map.removeFeatureState({ source: "route" });
      trailShown = 0;
    }
    for (; trailShown < n; trailShown++) map.setFeatureState({ source: "route", id: trailShown }, { run: true });
  };
  const tailFor = (at) => {
    const s = pieces[at.k].seg, q = s[at.i];
    const color = parts[firstOf[at.k] + Math.min(at.i, s.length - 2)]?.properties.color || ORANGE;
    return { type: "Feature", properties: { color }, geometry: { type: "LineString", coordinates: [[q[1], q[0]], [at.lng, at.lat]] } };
  };

  // Sahur and Corn (how they look, turn and leave prints) are drawn in
  // scripts/flyover-runners.js, which the page loads first.
  const { SAHUR_FRAMES, JOG, turnIndex, sahurFrames, cornFrames, drawPrint, drawPaw, PRINT_STEP, PRINT_FADE, PRINT_SIDE, PAW_SIDE } = window.FlyoverRunners;
  // The runner's spot on the map, with the pose for this moment.
  const strideCycles = (JOG * DURATION) / 1000 / runSecs;
  // `turned`: which way the trail goes here compared with where the camera faces (degrees).
  const runnerData = (at, turned = 0) => ({
    type: "Feature",
    properties: {
      pose: `sahur-${turnIndex(turned)}-${Math.floor(((at.stride * strideCycles) % 1) * SAHUR_FRAMES)}`,
      corn: `corn-${turnIndex(turned)}-${Math.floor(((at.stride * strideCycles * 2) % 1) * SAHUR_FRAMES)}`,
    },
    geometry: { type: "Point", coordinates: [at.lng, at.lat] },
  });
  // Prints: one every PRINT_STEP miles, left and right in turn, lying flat on the ground and
  // fading out over the PRINT_FADE miles behind the runner. They sit at fixed spots on the
  // route, so they stay put as he runs on.
  const printsData = (at) => {
    const s = pieces[at.k].seg, features = [];
    const first = Math.max(Math.ceil((at.miles - PRINT_FADE) / PRINT_STEP), Math.ceil(s[0][6] / PRINT_STEP));
    let j = 0;
    for (let n = first; n * PRINT_STEP <= at.miles; n++) {
      const m = n * PRINT_STEP;
      while (j < s.length - 2 && s[j + 1][6] < m) j++;
      const a = s[j], b = s[j + 1] || a;
      const f = b[6] > a[6] ? (m - a[6]) / (b[6] - a[6]) : 0;
      const lat = a[0] + (b[0] - a[0]) * f, lng = a[1] + (b[1] - a[1]) * f;
      const dir = bearingTo({ lat: a[0], lng: a[1] }, { lat: b[0], lng: b[1] });
      // Step to the left or right of the route line.
      const side = ((dir + (n % 2 ? 90 : -90)) * Math.PI) / 180, metersPerDeg = 111320;
      const off = runnerSel?.value === "corn" ? PAW_SIDE : PRINT_SIDE;
      features.push({
        type: "Feature",
        properties: { dir, o: 0.75 * (1 - (at.miles - m) / PRINT_FADE) },
        geometry: {
          type: "Point",
          coordinates: [lng + (Math.sin(side) * off) / (metersPerDeg * Math.cos((lat * Math.PI) / 180)), lat + (Math.cos(side) * off) / metersPerDeg],
        },
      });
    }
    return { type: "FeatureCollection", features };
  };
  const runnerSel = document.querySelector(".mapRunnerSelect");
  const runnerPicker = runnerSel?.closest("label");
  // Camera: behind the runner (the usual) or in front of him, flying backwards.
  const cameraSel = document.querySelector(".mapCameraSelect");
  const cameraPicker = cameraSel?.closest("label");
  const cameraFront = () => cameraSel?.value === "front";
  cameraSel?.addEventListener("change", () => map && !playing && !exporting && render(true));
  const showRunner = () => {
    if (!map?.getLayer("sahur")) return;
    const who = runnerSel?.value;
    const sahur = who === "sahur", corn = who === "corn";
    // Draw a runner's poses the first time he's picked.
    if (sahur && !map.hasImage("sahur-0-0")) sahurFrames().forEach((row, t) => row.forEach((img, i) => map.addImage(`sahur-${t}-${i}`, img, { pixelRatio: 2 })));
    if (corn && !map.hasImage("corn-0-0")) cornFrames().forEach((row, t) => row.forEach((img, i) => map.addImage(`corn-${t}-${i}`, img, { pixelRatio: 2 })));
    map.setLayoutProperty("runner", "visibility", sahur || corn ? "none" : "visible");
    map.setLayoutProperty("sahur", "visibility", sahur ? "visible" : "none");
    map.setLayoutProperty("corn", "visibility", corn ? "visible" : "none");
    map.setLayoutProperty("prints", "visibility", sahur || corn ? "visible" : "none");
    map.setLayoutProperty("prints", "icon-image", corn ? "paw" : "print");
    map.setLayoutProperty("prints", "icon-size", corn ? 1.2 : 1.6);
    if (!playing && !exporting) render(false); // move the prints over right away
  };
  runnerSel?.addEventListener("change", showRunner);

  // dt: milliseconds since the last frame. The camera swings 6% of the way to the new heading
  // every 60th of a second, worked out from the time so it turns the same at any frame rate.
  function render(jump, dt = 1000 / 60) {
    const turn = 1 - Math.pow(1 - 0.06, Math.min(dt, 100) / (1000 / 60));
    const at = locate(p);
    const target = bearingTo(at, (([lat, lng]) => ({ lat, lng }))(ahead(at)));
    // Turn smoothly, the short way round; snap when the flight starts or cuts to a new piece.
    const fresh = heading == null || jump || at.k !== shownPiece;
    if (fresh) heading = target;
    else heading = (heading + ((((target - heading) % 360) + 540) % 360 - 180) * turn + 360) % 360;
    // Which way the runner faces: the trail just ahead (FACE_AHEAD), smoothed a little less
    // than the camera so he turns on short bends the camera doesn't follow.
    const next = ahead(at, FACE_AHEAD);
    const travel = next[0] === at.lat && next[1] === at.lng ? facing ?? target : bearingTo(at, { lat: next[0], lng: next[1] });
    if (fresh || facing == null) facing = travel;
    else facing = (facing + ((((travel - facing) % 360) + 540) % 360 - 180) * Math.min(1, turn * 3) + 360) % 360;
    shownPiece = at.k;
    // In front: the camera flies backwards ahead of the runner, looking back at him.
    const bearing = cameraFront() ? (heading + 180) % 360 : heading;
    map.jumpTo({ center: [at.lng, at.lat], bearing, pitch: PITCH, zoom: ZOOM });
    showTrail(at);
    map.getSource("tail").setData(tailFor(at));
    map.getSource("runner").setData(runnerData(at, facing - bearing));
    map.getSource("prints").setData(printsData(at));
    box.querySelector(".replayBar span").style.width = `${(p / runSecs) * 100}%`;
    // Two halves (where and when · how fast and how hard); on phones each gets its own line.
    const [where, how] = box.querySelectorAll(".replayText span");
    where.textContent = `${(at.miles ?? 0).toFixed(2)} mi · ${fmtTime(at.t - segs[0][0][5])}`;
    how.textContent = [at.pace ? fmtPace(at.pace) : null, at.hr ? `${at.hr} bpm` : null].filter(Boolean).join(" · ");
    how.hidden = !how.textContent;
  }

  const setPlayIcon = () => {
    const playBtn = box.querySelector(".replayBtn");
    const done = p >= runSecs;
    playBtn.innerHTML = playing ? ICONS.pause : done ? ICONS.replay : ICONS.play;
    playBtn.setAttribute("aria-label", playing ? "Pause" : done ? "Fly again" : "Play");
  };
  const frame = (now) => {
    if (!playing) return;
    const dt = now - last;
    p = Math.min(runSecs, p + (dt / DURATION) * runSecs);
    last = now;
    render(false, dt);
    if (p >= runSecs) {
      playing = false;
      setPlayIcon();
      return;
    }
    raf = requestAnimationFrame(frame);
  };
  const play = () => {
    if (p >= runSecs) (p = 0), render(true);
    playing = true;
    last = performance.now();
    setPlayIcon();
    raf = requestAnimationFrame(frame);
  };
  const pause = () => {
    playing = false;
    cancelAnimationFrame(raf);
    setPlayIcon();
  };

  // Full screen: the browser's own where it has it; otherwise (iPhone) the box fills the window.
  const isFull = () => document.fullscreenElement === box || box?.classList.contains("flyoverFull");
  const setFullIcon = () => {
    const b = box?.querySelector(".flyoverFullBtn");
    if (!b) return;
    b.innerHTML = isFull() ? ICONS.exitFull : ICONS.full;
    b.setAttribute("aria-label", isFull() ? "Exit full screen" : "Full screen");
  };
  const toggleFull = () => {
    if (document.fullscreenElement === box) return void document.exitFullscreen();
    if (box.classList.contains("flyoverFull")) {
      box.classList.remove("flyoverFull");
      document.documentElement.classList.remove("flyoverFullOpen");
      return setFullIcon();
    }
    const fillWindow = () => {
      box.classList.add("flyoverFull");
      document.documentElement.classList.add("flyoverFullOpen");
      setFullIcon();
    };
    // If the browser says no (or has no full screen, like iPhone), fill the window instead.
    if (box.requestFullscreen) return void box.requestFullscreen().catch(fillWindow);
    fillWindow();
  };
  document.addEventListener("fullscreenchange", setFullIcon);

  // Export: step through the flyover one video frame at a time, waiting for each one to finish
  // drawing (tiles and all), so the video comes out smooth however slow the computer or the
  // network. Each frame is copied onto a canvas of our own with the readout and credits added,
  // then the browser's own video encoder (WebCodecs) compresses it and mp4-muxer (loaded only
  // when Export is clicked) packs it into an MP4 file. It pauses while the tab is hidden.
  const MUXER = "https://unpkg.com/mp4-muxer@5.2.2/build/mp4-muxer.js";
  const MUXER_HASH = "sha384-wr0AQH9RBAKio/g7bHM5245MBCU5B/b0Y9u42cTxRYQQJXKEijZvWEJKL9JG26hs";
  const FPS = 30;
  const MAX_W = 1920, MAX_H = 1080; // biggest video size (1080p)
  const BITRATE = 12000000; // sharp enough for fine streets and text
  let loadingMuxer = null;
  const loadMuxer = () =>
    (loadingMuxer ||= new Promise((resolve, reject) => {
      const js = document.createElement("script");
      Object.assign(js, { src: MUXER, integrity: MUXER_HASH, crossOrigin: "anonymous" });
      js.onload = () => resolve(window.Mp4Muxer);
      js.onerror = () => {
        loadingMuxer = null;
        reject(new Error("Couldn't load the video maker. Try again later."));
      };
      document.head.appendChild(js);
    }));
  let exporting = null, recCanvas = null, recCtx = null;
  // The last finished video, and the settings it was made with (only one kept: they're big).
  let lastVideo = null;
  const videoSize = () => {
    const src = map.getCanvas();
    const scale = Math.min(1, MAX_W / src.width, MAX_H / src.height);
    return [Math.round(src.width * scale) & ~1, Math.round(src.height * scale) & ~1];
  };
  const videoKey = () =>
    [openLook, document.querySelector(".mapRunnerSelect")?.value, cameraSel?.value, document.querySelector(".routeColorSelect")?.value, videoSize().join("x")].join("|");
  const drawRecFrame = () => {
    if (!map) return;
    const W = recCanvas.width, H = recCanvas.height, u = H / 400; // u: text size unit
    recCtx.drawImage(map.getCanvas(), 0, 0, W, H);
    const [where, how] = [...box.querySelectorAll(".replayText span")].map((s) => (s.hidden ? "" : s.textContent));
    const lines = [where, how].filter(Boolean);
    recCtx.font = `600 ${Math.round(14 * u)}px "Exo 2", sans-serif`;
    const lh = 19 * u, pad = 10 * u;
    const w = Math.max(...lines.map((l) => recCtx.measureText(l).width)) + pad * 2;
    recCtx.fillStyle = "rgba(255, 255, 255, 0.88)";
    recCtx.beginPath();
    recCtx.roundRect(12 * u, H - 12 * u - lines.length * lh - pad * 2 + 4 * u, w, lines.length * lh + pad * 2 - 4 * u, 8 * u);
    recCtx.fill();
    recCtx.fillStyle = "black";
    recCtx.textBaseline = "top";
    lines.forEach((l, i) => recCtx.fillText(l, 12 * u + pad, H - 12 * u - lines.length * lh - pad + 2 * u + i * lh));
    // Where it came from, small, top left.
    const SITE_TAG = "Generated on jyhchen.github.io";
    recCtx.font = `600 ${Math.round(11 * u)}px "Exo 2", sans-serif`;
    const tw = recCtx.measureText(SITE_TAG).width;
    recCtx.fillStyle = "rgba(255, 255, 255, 0.85)";
    recCtx.beginPath();
    recCtx.roundRect(12 * u, 12 * u, tw + 16 * u, 22 * u, 11 * u);
    recCtx.fill();
    recCtx.fillStyle = "#8a3412";
    recCtx.fillText(SITE_TAG, 20 * u, 17 * u);
    // Map credits, small, bottom right.
    const credit = box.querySelector(".maplibregl-ctrl-attrib-inner")?.textContent.replace(/\s+/g, " ").trim();
    if (credit) {
      recCtx.font = `${Math.round(9 * u)}px sans-serif`;
      const cw = recCtx.measureText(credit).width;
      recCtx.fillStyle = "rgba(255, 255, 255, 0.75)";
      recCtx.fillRect(W - cw - 12 * u, H - 15 * u, cw + 12 * u, 15 * u);
      recCtx.fillStyle = "#333";
      recCtx.fillText(credit, W - cw - 6 * u, H - 12 * u);
    }
  };
  // Keep redrawing the current spot until every tile and the route are in, then copy that
  // picture onto the video canvas right away, while it's still there. (MapLibre's own "idle"
  // never comes with 3D ground on, so this checks after each draw.) If some tiles never come,
  // use what's drawn after 10 seconds.
  const waitForFrame = () =>
    new Promise((resolve) => {
      const start = performance.now();
      const check = () => {
        const ready = map.areTilesLoaded() && ["tail", "runner", "prints"].every((id) => map.isSourceLoaded(id));
        if (!ready && performance.now() - start < 10000) return void map.triggerRepaint();
        map.off("render", check);
        drawRecFrame();
        resolve();
      };
      map.on("render", check);
      map.triggerRepaint();
    });
  // The Export button turns red with a stop icon, and a progress panel shows over the map.
  const setExportUI = (share, note) => {
    if (!box) return;
    const on = share != null;
    box.classList.toggle("exporting", on);
    const b = box.querySelector(".flyoverExportBtn");
    if (b) {
      b.innerHTML = on ? ICONS.stop : ICONS.export;
      b.classList.toggle("recording", on);
      b.setAttribute("aria-label", on ? "Cancel the video" : "Export: save the flyover as a video");
      b.title = on ? "Making the video… click to cancel" : "Save the flyover as a video";
    }
    const panel = box.querySelector(".flyoverExport");
    if (!panel) return;
    panel.hidden = !on && !note;
    panel.querySelector(".flyoverExportCancel").hidden = !on;
    panel.querySelector(".flyoverExportBar").hidden = !on;
    const pct = Math.floor((share || 0) * 100);
    panel.querySelector(".flyoverExportText").textContent = note || "Making the video…";
    panel.querySelector(".flyoverExportPct").textContent = on ? `${pct}%` : "";
    panel.querySelector(".flyoverExportBar span").style.width = `${pct}%`;
    panel.querySelector(".flyoverExportBar").setAttribute("aria-valuenow", pct);
  };
  const saveVideo = (blob) => {
    const name = document.title.replace(/·\s*map$/, "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${name || "run"}-${openLook}-flyover.mp4`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  };
  const savedNote = (note) => {
    setExportUI(null, note);
    setTimeout(() => !exporting && setExportUI(null), 6000);
  };
  async function startExport() {
    if (!map || exporting) return;
    if (lastVideo && lastVideo.key === videoKey()) {
      saveVideo(lastVideo.blob);
      return savedNote("Saved again.");
    }
    const job = (exporting = { cancelled: false, encoder: null });
    pause();
    // Hold the map at its size right now, so turning the phone mid-export doesn't stretch
    // the video. It stays centered in the box, which clips whatever no longer fits.
    const mapDiv = map.getContainer();
    const { width: pinW, height: pinH } = mapDiv.getBoundingClientRect();
    Object.assign(mapDiv.style, { width: `${pinW}px`, height: `${pinH}px`, inset: "50% auto auto 50%", transform: "translate(-50%, -50%)" });
    setExportUI(0);
    try {
      const lib = await loadMuxer();
      if (job.cancelled || !map) return;
      // Video size: the map's own size, shrunk to fit 1080p, in even numbers.
      const key = videoKey();
      const [W, H] = videoSize();
      let config = null;
      for (const codec of ["avc1.640028", "avc1.4d0028", "avc1.42e028"]) {
        const c = { codec, width: W, height: H, bitrate: BITRATE, framerate: FPS, latencyMode: "quality", avc: { format: "avc" } };
        const ok = await VideoEncoder.isConfigSupported(c).catch(() => null);
        if (ok?.supported) {
          config = c;
          break;
        }
      }
      if (!config) throw new Error("This browser can't make MP4 video.");
      if (job.cancelled || !map) return;
      recCanvas = document.createElement("canvas");
      recCanvas.width = W;
      recCanvas.height = H;
      recCtx = recCanvas.getContext("2d");
      const target = new lib.ArrayBufferTarget();
      const muxer = new lib.Muxer({ target, video: { codec: "avc", width: W, height: H, frameRate: FPS }, fastStart: "in-memory" });
      let failed = null;
      const encoder = (job.encoder = new VideoEncoder({
        output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
        error: (e) => (failed = e),
      }));
      encoder.configure(config);
      // Same length as the flyover on screen, plus half a second on the last frame.
      const frames = Math.round((DURATION / 1000) * FPS);
      const total = frames + FPS / 2;
      for (let i = 0; i <= total; i++) {
        if (job.cancelled || !map) return;
        if (failed) throw failed;
        if (i <= frames) {
          p = (i / frames) * runSecs;
          render(i === 0, 1000 / FPS);
          await waitForFrame();
          if (job.cancelled || !map) return;
        }
        const vf = new VideoFrame(recCanvas, { timestamp: Math.round((i * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
        encoder.encode(vf, { keyFrame: i % (FPS * 2) === 0 });
        vf.close();
        setExportUI(i / total);
        while (encoder.encodeQueueSize > 4) await new Promise((r) => setTimeout(r, 10));
      }
      await encoder.flush();
      if (failed) throw failed;
      muxer.finalize();
      if (job.cancelled) return;
      const blob = new Blob([target.buffer], { type: "video/mp4" });
      lastVideo = { key, blob };
      saveVideo(blob);
      exporting = null;
      setPlayIcon();
      savedNote("Video saved. Export again to re-save.");
    } catch (err) {
      if (job.cancelled) return;
      console.error(err);
      exporting = null;
      setExportUI(null, err.message?.startsWith("This browser") || err.message?.startsWith("Couldn't") ? err.message : "Couldn't make the video.");
      setTimeout(() => !exporting && setExportUI(null), 5000);
    } finally {
      if (job.encoder && job.encoder.state !== "closed") job.encoder.close();
      // Let the map fit its box again.
      Object.assign(mapDiv.style, { width: "", height: "", inset: "", transform: "" });
      map?.resize();
      if (exporting === job) {
        exporting = null;
        if (box) {
          setExportUI(null);
          setPlayIcon();
        }
      }
    }
  }
  function cancelExport() {
    if (!exporting) return;
    exporting.cancelled = true;
    exporting = null;
    setExportUI(null);
  }

  // Back to the course map: stop, and free the 3D map.
  function close() {
    cancelExport();
    pause();
    if (document.fullscreenElement === box) document.exitFullscreen();
    document.documentElement.classList.remove("flyoverFullOpen");
    map?.remove();
    map = null;
    box?.remove();
    box = null;
    document.removeEventListener("keydown", onKey);
  }
  function onKey(e) {
    if (e.key === "Escape" && box?.classList.contains("flyoverFull")) toggleFull();
  }

  let openLook = null;
  async function open(look) {
    if (box) return;
    openLook = look;
    box = document.createElement("div");
    box.className = "flyover";
    box.style.height = (courseHeight || 300) + "px";
    box.setAttribute("role", "region");
    box.setAttribute("aria-label", "Flyover of the run");
    box.innerHTML = `<div class="flyoverMap"></div>
      <p class="flyoverStatus">Loading the 3D map…</p>
      <div class="replayControl flyoverControl" hidden>
        <button type="button" class="replayBtn" aria-label="Play">${ICONS.play}</button>
        <span class="replayInfo"><span class="replayBar"><span></span></span><span class="replayText"><span></span> <span></span></span></span>
        ${canExport ? `<button type="button" class="replayBtn flyoverExportBtn" aria-label="Export: save the flyover as a video" title="Save the flyover as a video">${ICONS.export}</button>` : ""}
        <button type="button" class="replayBtn flyoverFullBtn" aria-label="Full screen">${ICONS.full}</button>
      </div>
      ${canExport ? `<div class="flyoverExport" hidden>
        <span class="flyoverExportText"></span> <span class="flyoverExportPct"></span>
        <span class="flyoverExportBar" role="progressbar" aria-label="Video progress" aria-valuemin="0" aria-valuemax="100"><span></span></span>
        <button type="button" class="flyoverExportCancel">Cancel</button>
      </div>` : ""}`;
    mapEl.after(box);
    document.addEventListener("keydown", onKey);
    const status = box.querySelector(".flyoverStatus");
    let lib;
    try {
      lib = await loadLib();
    } catch (err) {
      status.textContent = "Couldn't load the 3D map. Try again later.";
      return;
    }
    if (!box) return; // switched back while loading
    const start = locate(0);
    map = new lib.Map({
      container: box.querySelector(".flyoverMap"),
      style: STYLES[look],
      center: [start.lng, start.lat],
      zoom: ZOOM,
      pitch: PITCH,
      bearing: bearingTo(start, (([lat, lng]) => ({ lat, lng }))(ahead(start))),
      interactive: false,
      attributionControl: false,
      maxPitch: 75,
      fadeDuration: 0, // labels and the jogger show at once instead of fading in (no flicker)
    });
    map.addControl(new lib.AttributionControl({ compact: true, customAttribution: CREDITS[look] }), "top-right");
    map.on("error", () => (status.textContent = "Some of the map didn't load."));
    map.on("load", () => {
      if (!map) return;
      status.hidden = true;
      // Credits start folded up to the (i) button; tap it to read them.
      box.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
      map.addSource("terrain", TERRAIN);
      map.setTerrain({ source: "terrain", exaggeration: TERRAIN_HEIGHT });
      map.addSource("route", { type: "geojson", data: routeData() });
      map.addSource("tail", { type: "geojson", data: tailFor(start) });
      map.addSource("runner", { type: "geojson", data: runnerData(start) });
      trailShown = 0; // a new map has no trail marks yet
      map.addLayer({ id: "route", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ["get", "color"], "line-width": 4, "line-opacity": 0.35 } });
      map.addLayer({
        id: "trail",
        type: "line",
        source: "route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": ["get", "color"], "line-width": 6, "line-opacity": ["case", ["boolean", ["feature-state", "run"], false], 1, 0] },
      });
      map.addLayer({ id: "tail", type: "line", source: "tail", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ["get", "color"], "line-width": 6 } });
      map.addLayer({ id: "runner", type: "circle", source: "runner", paint: { "circle-radius": 8, "circle-color": "#c62828", "circle-stroke-color": "#ffffff", "circle-stroke-width": 3 } });
      map.addImage("print", drawPrint(), { pixelRatio: 2 });
      map.addImage("paw", drawPaw(), { pixelRatio: 2 });
      map.addSource("prints", { type: "geojson", data: printsData(start) });
      map.addLayer(
        {
          id: "prints",
          type: "symbol",
          source: "prints",
          layout: {
            "icon-image": "print",
            "icon-size": 1.6,
            "icon-rotate": ["get", "dir"],
            "icon-rotation-alignment": "map",
            "icon-pitch-alignment": "map",
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
            visibility: "none",
          },
          paint: { "icon-opacity": ["get", "o"] },
        },
        "runner"
      );

      map.addLayer({
        id: "sahur",
        type: "symbol",
        source: "runner",
        layout: { "icon-image": ["get", "pose"], "icon-anchor": "bottom", "icon-allow-overlap": true, "icon-ignore-placement": true, visibility: "none" },
      });

      map.addLayer({
        id: "corn",
        type: "symbol",
        source: "runner",
        layout: { "icon-image": ["get", "corn"], "icon-anchor": "bottom", "icon-allow-overlap": true, "icon-ignore-placement": true, visibility: "none" },
      });
      showRunner();
      const ctrl = box.querySelector(".flyoverControl");
      ctrl.hidden = false;
      // While a video is being made, play, seek and full screen wait (they'd change the frames).
      ctrl.querySelector(".replayBtn").addEventListener("click", () => exporting || (playing ? pause() : play()));
      ctrl.querySelector(".flyoverFullBtn").addEventListener("click", () => exporting || toggleFull());
      ctrl.querySelector(".flyoverExportBtn")?.addEventListener("click", () => (exporting ? cancelExport() : startExport()));
      box.querySelector(".flyoverExportCancel")?.addEventListener("click", cancelExport);
      // Click or drag along the bar to jump around.
      const bar = ctrl.querySelector(".replayBar");
      const seek = (e) => {
        if (exporting) return;
        const r = bar.getBoundingClientRect();
        p = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * runSecs;
        render(true);
        setPlayIcon();
      };
      let dragging = false;
      bar.addEventListener("pointerdown", (e) => {
        if (exporting) return;
        if (playing) pause();
        dragging = true;
        bar.setPointerCapture(e.pointerId);
        seek(e);
      });
      bar.addEventListener("pointermove", (e) => dragging && seek(e));
      bar.addEventListener("pointerup", () => (dragging = false));
      bar.addEventListener("pointercancel", () => (dragging = false));
      p = 0;
      render(true);
      // Starts flying right away, unless the visitor prefers less motion.
      reduce ? setPlayIcon() : play();
    });
  }

  // "Color by" works here too: recolor the route and trail with the course map's colors.
  mapEl.addEventListener("routecolorchange", () => {
    colorParts();
    if (!map || !map.getSource("route")) return;
    map.getSource("route").setData(routeData());
    // Mark the run-so-far pieces again on the recolored route.
    map.removeFeatureState({ source: "route" });
    trailShown = 0;
    render(false);
  });

  // The View dropdown: fade the course map out and the flyover in, or back. The flyover
  // takes the course map's height (remembered, since a hidden map measures 0).
  const card = mapEl.closest(".mapCard, .fullMapPage");
  let courseHeight = 0;
  viewSel.addEventListener("change", () => {
    const look = viewSel.value === "course" ? null : viewSel.value;
    const swap = () => {
      if (look) {
        if (!mapEl.hidden) courseHeight = mapEl.offsetHeight;
        if (box && openLook !== look) close(); // switching between the two flyovers
        mapEl.hidden = true;
        if (runnerPicker) runnerPicker.hidden = false;
        if (cameraPicker) cameraPicker.hidden = false;
        open(look);
      } else {
        close();
        mapEl.hidden = false;
        if (runnerPicker) runnerPicker.hidden = true;
        if (cameraPicker) cameraPicker.hidden = true;
        window.dispatchEvent(new Event("resize")); // let the course map size itself again
      }
      card.classList.remove("viewSwapping");
    };
    if (reduce) return swap();
    card.classList.add("viewSwapping");
    setTimeout(swap, 150);
  });
})();
