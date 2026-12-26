// Curry/Poole/Podz Tracker: draws each player's game log from compact rows
//   [date ISO, season, type, team, at/vs, opponent, result, score, ESPN game id, ...14 stats]
// (stats: MIN FG FG% 3PT 3P% FT FT% REB AST BLK STL PF TO PTS). The page starts on each
// player's last 10 games (in the page); picking a season loads /nba-tracker/games.json once.
// Pick a player to show just them. Each table sorts by clicking its column headings.
(function tracker() {
  const page = document.querySelector(".trackerPage");
  if (!page) return;
  const REDUCED_MOTION = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const playerSel = page.querySelector("[data-player-select]");
  const seasonSel = page.querySelector("[data-season-select]");
  const sections = [...page.querySelectorAll(".trackerPlayer")];
  const wrap = page.querySelector(".trackerPlayers");
  const S = 9; // first stat column in a row
  const LABELS = ["MIN", "FG", "FG%", "3PT", "3P%", "FT", "FT%", "REB", "AST", "BLK", "STL", "PF", "TO", "PTS"];
  const TYPE_TAG = { post: "Playoffs", playin: "Play-in" };
  const recent = Object.fromEntries(sections.map((s) => [s.dataset.player, JSON.parse(s.querySelector(".recentGames").textContent)]));
  let all = null; // every game, once loaded

  const seasonLabel = (s) => `${s - 1}-${String(s).slice(2)}`;
  const dateLabel = (iso) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles" });
  const made = (v) => (/^\d+-\d+$/.test(v) ? v.split("-").map(Number) : null);
  // Point margin from "W 116-106" style results (for sorting by result).
  const margin = (g) => {
    const m = (g[7] || "").match(/(\d+)-(\d+)/);
    if (!m) return null;
    const diff = Math.abs(Number(m[1]) - Number(m[2]));
    return g[6] === "L" ? -diff : diff;
  };
  // Value for sorting: dates and opponents as text, everything else as a number
  // (made shots for "9-16" columns).
  // True shooting % and effective FG %, from the made-attempted columns (null with no shots).
  const shooting = (g) => {
    const fg = made(g[S + 1]), three = made(g[S + 3]), ft = made(g[S + 5]);
    const pts = Number(g[S + 13]);
    const tsa = fg && ft ? fg[1] + 0.44 * ft[1] : 0;
    return {
      ts: tsa > 0 && Number.isFinite(pts) ? (pts / (2 * tsa)) * 100 : null,
      efg: fg && three && fg[1] > 0 ? ((fg[0] + 0.5 * three[0]) / fg[1]) * 100 : null,
    };
  };
  const sortValue = (g, key) => {
    if (key === "date") return g[0];
    if (key === "opp") return g[5];
    if (key === "margin") return margin(g);
    if (key === "ts" || key === "efg") return shooting(g)[key];
    const v = g[S + Number(key)];
    if (v === "" || v == null) return null;
    const mk = made(v);
    return mk ? mk[0] : Number(v);
  };

  function row(g) {
    const li = document.createElement("li");
    li.className = "run gameRow";
    const date = document.createElement("span");
    date.className = "runDate";
    date.textContent = dateLabel(g[0]);
    const opp = document.createElement("span");
    opp.className = "gameOpp";
    opp.textContent = `${g[4]} ${g[5]}`;
    if (TYPE_TAG[g[2]]) {
      const tag = document.createElement("span");
      tag.className = "gameTag";
      tag.textContent = TYPE_TAG[g[2]];
      opp.append(" ", tag);
    }
    const res = document.createElement("a");
    res.className = `gameResult game${g[6]}`;
    res.href = `https://www.espn.com/nba/boxscore/_/gameId/${g[8]}`;
    res.target = "_blank";
    res.rel = "noopener";
    res.textContent = `${g[6]} ${g[7]}`;
    res.title = "Box score on ESPN";
    const stats = document.createElement("span");
    stats.className = "runStats";
    LABELS.forEach((l, i) => {
      const s = document.createElement("span");
      s.className = "runStat" + (l === "PTS" ? " gamePts" : "");
      s.textContent = g[S + i] === "" ? "–" : g[S + i];
      stats.appendChild(s);
      if (l === "FT%") {
        const sh = shooting(g);
        for (const k of ["ts", "efg"]) {
          const c = document.createElement("span");
          c.className = "runStat";
          c.textContent = sh[k] == null ? "–" : sh[k].toFixed(1);
          stats.appendChild(c);
        }
      }
    });
    li.append(date, opp, res, stats);
    return li;
  }

  // "10 games · 27.1 PTS · 4.2 REB · 6.0 AST · 51.5 FG% · 41.0 3P% · 92.0 FT%" (averages).
  function summary(games) {
    if (!games.length) return "No NBA games this season.";
    const avg = (l) => (games.reduce((s, g) => s + (Number(g[S + LABELS.indexOf(l)]) || 0), 0) / games.length).toFixed(1);
    const pct = (l) => {
      let m = 0, a = 0;
      for (const g of games) {
        const mk = made(g[S + LABELS.indexOf(l)]);
        if (mk) (m += mk[0]), (a += mk[1]);
      }
      return a ? ((m / a) * 100).toFixed(1) : "–";
    };
    // Over all the games' shots together, not an average of each game's.
    const sum = (i, j) => games.reduce((s, g) => s + ((made(g[S + i]) || [0, 0])[j]), 0);
    const tsPct = () => {
      const tsa = sum(1, 1) + 0.44 * sum(5, 1);
      const pts = games.reduce((s, g) => s + (Number(g[S + 13]) || 0), 0);
      return tsa ? ((pts / (2 * tsa)) * 100).toFixed(1) : "–";
    };
    const efgPct = () => (sum(1, 1) ? (((sum(1, 0) + 0.5 * sum(3, 0)) / sum(1, 1)) * 100).toFixed(1) : "–");
    const w = games.filter((g) => g[6] === "W").length;
    return `${games.length} game${games.length === 1 ? "" : "s"} (${w}-${games.length - w}) · ${avg("PTS")} PTS · ${avg("REB")} REB · ${avg("AST")} AST · ${pct("FG")} FG% · ${pct("3PT")} 3P% · ${pct("FT")} FT% · ${tsPct()} TS% · ${efgPct()} eFG% · ${avg("MIN")} MIN (averages)`;
  }

  function fill(section, games) {
    const list = section.querySelector(".gameList");
    section.querySelector("[data-summary]").textContent = summary(games);
    section._games = games.slice();
    const btns = [...section.querySelectorAll(".sortBtn")];
    btns.forEach((b) => b.removeAttribute("aria-sort"));
    section.querySelector('.sortBtn[data-sort="date"]').setAttribute("aria-sort", "descending");
    list.replaceChildren(...games.map(row));
  }

  function sortSection(section, key, dir) {
    const sign = dir === "asc" ? 1 : -1;
    const games = section._games.slice().sort((a, b) => {
      const x = sortValue(a, key), y = sortValue(b, key);
      if (x == null) return y == null ? 0 : 1;
      if (y == null) return -1;
      return (typeof x === "string" ? x.localeCompare(y) : x - y) * sign;
    });
    section.querySelector(".gameList").replaceChildren(...games.map(row));
  }

  for (const section of sections) {
    const bar = section.querySelector(".sortBar");
    const list = section.querySelector(".gameList");
    // On narrow screens the table scrolls sideways; the heading row follows it.
    const scroller = section.querySelector(".logScroll"), head = section.querySelector(".logScrollHead");
    scroller.addEventListener("scroll", () => (head.scrollLeft = scroller.scrollLeft), { passive: true });
    bar.addEventListener("click", (e) => {
      const btn = e.target.closest(".sortBtn");
      if (!btn) return;
      const current = btn.getAttribute("aria-sort");
      const dir = current ? (current === "ascending" ? "desc" : "asc") : btn.dataset.first;
      bar.querySelectorAll(".sortBtn").forEach((b) => b.removeAttribute("aria-sort"));
      btn.setAttribute("aria-sort", dir === "asc" ? "ascending" : "descending");
      if (REDUCED_MOTION) return sortSection(section, btn.dataset.sort, dir);
      list.classList.add("sorting");
      clearTimeout(list._t);
      list._t = setTimeout(() => {
        sortSection(section, btn.dataset.sort, dir);
        list.classList.remove("sorting");
      }, 150);
    });
  }

  async function show() {
    const season = seasonSel.value;
    const who = playerSel.value;
    if (season !== "recent" && !all) {
      try {
        all = await (await fetch("/nba-tracker/games.json")).json();
      } catch (e) {
        all = {};
      }
    }
    for (const section of sections) {
      const id = section.dataset.player;
      section.hidden = who !== "all" && who !== id;
      const games = season === "recent" ? recent[id] : (all[id] || []).filter((g) => String(g[1]) === season);
      fill(section, games);
      section.querySelector(".monthHeading").dataset.season = season === "recent" ? "Last 10 games" : seasonLabel(Number(season));
    }
  }

  // Changing either picker fades the logs out and back in.
  let timer = 0;
  const change = () => {
    if (REDUCED_MOTION) return show();
    wrap.classList.add("swapping");
    clearTimeout(timer);
    timer = setTimeout(async () => {
      await show();
      wrap.classList.remove("swapping");
    }, 160);
  };
  // The season list shows only the chosen player's seasons (every season for All). If the
  // picked season isn't one of theirs, it goes back to "Last 10 games".
  const allSeasonOptions = [...seasonSel.options];
  const fitSeasons = () => {
    const chosen = playerSel.selectedOptions[0];
    const theirs = chosen && chosen.dataset.seasons ? new Set(chosen.dataset.seasons.split(",")) : null;
    const keep = allSeasonOptions.filter((o) => o.value === "recent" || !theirs || theirs.has(o.value));
    const current = seasonSel.value;
    seasonSel.replaceChildren(...keep);
    seasonSel.value = keep.some((o) => o.value === current) ? current : "recent";
  };
  playerSel.addEventListener("change", fitSeasons);
  playerSel.addEventListener("change", change);
  seasonSel.addEventListener("change", change);
  show();
})();
