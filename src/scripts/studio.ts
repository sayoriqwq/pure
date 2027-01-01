import { swapFunctions } from "astro:transitions/client";
const root = document.documentElement.classList;
const sky = document.getElementById("sunlit-sky")!;
const leaf = sky.querySelector<HTMLElement>("#leaves")!;
const wind = leaf.querySelector("svg")!;
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const leaves = new Image();
leaves.src = new URL("../styles/leaves.png", import.meta.url).href;
// Fade the shared layer so switching from SVG to canvas cannot skip the fade.
const leavesReady = leaves
  .decode()
  .catch(() => {}) // The CSS background can still render if decoding fails.
  .then(() => leaf.classList.add("ready"));
const sunset = "sunlit-animate-sunset";
const sunrise = "sunlit-animate-sunrise";
let ink: Animation | undefined;
let pausedAt: number | undefined;
let preparing = false;
let setWindActive: ((active: boolean) => void) | undefined;

function startWind() {
  if (setWindActive) return setWindActive(true);
  if (preparing) return;
  preparing = true;
  void Promise.all([import("./wind"), leavesReady])
    .then(([{ prepareWind }]) => prepareWind(wind, leaves))
    .then((activate) => {
      setWindActive = activate;
      if (pausedAt === undefined) activate?.(true);
    })
    .catch(() => {
      // Keep the original SVG if the accelerated path is unavailable.
    });
}

function palette() {
  const style = getComputedStyle(document.documentElement);
  return Object.fromEntries(
    ["--ink", "--body-ink", "--muted", "--faint", "--whisper"].map((name) => [
      name,
      style.getPropertyValue(name),
    ]),
  );
}

function skyAnimation() {
  return sky.getAnimations().find((a) => a instanceof CSSAnimation && a.playState === "running");
}

function endDaylightChange() {
  if (root.contains(sunset) || root.contains(sunrise)) root.remove(sunset, sunrise);
  ink?.cancel();
  ink = undefined;
}

function toggleTheme() {
  if (reduced.matches || (!root.contains("sunlit") && getComputedStyle(sky).opacity === "0")) {
    root.toggle("dark");
    return;
  }
  const current = skyAnimation();
  if (current) {
    root.toggle("dark");
    // Reversing at time zero would start playback at the far endpoint.
    if (current.currentTime === 0) return endDaylightChange();
    current.reverse();
    ink?.reverse();
    return;
  }
  const before = palette();
  const dark = root.toggle("dark");
  root.remove(sunset, sunrise);
  root.add(dark ? sunset : sunrise);
  const duration = skyAnimation()?.effect?.getTiming().duration;
  if (typeof duration !== "number") return;

  // Switch ink once the sky has darkened or brightened enough. Reversing the
  // same timeline keeps the text on the correct side of the color change.
  const after = palette();
  ink = document.documentElement.animate(
    [{ ...before, easing: "steps(1, end)" }, { ...after, offset: dark ? 0.45 : 0.32 }, after],
    duration,
  );
}

function syncSunlit() {
  const visible = root.contains("sunlit") || getComputedStyle(sky).opacity !== "0";
  // Preference restoration can also remove the animation classes.
  if (ink && !root.contains(sunset) && !root.contains(sunrise)) endDaylightChange();
  if (reduced.matches || !visible) {
    if (pausedAt !== undefined) return;
    sky.toggleAttribute("data-paused", true);
    endDaylightChange();
    setWindActive?.(false);
    wind.pauseAnimations();
    pausedAt = performance.now();
  } else if (pausedAt !== undefined) {
    sky.removeAttribute("data-paused");
    wind.setCurrentTime(wind.getCurrentTime() + (performance.now() - pausedAt) / 1000);
    wind.unpauseAnimations();
    pausedAt = undefined;
    startWind();
  }
}

new MutationObserver(syncSunlit).observe(document.documentElement, { attributeFilter: ["class"] });
reduced.addEventListener("change", syncSunlit);
sky.addEventListener("transitionend", (event) => {
  if (event.target === sky && event.propertyName === "opacity") syncSunlit();
});
syncSunlit();
if (pausedAt === undefined) startWind();

document.addEventListener("astro:before-swap", (event) => {
  const doc = event.newDocument;
  const studio = document.getElementById("studio");
  const next = doc.getElementById("studio");
  doc.documentElement.className = root.value;
  if (!studio || !next) return;
  // In writing, swap the live column immediately. A snapshot can briefly
  // retain the previous page width when a classic scrollbar appears.
  if (
    (event.from.pathname === "/" && next.querySelector("main > article.prose")) ||
    (event.to.pathname === "/" && studio.querySelector("main > article.prose"))
  ) {
    event.viewTransition.ready.catch(() => {});
    event.viewTransition.skipTransition();
  }
  event.swap = () => {
    const { deselectScripts, swapRootAttributes, swapHeadElements, saveFocus, swapBodyElement } =
      swapFunctions;
    deselectScripts(doc);
    swapRootAttributes(doc);
    swapHeadElements(doc);
    const restoreFocus = saveFocus();
    swapBodyElement(next, studio);
    restoreFocus();
  };
});

document.addEventListener("click", (event) => {
  if (!(event.target instanceof Element)) return;
  const action = event.target.closest<HTMLButtonElement>("button[data-action]")?.dataset.action;
  switch (action) {
    case "water":
      root.toggle("sunlit", root.toggle("unlocked"));
      break;
    case "sunlit":
      if (!root.contains("unlocked")) return;
      root.toggle("sunlit");
      break;
    case "dark":
      toggleTheme();
      break;
    default:
      return;
  }
  try {
    localStorage.setItem(
      "pure:preferences",
      JSON.stringify({
        dark: root.contains("dark"),
        sunlit: root.contains("sunlit"),
        unlocked: root.contains("unlocked"),
      }),
    );
  } catch {}
});

sky.addEventListener("animationend", ({ target }) => {
  if (target === sky && !skyAnimation()) endDaylightChange();
});
