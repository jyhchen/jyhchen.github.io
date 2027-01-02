// The flyover's runners, drawn here so they're easy to find and change: Tung Tung Tung Sahur
// (he/him), a wooden log with a bat, and Corn (he/him), a small light brown toy poodle. Each
// is drawn on a canvas in every pose of one stride, turned all the way round, plus their shoe
// and paw prints. scripts/run-flyover.js loads after this file and puts them on the map
// (which pose and angle each moment, and where the prints go).
(function flyoverRunners() {
  // Tung Tung Tung Sahur, seen from behind (the camera chases him), drawn in SAHUR_FRAMES poses of one jogging stride (52 x 64 on
  // screen, drawn at twice that so it's sharp). JOG: strides a second of flyover at average pace.
  // Each pose is also drawn turned all the way round (TURNS views, TURN_STEP degrees apart), so
  // on a short bend the camera doesn't follow he still faces along the trail, and with the
  // camera in front you see his face.
  const SAHUR_FRAMES = 8, JOG = 2.2;
  const TURN_STEP = 15, TURNS = 360 / TURN_STEP;
  const turnIndex = (deg) => Math.round((((deg % 360) + 360) % 360) / TURN_STEP) % TURNS;
  const INK = "#3b2412";
  // Turning a figure: x is right, z is toward the camera (from behind), y is down. Returns the
  // spot on screen (sideways offset, y) and how near the camera it is. Nearer things sit a
  // little lower because the camera looks down from above.
  const turner = (yaw, k) => {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    return (x, y, z) => {
      const near = x * s + z * c;
      return [x * c - z * s, y + k * (near - z), near];
    };
  };
  const drawSahur = (phase, yaw = 0) => {
    const c = document.createElement("canvas");
    c.width = 104;
    c.height = 128;
    const g = c.getContext("2d");
    g.scale(2, 2);
    g.lineCap = "round";
    g.lineJoin = "round";
    const turn = phase * Math.PI * 2, swing = Math.sin(turn);
    const b = -Math.abs(Math.cos(turn)) * 2; // bounces up mid-stride
    const P = turner(yaw, 0.3), CX = 24;
    const side = Math.abs(Math.sin(yaw)), back = Math.cos(yaw); // back: 1 from behind, -1 from the front
    // Shadow on the ground.
    g.fillStyle = "rgba(0, 0, 0, 0.25)";
    g.beginPath();
    g.ellipse(24, 61, 10, 2.5, 0, 0, Math.PI * 2);
    g.fill();
    // Legs swing forward and back: the leg reaching forward goes slightly up and away with its
    // heel showing; the leg pushing off kicks its heel up toward the camera, the shin
    // foreshortened and the sole showing. Turned, the swing shows from the side.
    const leg = (hipX, s) => {
      const k = Math.max(0, -s), f = Math.max(0, s); // k: kicked back, f: reaching forward
      const [hx, hy] = P(hipX, 44 + b, 0);
      const [kx, ky] = P(hipX, 51 + b - k * 1.5 - f * 1, (k - f) * 3);
      const [fx, fy] = P(hipX, 58 - k * 7 - f * 2, (k - f) * 6);
      g.strokeStyle = INK;
      g.lineWidth = 3 - f * 0.6;
      g.beginPath();
      g.moveTo(CX + hx, hy);
      g.lineTo(CX + kx, ky);
      g.stroke();
      g.lineWidth = 3 + k * 0.8;
      g.beginPath();
      g.moveTo(CX + kx, ky);
      g.lineTo(CX + fx, fy);
      g.stroke();
      g.fillStyle = INK;
      g.beginPath();
      g.ellipse(CX + fx, fy + 0.5, (2.6 + k * 0.6 - f * 0.4) * Math.abs(back) + 3.2 * side, 1.5 + k * 1.2, 0, 0, Math.PI * 2);
      g.fill();
      if (k > 0.3 && back > 0.3) {
        g.fillStyle = "#d8c3a5";
        g.beginPath();
        g.ellipse(CX + fx, fy + 0.6, (1.8 + k * 0.5) * back, 0.8 + k * 0.9, 0, 0, Math.PI * 2);
        g.fill();
      }
    };
    const legs = [[-4, swing], [4, -swing]].sort((x, y) => P(x[0], 0, (Math.max(0, -x[1]) - Math.max(0, x[1])) * 6)[2] - P(y[0], 0, (Math.max(0, -y[1]) - Math.max(0, y[1])) * 6)[2]); // farther leg first
    for (const [hx, sw] of legs) leg(hx, sw);
    // Arms swing with the stride; the right hand carries the bat over its shoulder. An arm
    // on the far side of the log is drawn behind it.
    const arm = (sx, ex, hx, hy, hz) => {
      const [a, ay] = P(sx, 26 + b, 0), [e, ey] = P(ex, (26 + hy) / 2 + b, hz / 2), [h, hy2] = P(hx, hy + b, hz);
      g.strokeStyle = INK;
      g.lineWidth = 2.2;
      g.beginPath();
      g.moveTo(CX + a, ay);
      g.lineTo(CX + e, ey);
      g.lineTo(CX + h, hy2);
      g.stroke();
      g.fillStyle = INK;
      g.beginPath();
      g.arc(CX + h, hy2, 1.7, 0, Math.PI * 2);
      g.fill();
      return [CX + h, hy2];
    };
    const leftArm = () => arm(-9, -13, -14, 37 - swing * 3, -swing * 6);
    const rightArm = () => {
      const hz = swing * 6;
      const [hx, hy] = arm(9, 13, 14, 34 + swing * 3, hz);
      const [t, ty] = P(23, 34 + swing * 3 - 24 + b, hz + 4);
      const tx = CX + t;
      const len = Math.hypot(tx - hx, ty - hy), dx = (tx - hx) / len, dy = (ty - hy) / len, nx = -dy, ny = dx;
      g.fillStyle = "#e8c98f";
      g.strokeStyle = INK;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(hx + nx * 1.2, hy + ny * 1.2);
      g.lineTo(tx + nx * 2.8, ty + ny * 2.8);
      g.arc(tx, ty, 2.8, Math.atan2(ny, nx), Math.atan2(ny, nx) + Math.PI, true);
      g.lineTo(hx - nx * 1.2, hy - ny * 1.2);
      g.closePath();
      g.fill();
      g.stroke();
      g.beginPath();
      g.arc(hx - dx * 1.8, hy - dy * 1.8, 1.8, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      // Redraw the hand over the bat's handle.
      g.fillStyle = INK;
      g.beginPath();
      g.arc(hx, hy, 1.7, 0, Math.PI * 2);
      g.fill();
    };
    const leftFar = P(-9, 0, 0)[2] < -1.5, rightFar = P(9, 0, 0)[2] < -1.5;
    if (leftFar) leftArm();
    if (rightFar) rightArm();
    // The log: bark sides, rounded at the bottom (round, so it looks the same turned).
    const bark = g.createLinearGradient(15, 0, 33, 0);
    bark.addColorStop(0, "#7a4a22");
    bark.addColorStop(0.45, "#b07a45");
    bark.addColorStop(1, "#8a5a2b");
    g.fillStyle = bark;
    g.strokeStyle = INK;
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(15, 8 + b);
    g.lineTo(15, 42 + b);
    g.quadraticCurveTo(15, 46 + b, 19, 46 + b);
    g.lineTo(29, 46 + b);
    g.quadraticCurveTo(33, 46 + b, 33, 42 + b);
    g.lineTo(33, 8 + b);
    g.closePath();
    g.fill();
    g.stroke();
    // Bark grain all the way round; each line slides round the log as he turns.
    g.strokeStyle = "rgba(59, 36, 18, 0.45)";
    g.lineWidth = 1;
    const grain = [[18, 31, 43], [30, 29, 41], [31, 12, 18], [21, 12, 22], [25, 30, 44], [27, 14, 26], [17, 14, 25]];
    for (const [x, y0, y1] of grain) {
      const a0 = Math.asin(Math.max(-1, Math.min(1, (x - 24) / 9)));
      for (const a of [a0, a0 + Math.PI]) {
        const facing = Math.cos(a - yaw);
        if (facing < 0.15) continue;
        const sx = 24 + 9 * Math.sin(a - yaw);
        g.beginPath();
        g.moveTo(sx, y0 + b);
        g.quadraticCurveTo(sx + facing, (y0 + y1) / 2 + b, sx, y1 + b);
        g.stroke();
      }
    }
    // Cut end on top, with a growth ring.
    g.fillStyle = "#e2bf86";
    g.strokeStyle = INK;
    g.lineWidth = 1.2;
    g.beginPath();
    g.ellipse(24, 8 + b, 9, 2.6, 0, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.strokeStyle = "rgba(122, 74, 34, 0.8)";
    g.lineWidth = 0.8;
    g.beginPath();
    g.ellipse(24, 8 + b, 5, 1.4, 0, 0, Math.PI * 2);
    g.stroke();
    // A knot in the wood, between his shoulders: it slides round, narrowing, as he turns.
    const ka = Math.asin(-1 / 9), kf = Math.cos(ka - yaw);
    if (kf > 0.2) {
      const kx = 24 + 9 * Math.sin(ka - yaw);
      g.fillStyle = "#6b3f1c";
      g.strokeStyle = INK;
      g.lineWidth = 0.8;
      g.beginPath();
      g.ellipse(kx, 22 + b, 2.4 * kf, 3.2, 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.strokeStyle = "rgba(226, 191, 134, 0.6)";
      g.beginPath();
      g.ellipse(kx, 22 + b, 1.1 * kf, 1.6, 0, 0, Math.PI * 2);
      g.stroke();
    }
    // His face, on the front of the log: big eyes, brows and a grin. Like the grain, each part
    // slides round the log and narrows as he turns.
    const onLog = (dx) => {
      const a = Math.PI + Math.asin(dx / 9), f = Math.cos(a - yaw);
      return [24 + 9 * Math.sin(a - yaw), f];
    };
    for (const dx of [-3.4, 3.4]) {
      const [ex, f] = onLog(dx);
      if (f < 0.2) continue;
      g.fillStyle = "white";
      g.strokeStyle = INK;
      g.lineWidth = 0.8;
      g.beginPath();
      g.ellipse(ex, 18 + b, 2.3 * f, 2.9, 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.fillStyle = "#1c120a";
      g.beginPath();
      g.ellipse(ex, 18.6 + b, 1.2 * f, 1.5, 0, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = INK;
      g.lineWidth = 1.1;
      g.beginPath();
      g.moveTo(ex - 2.2 * f, 13.6 + b);
      g.lineTo(ex + 2.2 * f, 14.4 + b);
      g.stroke();
    }
    const mouth = [-3.5, -1.75, 0, 1.75, 3.5].map(onLog);
    if (mouth.filter(([, f]) => f > 0.2).length >= 2) {
      g.strokeStyle = INK;
      g.lineWidth = 1.1;
      g.beginPath();
      let drawn = 0;
      mouth.forEach(([mx, f], i) => {
        if (f < 0.2) return;
        const my = 26.5 + b + Math.sin((i / 4) * Math.PI) * 1.8;
        drawn++ ? g.lineTo(mx, my) : g.moveTo(mx, my);
      });
      g.stroke();
    }
    if (!leftFar) leftArm();
    if (!rightFar) rightArm();
    return g.getImageData(0, 0, c.width, c.height);
  };
  // Corn (he/him), a small light brown toy poodle, seen from behind, trotting: curly coat, floppy ears,
  // a top knot, a short pom-pom tail that wags and two little teeth poking up from his bottom jaw.
  // Drawn in SAHUR_FRAMES poses of one trot (48 x 40 on screen, at twice that so it's sharp);
  // he takes two quick steps to each of Sahur's. Turned, his body, head and snout swing round.
  const CORN = { coat: "#c99a6b", curl: "#e2bd92", shade: "#a87a4f", ear: "#b5845a", line: "rgba(90, 58, 30, 0.7)" };
  const drawCorn = (phase, yaw = 0) => {
    const c = document.createElement("canvas");
    c.width = 96;
    c.height = 80;
    const g = c.getContext("2d");
    g.scale(2, 2);
    g.translate(0, 4); // room above his top knot
    g.lineCap = "round";
    g.lineJoin = "round";
    const turn = phase * Math.PI * 2, swing = Math.sin(turn);
    const b = -Math.abs(Math.cos(turn)) * 1.2; // little bounce each step
    const wag = Math.sin(turn * 2) * 1.6;
    const P = turner(yaw, 0.17), CX = 24;
    const side = Math.abs(Math.sin(yaw)), back = Math.cos(yaw);
    // A fluffy blob: a ring of small circles around an ellipse, filled in.
    const fluff = (cx, cy, rx, ry, color, r = 2.4) => {
      g.fillStyle = color;
      g.beginPath();
      g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      g.fill();
      for (let a = 0; a < 12; a++) {
        const t = (a / 12) * Math.PI * 2;
        g.beginPath();
        g.arc(cx + Math.cos(t) * rx, cy + Math.sin(t) * ry, r, 0, Math.PI * 2);
        g.fill();
      }
    };
    // A blob at a spot on his body (x, y, z), stretched along his length when turned.
    const blob = (x, y, z, rx, ry, len, color, r) => {
      const [sx, sy] = P(x, y + b, z);
      fluff(CX + sx, sy, rx * (1 - side) + len * side, ry, color, r);
    };
    // Shadow, longer when he's side on.
    g.fillStyle = "rgba(0, 0, 0, 0.22)";
    g.beginPath();
    g.ellipse(CX + P(0, 32, -5)[0], 32, 9 + 6 * side, 2, 0, 0, Math.PI * 2);
    g.fill();
    // Legs trot in diagonal pairs. A leg swinging back toward the camera lifts its paw and
    // shows the pad.
    const leg = (x, z, top, foot, s, near) => () => {
      const k = Math.max(0, -s), f = Math.max(0, s);
      const [tx, ty] = P(x, top + b, z);
      const [fx, fy] = P(x, foot - k * 4 - f * 1, z + (k - f) * 3);
      g.strokeStyle = near ? CORN.coat : CORN.shade;
      g.lineWidth = near ? 3.2 : 2.6;
      g.beginPath();
      g.moveTo(CX + tx, ty);
      g.lineTo(CX + fx, fy);
      g.stroke();
      fluff(CX + fx, fy, 0.6, 0.4, near ? CORN.coat : CORN.shade, 1.9); // fluffy pom at the ankle
      if (near && k > 0.3 && back > 0.4) {
        g.fillStyle = "#5a3a22";
        g.beginPath();
        g.ellipse(CX + fx, fy + 1, 1.2, 0.5 + k * 0.6, 0, 0, Math.PI * 2);
        g.fill();
      }
    };
    const curls = () => {
      g.strokeStyle = "rgba(242, 214, 178, 0.6)";
      g.lineWidth = 0.6;
      for (const [x, y] of [[-5.5, 16], [-2, 14], [3, 14.5], [6.5, 17.5], [-3.5, 20.5], [1.5, 19], [-7, 20], [4.5, 21.5]]) {
        const [sx, sy, near] = P(x, y + b, 5);
        if (near < 1) continue;
        g.beginPath();
        g.arc(CX + sx, sy, 0.9, Math.PI * 0.2, Math.PI * 1.5);
        g.stroke();
      }
    };
    // Every part, drawn farthest first. z: toward the camera; his head is at z -11.
    const parts = [
      [P(-3, 0, -9)[2] - 0.5, leg(-3, -9, 20, 29.5, -swing, false)],
      [P(3, 0, -9)[2] - 0.5, leg(3, -9, 20, 29.5, swing, false)],
      [P(0, 0, -16)[2], () => {
        // Snout and nose (hidden behind his head from straight behind).
        blob(0, 6, -14.5, 1.4, 1.2, 1.8, CORN.coat, 1.4);
        const [nx, ny] = P(0, 5.4 + b, -16.5);
        g.fillStyle = "#3a2414";
        g.beginPath();
        g.arc(CX + nx, ny, 0.9, 0, Math.PI * 2);
        g.fill();
        // Two little teeth poking up from his bottom jaw, seen from the front and side.
        if (back < 0.4) {
          for (const tx of side > 0.8 ? [0] : [-0.8, 0.8]) {
            const [x, y] = P(tx, 8.4 + b, -16);
            g.fillStyle = "white";
            g.strokeStyle = "#5a3a22";
            g.lineWidth = 0.4;
            g.beginPath();
            g.moveTo(CX + x - 0.75, y);
            g.lineTo(CX + x, y - 2);
            g.lineTo(CX + x + 0.75, y);
            g.closePath();
            g.fill();
            g.stroke();
          }
        }
      }],
      [P(-6, 0, -10)[2], () => blob(-6, 8.5, -10, 1.3, 3.4, 1.3, CORN.ear, 1.9)],
      [P(6, 0, -10)[2], () => blob(6, 8.5, -10, 1.3, 3.4, 1.3, CORN.ear, 1.9)],
      [P(0, 0, -11)[2] + 0.1, () => {
        blob(0, 5, -11, 3.4, 2.8, 3.4, CORN.coat, 1.9);
        blob(0, 1.2, -11.5, 1.8, 1, 1.8, CORN.curl, 1.6); // top knot
        // Eyes: each shows when it faces the camera at least a little.
        for (const ex of [-2.2, 2.2]) {
          if (Math.sign(ex) * 0.7 * Math.sin(yaw) - Math.cos(yaw) < 0.1) continue;
          const [x, y] = P(ex, 3.6 + b, -13.2);
          g.fillStyle = "#2a1a10";
          g.beginPath();
          g.arc(CX + x, y, 0.75, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = "rgba(255, 255, 255, 0.85)";
          g.beginPath();
          g.arc(CX + x + 0.25, y - 0.25, 0.25, 0, Math.PI * 2);
          g.fill();
        }
      }],
      [P(0, 0, -7)[2], () => blob(0, 16, -7, 7, 5.5, 6, CORN.coat, 2.6)],
      [P(0, 0, 0)[2], () => {
        // His round, curly back end.
        blob(0, 18, 0, 8, 6, 6, CORN.coat, 2.6);
        if (back > 0.5) {
          g.strokeStyle = CORN.line;
          g.lineWidth = 0.6;
          g.beginPath();
          g.ellipse(CX + P(0, 0, 0)[0], 18.5 + b, 10.2, 8.1, 0, 0.15 * Math.PI, 0.85 * Math.PI);
          g.stroke();
        }
        curls();
      }],
      [P(-4.5, 0, 0)[2] + 0.5, leg(-4.5, 0, 22, 31, swing, true)],
      [P(4.5, 0, 0)[2] + 0.5, leg(4.5, 0, 22, 31, -swing, true)],
      [P(0, 0, 3)[2], () => {
        // Short tail: just a pom-pom on top of his back end, wagging.
        const [tx, ty] = P(wag * 0.5, 13.2 + b, 3);
        fluff(CX + tx, ty, 0.7, 0.6, CORN.curl, 2.1);
      }],
    ];
    parts.sort((a, b2) => a[0] - b2[0]).forEach(([, draw]) => draw());
    return g.getImageData(0, 0, c.width, c.height);
  };
  // All the poses for one runner: [turn][frame].
  const allPoses = (draw) =>
    Array.from({ length: TURNS }, (_, t) => Array.from({ length: SAHUR_FRAMES }, (_, i) => draw(i / SAHUR_FRAMES, (t * TURN_STEP * Math.PI) / 180)));
  let cornImgs = null;
  const cornFrames = () => (cornImgs ||= allPoses(drawCorn));
  // Corn's paw prints: a pad and four toes.
  const drawPaw = () => {
    const c = document.createElement("canvas");
    c.width = 16;
    c.height = 16;
    const g = c.getContext("2d");
    g.scale(2, 2);
    g.fillStyle = INK;
    g.beginPath();
    g.ellipse(4, 5.4, 2, 1.7, 0, 0, Math.PI * 2);
    g.fill();
    for (const [x, y] of [[1.5, 2.9], [3.1, 1.5], [4.9, 1.5], [6.5, 2.9]]) {
      g.beginPath();
      g.arc(x, y, 0.9, 0, Math.PI * 2);
      g.fill();
    }
    return g.getImageData(0, 0, c.width, c.height);
  };

  // Prints: Sahur's shoe prints and Corn's paw prints. PRINT_STEP: miles between prints;
  // PRINT_FADE: miles behind the runner before they've faded out; PRINT_SIDE and PAW_SIDE:
  // meters each print sits off the route line.
  const PRINT_STEP = 0.012, PRINT_FADE = 0.18, PRINT_SIDE = 4; // miles, miles, meters
  const PAW_SIDE = 2; // Corn's paw prints sit closer to the line (meters)
  const drawPrint = () => {
    const c = document.createElement("canvas");
    c.width = 20;
    c.height = 32;
    const g = c.getContext("2d");
    g.scale(2, 2);
    g.fillStyle = INK;
    g.beginPath();
    g.ellipse(5, 5.5, 3.6, 4.8, 0, 0, Math.PI * 2); // front of the shoe (points up = forward)
    g.fill();
    g.beginPath();
    g.ellipse(5, 12.5, 2.7, 3, 0, 0, Math.PI * 2); // heel
    g.fill();
    return g.getImageData(0, 0, c.width, c.height);
  };

  // Sahur's poses, drawn the first time he's picked: [turn][frame].
  let sahurImgs = null;
  const sahurFrames = () => (sahurImgs ||= allPoses(drawSahur));

  window.FlyoverRunners = { SAHUR_FRAMES, JOG, TURN_STEP, turnIndex, drawSahur, drawCorn, sahurFrames, cornFrames, drawPrint, drawPaw, PRINT_STEP, PRINT_FADE, PRINT_SIDE, PAW_SIDE };
})();
