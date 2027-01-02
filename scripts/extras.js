// The "Extras" switch in the top-right corner.
//
// Anything with class="extra" is an add-on (the Running page and its nav link,
// future widgets). Switching Extras off fades those out and leaves the original
// site. The choice is remembered in this browser (localStorage).

(function () {
  const root = document.documentElement;
  const button = document.querySelector(".extrasToggle");
  const FADE_MS = 300;
  let timer;

  let on = !root.classList.contains("extras-off");
  const isOff = () => !on;
  const sync = () => button && button.setAttribute("aria-checked", String(on));

  function setExtras(value) {
    on = value;
    clearTimeout(timer);
    try { localStorage.setItem("extras", on ? "on" : "off"); } catch (e) {}
    if (on) {
      root.classList.remove("extras-off");    // put them back (still transparent)...
      void root.offsetWidth;                   // ...let the browser notice...
      root.classList.remove("extras-fading");  // ...then fade them in
    } else {
      root.classList.add("extras-fading");     // fade out...
      timer = setTimeout(() => root.classList.add("extras-off"), FADE_MS); // ...then remove from the layout
    }
    sync();
  }

  if (button) button.addEventListener("click", () => setExtras(!on));
  sync();

  // The fade between pages counts as an extra too.
  const skipIfOff = (e) => { if (isOff() && e.viewTransition) e.viewTransition.skipTransition(); };
  window.addEventListener("pageswap", skipIfOff);
  window.addEventListener("pagereveal", skipIfOff);
})();
