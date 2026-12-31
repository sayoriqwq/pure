import { swapFunctions } from "astro:transitions/client";
const root = document.documentElement.classList;
const sky = document.getElementById("sunlit-sky")!;
const wind = sky.querySelector<SVGSVGElement>("#leaves svg")!;
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
let pausedAt: number | undefined;

function syncWind() {
  const visible = root.contains("sunlit") || getComputedStyle(sky).opacity !== "0";
  if (reduced.matches || !visible) {
    if (pausedAt !== undefined) return;
    wind.pauseAnimations();
    pausedAt = performance.now();
  } else if (pausedAt !== undefined) {
    wind.setCurrentTime(wind.getCurrentTime() + (performance.now() - pausedAt) / 1000);
    wind.unpauseAnimations();
    pausedAt = undefined;
  }
}

new MutationObserver(syncWind).observe(document.documentElement, { attributeFilter: ["class"] });
reduced.addEventListener("change", () => {
  if (reduced.matches) root.remove("sunlit-animate-sunset", "sunlit-animate-sunrise");
  syncWind();
});
sky.addEventListener("transitionend", (event) => {
  if (event.target === sky && event.propertyName === "opacity") syncWind();
});
syncWind();

document.addEventListener("astro:before-swap", (event) => {
  const doc = event.newDocument;
  const studio = document.getElementById("studio");
  const next = doc.getElementById("studio");
  doc.documentElement.className = root.value;
  if (!studio || !next) return;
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
      root.toggle("dark");
      break;
    default:
      return;
  }
  root.remove("sunlit-animate-sunset", "sunlit-animate-sunrise");
  if (action === "dark" && root.contains("sunlit") && !reduced.matches) {
    root.add(root.contains("dark") ? "sunlit-animate-sunset" : "sunlit-animate-sunrise");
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

document.addEventListener("animationend", ({ animationName }) => {
  if (animationName === "sunlit-sunset" || animationName === "sunlit-sunrise") {
    root.remove("sunlit-animate-sunset", "sunlit-animate-sunrise");
  }
});
