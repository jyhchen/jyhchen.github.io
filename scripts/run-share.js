// Sharing a run's map.
// - On a run page, the Expand button (map header) opens that run's full-window map page (/running/<id>/map/) in a new tab, with the
//   View, Color by, Runner and Camera that are picked (?view=satellite&color=hr&runner=sahur&camera=front). Its address is the link to share.
// - On that map page, ?view=, ?color=, ?runner= and ?camera= pick the same, and the address
//   keeps up as they change.
(function runShare() {
  const viewSel = document.querySelector(".mapViewSelect");
  const colorSel = document.querySelector(".routeColorSelect");
  const runnerSel = document.querySelector(".mapRunnerSelect");
  const cameraSel = document.querySelector(".mapCameraSelect");

  const pick = (sel, value) => {
    if (!sel || !value || sel.value === value) return;
    const opt = [...sel.options].find((o) => o.value === value && !o.hidden);
    if (!opt) return;
    sel.value = value;
    sel.dispatchEvent(new Event("change"));
  };
  const query = () => {
    const q = new URLSearchParams();
    if (viewSel && viewSel.value !== "course") q.set("view", viewSel.value);
    if (colorSel && colorSel.value !== "none") q.set("color", colorSel.value);
    if (runnerSel && runnerSel.value !== "dot" && viewSel?.value !== "course") q.set("runner", runnerSel.value);
    if (cameraSel && cameraSel.value !== "back" && viewSel?.value !== "course") q.set("camera", cameraSel.value);
    const s = q.toString();
    return s ? "?" + s : "";
  };

  // The map page: start from the link's choices.
  if (document.querySelector(".runMapPage")) {
    const q = new URLSearchParams(location.search);
    pick(colorSel, q.get("color"));
    pick(runnerSel, q.get("runner"));
    pick(cameraSel, q.get("camera"));
    pick(viewSel, q.get("view"));
    const keep = () => history.replaceState(null, "", location.pathname + query());
    viewSel?.addEventListener("change", keep);
    colorSel?.addEventListener("change", keep);
    runnerSel?.addEventListener("change", keep);
    cameraSel?.addEventListener("change", keep);
    return;
  }

  // A run page: the Expand link.
  const headerLink = document.querySelector(".mapShareBtn");
  if (!headerLink) return;
  const mapPage = location.pathname.replace(/\/?$/, "/") + "map/";
  const links = [headerLink];

  // Keep every link pointing at the View, Color by, Runner and Camera picked right now.
  const update = () => links.forEach((a) => (a.href = mapPage + query()));
  viewSel?.addEventListener("change", update);
  colorSel?.addEventListener("change", update);
  runnerSel?.addEventListener("change", update);
  cameraSel?.addEventListener("change", update);
  update();
})();
